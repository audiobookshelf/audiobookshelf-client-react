/* global AudioWorkletProcessor, registerProcessor, sampleRate */
/*
 * Auto level for the web player (runs on the audio thread).
 *
 * 1. Lift: a level follower tracks how loud the speech is, and the gain moves so speech lands near
 *    TARGET_DB. Quiet speech gets more gain, loud speech less or a cut. Silence under GATE_DB and
 *    steady sound (hiss, hum, room tone) freeze the gain, so the hiss in a noisy recording is not
 *    pulled up between sentences.
 * 2. Catch: a look-ahead limiter keeps every sample under CEILING. Output is delayed by one render
 *    quantum (128 frames, about 3 ms) so the gain is already down when a peak arrives.
 *
 * All channels share one gain so the stereo image does not shift. Post 'reset' to the node's port when
 * a different book starts, so its first words are not played with the previous book's gain.
 */

// The follower rides syllable peaks, so average speech lands about 8 dB under this (about -18 dB)
const TARGET_DB = -10
const MAX_BOOST_DB = 24
const MAX_CUT_DB = -12
const GATE_DB = -50
const LEVEL_ATTACK_SEC = 0.01
const LEVEL_RELEASE_SEC = 0.4
// Speech rises and falls with every syllable; hiss, hum and room tone barely change from block to
// block. When the block levels over the last SPREAD_WINDOW_SEC vary less than this, it is not speech.
const STEADY_SPREAD_DB = 4
const SPREAD_WINDOW_SEC = 0.3
// Turn down fast for a sudden loud passage, turn up slowly so the volume does not pump
const GAIN_FALL_SEC = 0.05
const GAIN_RISE_SEC = 0.8
// -1 dBFS
const CEILING = 0.89
const LIMITER_RELEASE_SEC = 0.1

class AutoLevelProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    // Previous block (auto gain applied), held back one block for the limiter's look-ahead
    this.pending = []
    this.current = []
    this.reset()
    this.port.onmessage = (event) => {
      if (event.data === 'reset') this.reset()
    }
  }

  reset() {
    this.level = 0
    this.gainDb = 0
    this.limiterGain = 1
    this.pendingPeak = 0
    this.hasPending = false
    // Running mean of block levels and of their squares, for how much they vary
    this.meanDb = -100
    this.meanSquareDb = 10000
  }

  coefficient(seconds, frames) {
    return Math.exp(-frames / (sampleRate * seconds))
  }

  ensureBuffers(channelCount, frames) {
    if (this.current.length === channelCount && this.current[0]?.length === frames) return
    this.current = Array.from({ length: channelCount }, () => new Float32Array(frames))
    this.pending = Array.from({ length: channelCount }, () => new Float32Array(frames))
    this.hasPending = false
  }

  process(inputs, outputs) {
    const input = inputs[0]
    const output = outputs[0]
    const frames = output[0].length
    const channelCount = Math.max(1, input.length)
    this.ensureBuffers(channelCount, frames)

    // 1. Lift: measure this block and move the gain toward the target
    let sumSquares = 0
    for (let ch = 0; ch < input.length; ch++) {
      const samples = input[ch]
      for (let i = 0; i < frames; i++) sumSquares += samples[i] * samples[i]
    }
    const blockRms = input.length ? Math.sqrt(sumSquares / (frames * input.length)) : 0

    const blockDb = Math.max(-100, 20 * Math.log10(blockRms + 1e-9))
    const spreadCoef = this.coefficient(SPREAD_WINDOW_SEC, frames)
    this.meanDb = spreadCoef * this.meanDb + (1 - spreadCoef) * blockDb
    this.meanSquareDb = spreadCoef * this.meanSquareDb + (1 - spreadCoef) * blockDb * blockDb
    const spreadDb = Math.sqrt(Math.max(0, this.meanSquareDb - this.meanDb * this.meanDb))

    const fromDb = this.gainDb
    // Silence and steady sound freeze both the level and the gain. Letting the level fall during a
    // pause would raise the gain, lifting the hiss and the first word after the pause.
    if (blockDb > GATE_DB && spreadDb > STEADY_SPREAD_DB) {
      const levelCoef = this.coefficient(blockRms > this.level ? LEVEL_ATTACK_SEC : LEVEL_RELEASE_SEC, frames)
      this.level = levelCoef * this.level + (1 - levelCoef) * blockRms
      const levelDb = 20 * Math.log10(this.level + 1e-9)
      const wantDb = Math.min(MAX_BOOST_DB, Math.max(MAX_CUT_DB, TARGET_DB - levelDb))
      const gainCoef = this.coefficient(wantDb < this.gainDb ? GAIN_FALL_SEC : GAIN_RISE_SEC, frames)
      this.gainDb = gainCoef * this.gainDb + (1 - gainCoef) * wantDb
    }
    const fromGain = Math.pow(10, fromDb / 20)
    const toGain = Math.pow(10, this.gainDb / 20)

    let currentPeak = 0
    for (let ch = 0; ch < channelCount; ch++) {
      const samples = input[ch] ?? input[0]
      const lifted = this.current[ch]
      for (let i = 0; i < frames; i++) {
        const value = samples ? samples[i] * (fromGain + ((toGain - fromGain) * (i + 1)) / frames) : 0
        lifted[i] = value
        const magnitude = Math.abs(value)
        if (magnitude > currentPeak) currentPeak = magnitude
      }
    }

    // 2. Catch: output the held block with a gain that keeps it and the next block under the ceiling.
    // The gain was already lowered for this block while the previous one played, so a linear ramp
    // between two safe values stays safe for every sample.
    if (this.hasPending) {
      const pendingNeed = this.pendingPeak > CEILING ? CEILING / this.pendingPeak : 1
      const currentNeed = currentPeak > CEILING ? CEILING / currentPeak : 1
      const startGain = Math.min(this.limiterGain, pendingNeed)
      let endGain = Math.min(pendingNeed, currentNeed)
      if (endGain > startGain) {
        const releaseCoef = this.coefficient(LIMITER_RELEASE_SEC, frames)
        endGain = startGain + (endGain - startGain) * (1 - releaseCoef)
      }
      for (let ch = 0; ch < output.length; ch++) {
        const held = this.pending[ch] ?? this.pending[0]
        const out = output[ch]
        for (let i = 0; i < frames; i++) {
          out[i] = held[i] * (startGain + ((endGain - startGain) * (i + 1)) / frames)
        }
      }
      this.limiterGain = endGain
    } else {
      for (let ch = 0; ch < output.length; ch++) output[ch].fill(0)
    }

    const swap = this.pending
    this.pending = this.current
    this.current = swap
    this.pendingPeak = currentPeak
    this.hasPending = true
    return true
  }
}

registerProcessor('auto-level-processor', AutoLevelProcessor)
