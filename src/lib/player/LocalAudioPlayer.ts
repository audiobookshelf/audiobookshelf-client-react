import { withBasePath } from '@/lib/basePath'
import type { LibraryItem } from '@/types/api'
import { PlayerState } from '@/types/api'
import Hls from 'hls.js'
import type { AudioTrack } from './AudioTrack'

const AUTO_LEVEL_MODULE_URL = '/audio-worklets/auto-level-processor.js'
const AUTO_LEVEL_PROCESSOR_NAME = 'auto-level-processor'
// How long to wait for the AudioContext to start before leaving the audio unprocessed
const AUDIO_CONTEXT_START_TIMEOUT_MS = 1000

/**
 * Web Audio graph used by auto level. Once the audio element is routed through it, volume is applied
 * by `output` after auto level, so lowering the volume is not undone by auto level lifting it back.
 */
interface AudioGraph {
  context: AudioContext
  source: MediaElementAudioSourceNode
  autoLevel: AudioWorkletNode | null
  output: GainNode
}

/** Resolves true once the context is running, or false if it does not start in time. */
function waitForRunning(context: AudioContext, timeoutMs: number): Promise<boolean> {
  if (context.state === 'running') return Promise.resolve(true)
  return new Promise((resolve) => {
    const timer = setTimeout(() => finish(false), timeoutMs)
    const onStateChange = () => {
      if (context.state === 'running') finish(true)
    }
    function finish(running: boolean) {
      clearTimeout(timer)
      context.removeEventListener('statechange', onStateChange)
      resolve(running)
    }
    context.addEventListener('statechange', onStateChange)
    context.resume().catch(() => finish(false))
  })
}

// Playable MIME types that we check browser support for
const AUDIO_MIME_TYPES: string[] = ['audio/flac', 'audio/mpeg', 'audio/mp4', 'audio/ogg', 'audio/aac', 'audio/x-ms-wma', 'audio/x-aiff', 'audio/webm']

type PlayerEventMap = {
  stateChange: PlayerState
  timeupdate: number
  buffertimeUpdate: number
  durationChange: number
  error: Error
  finished: void
}

type PlayerEventCallback<K extends keyof PlayerEventMap> = (data: PlayerEventMap[K]) => void

type EventListeners = {
  [K in keyof PlayerEventMap]?: Set<PlayerEventCallback<K>>
}

/**
 * Track ranges are half-open, so seeking to the very end of the book matches no track. Resolve
 * it to the final track; otherwise the caller would seek within whichever track is loaded.
 *
 * Chapter starts are often whole seconds while track ends have fractions, so a seek can land in
 * the last sub-second of a file. Snap that onto the next track instead of playing into ended.
 */
const TRACK_END_SNAP_SECONDS = 1

function findTrackIndexAtTime(tracks: AudioTrack[], time: number): number {
  const index = tracks.findIndex((track) => track.containsTime(time))
  if (index < 0) {
    if (tracks.length === 0) return index
    return time >= tracks[tracks.length - 1].startOffset ? tracks.length - 1 : -1
  }

  const remaining = tracks[index].startOffset + tracks[index].duration - time
  if (remaining <= TRACK_END_SNAP_SECONDS && index < tracks.length - 1) {
    return index + 1
  }
  return index
}

/**
 * HTML5 Audio Player with HLS support
 * Manages audio playback for both direct play and HLS transcoded streams
 */
export class LocalAudioPlayer {
  private player: HTMLAudioElement | null = null
  private hlsInstance: Hls | null = null
  private listeners: EventListeners = {}

  // Track state
  private libraryItem: LibraryItem | null = null // null for public share pages
  private audioTracks: AudioTrack[] = []
  private currentTrackIndex = 0
  private isHlsTranscode = false
  private startTime = 0
  private trackStartTime = 0
  private isTrackLoading = false
  // The last load failed before reaching startTime, so the element's own time is meaningless
  private hasLoadFailed = false
  private playWhenReady = false

  // Volume and auto level
  private volume = 1
  private autoLevelEnabled = false
  private audioGraph: AudioGraph | null = null
  private audioGraphPromise: Promise<AudioGraph | null> | null = null

  // Supported MIME types (detected on init)
  readonly playableMimeTypes: string[] = []

  constructor() {
    this.initialize()
  }

  private get currentTrack(): AudioTrack | null {
    return this.audioTracks[this.currentTrackIndex] ?? null
  }

  /** The element paused because its track ended, and playback goes on with the next track */
  get isBetweenTracks(): boolean {
    return this.playWhenReady && !!this.player?.ended && this.currentTrackIndex < this.audioTracks.length - 1
  }

  /** The audio failed. The browser then also pauses the element if it was playing. */
  get hasFailed(): boolean {
    return !!this.player?.error
  }

  /**
   * Initialize the audio element and detect supported MIME types
   */
  private initialize(): void {
    // Remove existing player if any
    const existing = document.getElementById('audio-player')
    if (existing) {
      existing.remove()
    }

    // Create new audio element
    const audioEl = document.createElement('audio')
    audioEl.id = 'audio-player'
    audioEl.style.display = 'none'
    document.body.appendChild(audioEl)
    this.player = audioEl

    // Set up event listeners
    this.player.addEventListener('play', this.handlePlay)
    this.player.addEventListener('pause', this.handlePause)
    this.player.addEventListener('progress', this.handleProgress)
    this.player.addEventListener('ended', this.handleEnded)
    this.player.addEventListener('error', this.handleError)
    this.player.addEventListener('loadedmetadata', this.handleLoadedMetadata)
    this.player.addEventListener('seeked', this.handleSeeked)
    this.player.addEventListener('timeupdate', this.handleTimeUpdate)

    // Detect supported MIME types
    for (const mimeType of AUDIO_MIME_TYPES) {
      const canPlay = this.player.canPlayType(mimeType)
      if (canPlay) {
        this.playableMimeTypes.push(mimeType)
      }
    }

    console.log('[LocalAudioPlayer] Initialized with supported MIME types:', this.playableMimeTypes)
  }

  // Event emitter methods
  on<K extends keyof PlayerEventMap>(event: K, callback: PlayerEventCallback<K>): void {
    if (!this.listeners[event]) {
      this.listeners[event] = new Set<PlayerEventCallback<keyof PlayerEventMap>>()
    }
    this.listeners[event]!.add(callback as PlayerEventCallback<keyof PlayerEventMap>)
  }

  off<K extends keyof PlayerEventMap>(event: K, callback: PlayerEventCallback<K>): void {
    this.listeners[event]?.delete(callback as PlayerEventCallback<keyof PlayerEventMap>)
  }

  private emit<K extends keyof PlayerEventMap>(event: K, data: PlayerEventMap[K]): void {
    this.listeners[event]?.forEach((callback) => {
      ;(callback as PlayerEventCallback<K>)(data)
    })
  }

  // Event handlers (arrow functions for correct 'this' binding)
  private handlePlay = (): void => {
    this.emit('stateChange', PlayerState.PLAYING)
  }

  private handlePause = (): void => {
    // Changing src pauses the element; keep PLAYING until the load's seek lands.
    if (this.isTrackLoading && this.playWhenReady) return
    this.emit('stateChange', PlayerState.PAUSED)
  }

  private handleProgress = (): void => {
    const lastBufferTime = this.getLastBufferedTime()
    this.emit('buffertimeUpdate', lastBufferTime)
  }

  private handleEnded = (): void => {
    if (this.currentTrackIndex < this.audioTracks.length - 1) {
      // Has next track - load it
      console.log(`[LocalAudioPlayer] Track ended - loading next track ${this.currentTrackIndex + 1}`)
      this.currentTrackIndex++
      this.startTime = this.currentTrack?.startOffset ?? 0
      this.loadCurrentTrack()
    } else {
      // Finished all tracks. Playing again starts from the beginning.
      this.startTime = 0
      console.log('[LocalAudioPlayer] Playback finished')
      this.emit('stateChange', PlayerState.FINISHED)
      this.emit('finished', undefined)
    }
  }

  private handleError = (event: Event): void => {
    if (this.isTrackLoading) this.hasLoadFailed = true
    this.isTrackLoading = false
    const error = new Error('Audio playback error')
    console.error('[LocalAudioPlayer] Error:', event)
    this.emit('stateChange', PlayerState.ERROR)
    this.emit('error', error)
  }

  private handleSeeked = (): void => {
    // Only a load's own post-load seek completes the load; an ordinary seek must not resume playback.
    if (this.isTrackLoading) this.finishTrackLoad()
  }

  private finishTrackLoad(): void {
    this.isTrackLoading = false
    if (this.playWhenReady) {
      this.playWhenReady = false
      this.play()
    }
  }

  private handleLoadedMetadata = (): void => {
    if (!this.player) return

    // currentTime assignment is async, so getCurrentTime() must keep reporting trackStartTime
    // until 'seeked' confirms it landed.
    const needsSeek = !this.isHlsTranscode && this.player.currentTime !== this.trackStartTime
    if (needsSeek) {
      this.player.currentTime = this.trackStartTime
    }

    this.emit('durationChange', this.getDuration())
    if (!this.playWhenReady) {
      this.emit('stateChange', PlayerState.LOADED)
    }

    // Otherwise handleSeeked finishes the load once that seek lands.
    if (!needsSeek) {
      this.finishTrackLoad()
    }
  }

  private handleTimeUpdate = (): void => {
    // Only emit while paused; during playback usePlayerHandler polls getCurrentTime().
    if (this.player?.paused) {
      this.emit('timeupdate', this.getCurrentTime())
    }
  }

  /**
   * Set up the player with tracks and start time
   */
  set(libraryItem: LibraryItem | null, tracks: AudioTrack[], isHlsTranscode: boolean, startTime: number, playWhenReady = false): void {
    this.libraryItem = libraryItem
    this.audioTracks = tracks
    this.isHlsTranscode = isHlsTranscode
    this.playWhenReady = playWhenReady
    this.startTime = startTime

    // Clean up any existing HLS instance
    this.destroyHlsInstance()

    // A different book can be much louder or quieter; start auto level from neutral
    this.audioGraph?.autoLevel?.port.postMessage('reset')

    if (this.isHlsTranscode) {
      this.setHlsStream()
    } else {
      this.setDirectPlay()
    }
  }

  /**
   * Set up HLS streaming
   */
  private setHlsStream(): void {
    this.isTrackLoading = false
    this.hasLoadFailed = false
    this.trackStartTime = 0
    this.currentTrackIndex = 0

    if (!this.currentTrack || !this.player) return

    // iOS doesn't support MSE but has native HLS support
    if (!Hls.isSupported()) {
      console.warn('[LocalAudioPlayer] HLS.js not supported - using native player')
      this.player.src = this.currentTrack.relativeContentUrl
      this.player.currentTime = this.startTime
      return
    }

    const hlsOptions: Partial<Hls['config']> = {
      startPosition: this.startTime || -1,
      fragLoadPolicy: {
        default: {
          maxTimeToFirstByteMs: 10000,
          maxLoadTimeMs: 120000,
          timeoutRetry: {
            maxNumRetry: 4,
            retryDelayMs: 0,
            maxRetryDelayMs: 0
          },
          errorRetry: {
            maxNumRetry: 8,
            retryDelayMs: 1000,
            maxRetryDelayMs: 8000,
            shouldRetry: (retryConfig, retryCount, _isTimeout, httpStatus, retry) => {
              // Retry on 404 (fragment not yet ready)
              if (httpStatus?.code === 404 && (retryConfig?.maxNumRetry ?? 0) > retryCount) {
                console.log(`[HLS] Server 404 for fragment - retry ${retryCount} of ${retryConfig?.maxNumRetry}`)
                return true
              }
              return retry
            }
          }
        }
      }
    }

    this.hlsInstance = new Hls(hlsOptions)
    this.hlsInstance.attachMedia(this.player)

    this.hlsInstance.on(Hls.Events.MEDIA_ATTACHED, () => {
      if (!this.hlsInstance || !this.currentTrack) return

      this.hlsInstance.loadSource(this.currentTrack.relativeContentUrl)

      this.hlsInstance.on(Hls.Events.MANIFEST_PARSED, () => {
        console.log('[HLS] Manifest parsed')
      })

      this.hlsInstance.on(Hls.Events.ERROR, (_event, data) => {
        if (data.details === Hls.ErrorDetails.BUFFER_STALLED_ERROR) {
          console.error('[HLS] Buffer stalled error')
        } else if (data.details === Hls.ErrorDetails.FRAG_LOAD_ERROR) {
          // Only log if not retrying
          if (data.errorAction?.action !== 5) {
            console.error('[HLS] Fragment load error', data)
          }
        } else {
          console.error('[HLS] Error:', data.type, data.details, data)
        }
      })

      this.hlsInstance.on(Hls.Events.DESTROYING, () => {
        console.log('[HLS] Destroying instance')
      })
    })
  }

  /**
   * Set up direct play (no transcoding)
   */
  private setDirectPlay(): void {
    // Find the track that contains the start time
    const trackIndex = findTrackIndexAtTime(this.audioTracks, this.startTime)

    this.currentTrackIndex = trackIndex >= 0 ? trackIndex : 0
    this.loadCurrentTrack()
  }

  /**
   * Load the current track into the audio element
   */
  private loadCurrentTrack(): void {
    const track = this.currentTrack
    if (!track || !this.player) return

    // Calculate time offset within the track
    this.isTrackLoading = true
    this.hasLoadFailed = false
    this.trackStartTime = Math.max(0, this.startTime - track.startOffset)
    this.player.src = track.relativeContentUrl

    console.log(`[LocalAudioPlayer] Loading track: ${track.relativeContentUrl}`)
    this.player.load()
  }

  /**
   * Clean up HLS instance
   */
  private destroyHlsInstance(): void {
    if (this.hlsInstance?.destroy) {
      this.hlsInstance.destroy()
    }
    this.hlsInstance = null
  }

  /**
   * Completely destroy the player
   */
  destroy(): void {
    this.destroyHlsInstance()
    this.closeAudioGraph()

    if (this.player) {
      this.player.removeEventListener('play', this.handlePlay)
      this.player.removeEventListener('pause', this.handlePause)
      this.player.removeEventListener('progress', this.handleProgress)
      this.player.removeEventListener('ended', this.handleEnded)
      this.player.removeEventListener('error', this.handleError)
      this.player.removeEventListener('loadedmetadata', this.handleLoadedMetadata)
      this.player.removeEventListener('seeked', this.handleSeeked)
      this.player.removeEventListener('timeupdate', this.handleTimeUpdate)
      this.player.remove()
      this.player = null
    }

    this.listeners = {}
    this.audioTracks = []
    this.libraryItem = null
    this.isTrackLoading = false
  }

  /**
   * Reset and reload the stream (used on error to switch to HLS)
   */
  async resetStream(startTime: number): Promise<void> {
    this.destroyHlsInstance()
    await new Promise((resolve) => setTimeout(resolve, 1000))

    if (this.libraryItem) {
      this.set(this.libraryItem, this.audioTracks, this.isHlsTranscode, startTime, true)
    }
  }

  // Playback controls

  playPause(): void {
    if (!this.player) return
    if (this.player.paused) {
      this.play()
    } else {
      this.pause()
    }
  }

  play(): void {
    this.playWhenReady = true
    // play() usually runs from a user gesture, which is when browsers let audio contexts start
    if (this.autoLevelEnabled) void this.enableAutoLevel()
    if (this.audioGraph?.context.state === 'suspended') void this.audioGraph.context.resume()
    if (this.isTrackLoading) {
      // finishTrackLoad resumes once the load's own seek lands.
      return
    }
    const playPromise = this.player?.play()
    // play() returns a promise that rejects on failure; the 'error' event handler covers recovery
    playPromise?.catch(() => {})
  }

  pause(): void {
    this.playWhenReady = false
    this.player?.pause()
  }

  /**
   * Get current global playback time (across all tracks)
   */
  getCurrentTime(): number {
    if (this.isTrackLoading || this.hasLoadFailed) return this.startTime
    // hls.js moves the element from 0 to the start position only after the first segment has loaded.
    if (this.isHlsTranscode && this.player?.currentTime === 0) return this.startTime
    const trackOffset = this.currentTrack?.startOffset ?? 0
    return this.player ? trackOffset + this.player.currentTime : 0
  }

  /**
   * Get total duration (sum of all tracks)
   */
  getDuration(): number {
    if (!this.audioTracks.length) return 0
    const lastTrack = this.audioTracks[this.audioTracks.length - 1]
    return lastTrack.startOffset + lastTrack.duration
  }

  setPlaybackRate(rate: number): void {
    if (this.player) {
      this.player.playbackRate = rate
    }
  }

  setVolume(volume: number): void {
    this.volume = volume
    this.applyVolume()
  }

  private applyVolume(): void {
    if (!this.player) return
    // Keep slider values linear while giving listeners finer control at low volumes.
    const level = this.volume ** 2
    if (this.audioGraph) {
      // Routed through Web Audio: apply volume after auto level so auto level cannot undo it
      this.player.volume = 1
      this.audioGraph.output.gain.value = level
    } else {
      this.player.volume = level
    }
  }

  /**
   * Auto level lifts quiet speech and turns loud passages down, with a limiter so boosted peaks do
   * not distort. The audio element is only routed through Web Audio the first time it is turned on.
   */
  setAutoLevel(enabled: boolean): void {
    this.autoLevelEnabled = enabled
    if (!enabled) {
      this.disableAutoLevel()
    } else if (this.audioGraph || (this.player && !this.player.paused)) {
      // Otherwise wait for play(), so the audio context is created after the listener interacted
      void this.enableAutoLevel()
    }
  }

  private async enableAutoLevel(): Promise<void> {
    const graph = await this.ensureAudioGraph()
    if (!graph || graph !== this.audioGraph || !this.autoLevelEnabled || graph.autoLevel) return

    const autoLevel = new AudioWorkletNode(graph.context, AUTO_LEVEL_PROCESSOR_NAME)
    graph.source.disconnect()
    graph.source.connect(autoLevel)
    autoLevel.connect(graph.output)
    graph.autoLevel = autoLevel
  }

  private disableAutoLevel(): void {
    const graph = this.audioGraph
    if (!graph?.autoLevel) return
    graph.source.disconnect()
    graph.autoLevel.disconnect()
    graph.autoLevel = null
    graph.source.connect(graph.output)
  }

  /**
   * Create the Web Audio graph once. The element is only connected after the processor module has
   * loaded and the context is running, so a failure leaves playback untouched instead of silent.
   */
  private ensureAudioGraph(): Promise<AudioGraph | null> {
    if (this.audioGraph) return Promise.resolve(this.audioGraph)
    if (this.audioGraphPromise) return this.audioGraphPromise
    if (!this.player || typeof AudioContext === 'undefined' || typeof AudioWorkletNode === 'undefined') return Promise.resolve(null)

    const player = this.player
    // Created synchronously so a calling user gesture lets it start
    const context = new AudioContext()
    this.audioGraphPromise = (async () => {
      try {
        await context.audioWorklet.addModule(withBasePath(AUTO_LEVEL_MODULE_URL))
        const running = await waitForRunning(context, AUDIO_CONTEXT_START_TIMEOUT_MS)
        if (!running || this.player !== player) {
          await context.close()
          return null
        }
        const source = context.createMediaElementSource(player)
        const output = new GainNode(context)
        source.connect(output)
        output.connect(context.destination)
        this.audioGraph = { context, source, autoLevel: null, output }
        this.applyVolume()
        return this.audioGraph
      } catch (error) {
        console.error('[LocalAudioPlayer] Auto level unavailable:', error)
        void context.close().catch(() => {})
        return null
      } finally {
        this.audioGraphPromise = null
      }
    })()
    return this.audioGraphPromise
  }

  private closeAudioGraph(): void {
    if (this.audioGraph) {
      void this.audioGraph.context.close().catch(() => {})
      this.audioGraph = null
    }
  }

  /**
   * Seek to a global time position
   */
  seek(time: number, playWhenReady: boolean): void {
    if (!this.player) return

    // While loading, the caller may pass stale PAUSED/LOADED state; only play()/pause() may
    // change intent until the load finishes.
    if (!this.isTrackLoading) this.playWhenReady = playWhenReady
    const duration = this.getDuration()
    const boundedTime = Math.max(0, Math.min(time, duration))

    if (this.isHlsTranscode) {
      // HLS: just seek within the stream
      this.startTime = boundedTime
      const offsetTime = boundedTime - (this.currentTrack?.startOffset ?? 0)
      this.player.currentTime = Math.max(0, offsetTime)
    } else {
      // Direct play: may need to switch tracks
      const currentTrack = this.currentTrack
      if (!currentTrack) return

      const trackIndex = findTrackIndexAtTime(this.audioTracks, boundedTime)
      if (trackIndex >= 0 && trackIndex !== this.currentTrackIndex) {
        // Need to change track
        const nextTrack = this.audioTracks[trackIndex]
        this.startTime = nextTrack.startOffset + Math.max(0, boundedTime - nextTrack.startOffset)
        this.currentTrackIndex = trackIndex
        if (!this.isTrackLoading && !this.player.paused) {
          this.playWhenReady = true
        }
        this.loadCurrentTrack()
      } else {
        // Seek within current track
        const offsetTime = Math.max(0, Math.min(boundedTime - currentTrack.startOffset, currentTrack.duration))
        if (this.isTrackLoading || this.hasLoadFailed) {
          // Retarget the pending (or failed) load to this newer position.
          this.startTime = currentTrack.startOffset + offsetTime
          this.trackStartTime = offsetTime
        }
        // HAVE_NOTHING: setting currentTime throws in some browsers. loadedmetadata applies trackStartTime.
        if (this.player.readyState > HTMLMediaElement.HAVE_NOTHING) {
          this.player.currentTime = offsetTime
        }
      }
    }
  }

  // Buffering utilities

  private isValidDuration(duration: number): boolean {
    return duration != null && !isNaN(duration) && duration !== Infinity && duration !== -Infinity
  }

  private getBufferedRanges(): Array<{ start: number; end: number }> {
    if (!this.player) return []

    const ranges: Array<{ start: number; end: number }> = []
    const buffered = this.player.buffered

    for (let i = 0; i < buffered.length; i++) {
      let start = buffered.start(i)
      const end = buffered.end(i)

      if (!this.isValidDuration(start)) start = 0
      if (!this.isValidDuration(end)) continue

      ranges.push({ start, end })
    }

    return ranges
  }

  private getLastBufferedTime(): number {
    const ranges = this.getBufferedRanges()
    if (!ranges.length || !this.player) return 0

    // Find the range that contains current time
    const currentRange = ranges.find((r) => r.start < this.player!.currentTime && r.end > this.player!.currentTime)

    if (currentRange) return currentRange.end

    // Return end of last range
    return ranges[ranges.length - 1].end
  }
}
