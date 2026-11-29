/**
 * Runs public/audio-worklets/auto-level-processor.js in a real OfflineAudioContext and checks the
 * audio it produces.
 */

const SAMPLE_RATE = 48000
// The processor's ceiling, plus float32 rounding
const CEILING = 0.89 + 1e-6

const db = (value: number) => 20 * Math.log10(value + 1e-12)

/** Speech-like signal: a 150 Hz voice with harmonics, pulsing four syllables a second, at the given RMS. */
function speech(seconds: number, rmsDb: number): Float32Array {
  const samples = new Float32Array(Math.round(seconds * SAMPLE_RATE))
  for (let i = 0; i < samples.length; i++) {
    const t = i / SAMPLE_RATE
    const syllables = 0.5 * (1 - Math.cos(2 * Math.PI * 4 * t))
    const voice = Math.sin(2 * Math.PI * 150 * t) + 0.5 * Math.sin(2 * Math.PI * 300 * t) + 0.25 * Math.sin(2 * Math.PI * 450 * t)
    samples[i] = syllables * voice
  }
  return scaleToRms(samples, rmsDb)
}

/** Steady hiss at the given RMS (deterministic, so runs are repeatable). */
function hiss(seconds: number, rmsDb: number): Float32Array {
  const samples = new Float32Array(Math.round(seconds * SAMPLE_RATE))
  let seed = 1
  for (let i = 0; i < samples.length; i++) {
    seed = (seed * 16807) % 2147483647
    samples[i] = seed / 1073741823.5 - 1
  }
  return scaleToRms(samples, rmsDb)
}

function scaleToRms(samples: Float32Array, rmsDb: number): Float32Array {
  const scale = Math.pow(10, rmsDb / 20) / rms(samples, 0, samples.length)
  return samples.map((value) => value * scale)
}

function concat(...parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((total, part) => total + part.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

function rms(samples: Float32Array, start: number, end: number): number {
  let sum = 0
  for (let i = start; i < end; i++) sum += samples[i] * samples[i]
  return Math.sqrt(sum / (end - start))
}

/** RMS in dB between two times, in seconds */
const rmsDbBetween = (samples: Float32Array, from: number, to: number) => db(rms(samples, Math.round(from * SAMPLE_RATE), Math.round(to * SAMPLE_RATE)))

const peak = (samples: Float32Array) => samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0)

describe('auto level processor', () => {
  let moduleUrl: string

  before(() => {
    cy.readFile('public/audio-worklets/auto-level-processor.js').then((source: string) => {
      moduleUrl = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))
    })
  })

  /**
   * Renders the channels through the processor and returns the output channels. With resetAt, the
   * render pauses at that time and posts 'reset', like the player does when a new book starts.
   */
  async function render(channels: Float32Array[], resetAt?: number): Promise<Float32Array[]> {
    const context = new OfflineAudioContext(channels.length, channels[0].length, SAMPLE_RATE)
    await context.audioWorklet.addModule(moduleUrl)
    const buffer = context.createBuffer(channels.length, channels[0].length, SAMPLE_RATE)
    channels.forEach((data, index) => buffer.copyToChannel(data as Float32Array<ArrayBuffer>, index))
    const source = new AudioBufferSourceNode(context, { buffer })
    const node = new AudioWorkletNode(context, 'auto-level-processor', { outputChannelCount: [channels.length] })
    source.connect(node).connect(context.destination)
    source.start()
    if (resetAt !== undefined) {
      void context.suspend(resetAt).then(async () => {
        node.port.postMessage('reset')
        await new Promise((resolve) => setTimeout(resolve, 50))
        await context.resume()
      })
    }
    const rendered = await context.startRendering()
    return channels.map((_, index) => rendered.getChannelData(index))
  }

  const mix = (a: Float32Array, b: Float32Array) => a.map((value, index) => value + b[index])
  const silence = (seconds: number) => new Float32Array(Math.round(seconds * SAMPLE_RATE))

  it('lifts quiet speech to a steady listening level', () => {
    cy.then(async () => {
      const input = speech(8, -40)
      const [output] = await render([input])
      const settled = rmsDbBetween(output, 4, 8)
      expect(settled).to.be.within(-22, -14)
    })
  })

  it('turns loud speech down', () => {
    cy.then(async () => {
      const input = speech(8, -8)
      const [output] = await render([input])
      expect(rmsDbBetween(output, 4, 8)).to.be.below(rmsDbBetween(input, 4, 8) - 3)
      expect(peak(output)).to.be.at.most(CEILING)
    })
  })

  it('keeps every sample under the ceiling when a shout follows quiet speech', () => {
    cy.then(async () => {
      const input = concat(speech(4, -40), speech(1, -3), speech(2, -40))
      expect(peak(input)).to.be.above(1)
      const [output] = await render([input])
      expect(peak(output)).to.be.at.most(CEILING)
    })
  })

  it('does not lift pauses and hiss more than the speech around them', () => {
    cy.then(async () => {
      const input = concat(speech(4, -30), hiss(4, -70))
      const [output] = await render([input])
      const speechGain = rmsDbBetween(output, 2, 4) - rmsDbBetween(input, 2, 4)
      const hissGain = rmsDbBetween(output, 5, 8) - rmsDbBetween(input, 5, 8)
      expect(hissGain).to.be.at.most(speechGain + 1)
    })
  })

  it('keeps background hiss down in the pauses of a noisy recording', () => {
    cy.then(async () => {
      const talking = () => mix(speech(4, -30), hiss(4, -45))
      const input = concat(talking(), hiss(3, -45), talking(), hiss(3, -45))
      const [output] = await render([input])
      const hissBelowVoiceIn = rmsDbBetween(input, 9, 11) - rmsDbBetween(input, 12, 14)
      const hissBelowVoiceOut = rmsDbBetween(output, 9, 11) - rmsDbBetween(output, 12, 14)
      expect(hissBelowVoiceOut).to.be.at.least(hissBelowVoiceIn - 5)
    })
  })

  it("starts a new book without the previous book's boost after a reset", () => {
    cy.then(async () => {
      const input = concat(speech(8, -40), silence(1), speech(4, -18))
      const [output] = await render([input], 8.5)
      const settled = rmsDbBetween(output, 11, 13)
      expect(rmsDbBetween(output, 9, 9.1)).to.be.at.most(settled + 1)
    })
  })

  it('recovers within a few seconds after a loud moment', () => {
    cy.then(async () => {
      const input = concat(speech(6, -40), speech(1.5, -3), speech(8, -40))
      const [output] = await render([input])
      const before = rmsDbBetween(output, 3, 6)
      expect(rmsDbBetween(output, 10.5, 13.5)).to.be.at.least(before - 4)
    })
  })

  it('lifts a long quieter passage within a few seconds', () => {
    cy.then(async () => {
      const input = concat(speech(6, -25), speech(20, -45))
      const [output] = await render([input])
      const settled = rmsDbBetween(output, 20, 26)
      expect(rmsDbBetween(output, 11, 12)).to.be.at.least(settled - 3)
    })
  })

  it('never lifts more than 24 dB', () => {
    cy.then(async () => {
      const input = speech(8, -46)
      const [output] = await render([input])
      const lift = rmsDbBetween(output, 4, 8) - rmsDbBetween(input, 4, 8)
      expect(lift).to.be.within(20, 24.5)
    })
  })

  it('applies the same gain to both channels', () => {
    cy.then(async () => {
      const left = concat(speech(3, -40), speech(1, -3))
      const right = left.map((value) => value * 0.5)
      const [outLeft, outRight] = await render([left, right])
      for (let i = SAMPLE_RATE; i < outLeft.length; i += 997) {
        if (Math.abs(outLeft[i]) > 1e-3) expect(outRight[i] / outLeft[i]).to.be.closeTo(0.5, 1e-4)
      }
    })
  })
})
