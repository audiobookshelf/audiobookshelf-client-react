import { closePlaybackSession, startPlaybackSession, syncPlaybackSession } from '@/app/actions/playbackActions'
import { subscribeCastSessionActive } from '@/contexts/ChromecastContext'
import { useSocketEvent } from '@/contexts/SocketContext'
import { usePlaybackSession, type StartSessionOptions } from '@/hooks/usePlaybackSession'
import { usePlayerSettings, type PlayerSettings, type UsePlayerSettingsReturn } from '@/hooks/usePlayerSettings'
import { useSavedProgressCheck } from '@/hooks/useSavedProgressCheck'
import { mergeLibraryItemUpdate } from '@/lib/libraryItemUpdatedUtils'
import { AudioTrack } from '@/lib/player/AudioTrack'
import { CastPlayer } from '@/lib/player/CastPlayer'
import { getCastRemotePlayerHandles } from '@/lib/player/chromecastConstants'
import { isServerUp } from '@/lib/player/isServerUp'
import { LocalAudioPlayer } from '@/lib/player/LocalAudioPlayer'
import { PLAYER_PROGRESS_POLL_MS, resetPlayerProgress, setPlayerProgress } from '@/lib/player/playerProgressStore'
import { computeTranscodePercentReady } from '@/lib/player/streamProgressUtils'
import type { Chapter, LibraryItem, PlaybackSession, PlayMethod, StreamProgressPayload } from '@/types/api'
import { isBookMedia, PlayerState } from '@/types/api'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

// Module-level so the reference is stable across renders
const playbackActions = { startPlaybackSession, syncPlaybackSession, closePlaybackSession }

type PlayerBackend = LocalAudioPlayer | CastPlayer
type PlayerKind = 'local' | 'cast'

function createPlayerInstance(kind: PlayerKind): PlayerBackend {
  if (kind === 'cast') {
    const handles = getCastRemotePlayerHandles()
    if (!handles) {
      console.warn('[usePlayerHandler] Cast remote player unavailable, falling back to local player')
      return new LocalAudioPlayer()
    }
    return new CastPlayer(handles)
  }
  return new LocalAudioPlayer()
}

function getSessionOptions(kind: PlayerKind): StartSessionOptions {
  return {
    mediaPlayer: kind === 'cast' ? 'chromecast' : 'html5',
    forceDirectPlay: kind === 'cast'
  }
}

function normalizeChapters(chapters: Chapter[] | undefined): Chapter[] {
  return (chapters ?? []).map((chapter) => ({
    ...chapter,
    start: parseFloat((chapter.start ?? 0).toFixed(6)),
    end: parseFloat((chapter.end ?? 0).toFixed(6))
  }))
}

/** HTML5 currentTime can sit ~1ms shy of a chapter start after seek. */
const CHAPTER_START_SNAP_SECONDS = 0.001

function snapTimeToChapterStart(chapters: Chapter[], time: number): number {
  const boundaryChapter = chapters.find((chapter) => chapter.start >= time && chapter.start - time <= CHAPTER_START_SNAP_SECONDS)
  return boundaryChapter ? boundaryChapter.start : time
}

function chaptersEqual(a: Chapter[], b: Chapter[]): boolean {
  if (a.length !== b.length) return false
  return a.every((chapter, index) => {
    const other = b[index]
    return chapter.id === other.id && chapter.title === other.title && chapter.start === other.start && chapter.end === other.end
  })
}

interface UsePlayerHandlerOptions {
  isCasting?: boolean
}

export interface PlayerHandlerState {
  /** Current player state */
  playerState: PlayerState
  /** Playing, but silent until more audio is loaded or the saved progress is checked */
  isBuffering: boolean
  /** Total duration in seconds */
  duration: number
  /** HLS transcode segments ready on server (0–1); direct play stays at 1 */
  transcodePercentReady: number
  /** Current volume (0-1) */
  volume: number
  /** Whether using HLS transcode */
  isHlsTranscode: boolean
  /** Current play method */
  playMethod: PlayMethod | null
  /** Active session ID */
  sessionId: string | null
  /** Display title from session */
  displayTitle: string | null
  /** Display author from session */
  displayAuthor: string | null
  /** Current chapters */
  chapters: Chapter[]
  /** Current chapter */
  currentChapter: Chapter | null
  /** Next chapter */
  nextChapter: Chapter | null
  /** Previous chapter */
  previousChapter: Chapter | null
  /** Player settings (persisted in local storage). useChapterTrack is forced off when the current item has no chapters. */
  settings: PlayerSettings
}

export interface PlayerHandlerControls {
  /** Load and start playing a library item */
  load: (libraryItem: LibraryItem, episodeId?: string | null, startTimeOverride?: number) => Promise<void>
  /** Play */
  play: () => void
  /** Pause */
  pause: () => void
  /** Toggle play/pause */
  playPause: () => void
  /** Seek to a specific time. Syncs progress when paused unless `shouldSync` is false. */
  seek: (time: number, shouldSync?: boolean) => void
  /** Jump forward by configured amount */
  jumpForward: () => void
  /** Jump backward by configured amount */
  jumpBackward: () => void
  /** Set volume (0-1) */
  setVolume: (volume: number) => void
  /** Toggle mute on/off */
  toggleMute: () => void
  /** Set playback rate */
  setPlaybackRate: (rate: number) => void
  /** Increment playback rate by configured amount */
  incrementPlaybackRate: () => void
  /** Decrement playback rate by configured amount */
  decrementPlaybackRate: () => void
  /** Update player settings */
  updateSettings: UsePlayerSettingsReturn['updateSettings']
  /** Stop local/cast output immediately without ending the playback session. */
  stopPlaybackImmediately: () => void
  /** Close the player and end session. `localOnly` skips the server call (the server already closed it). */
  closePlayer: (localOnly?: boolean) => Promise<void>
  /** Read playback time from the player instance (for handlers without tick subscriptions). */
  getCurrentTime: () => number
  /** True if this client itself asked the server to close that session (so a `user_session_closed` for it is just an echo) */
  wasSessionClosedLocally: (sessionId: string) => boolean
}

export interface PlayerHandler {
  state: PlayerHandlerState
  controls: PlayerHandlerControls
}

export interface UsePlayerHandlerReturn extends PlayerHandler {
  /** Register a handler for when the current item finishes (updated via useEffect in callers). */
  setOnPlaybackFinished: (handler: (() => void) | undefined) => void
}

// ============================================================================
// Hook
// ============================================================================

/**
 * Hook that manages the audio player and playback sessions.
 * This is the main orchestrator for audio playback - it instantiates
 * the LocalAudioPlayer or CastPlayer and coordinates with the server for session management.
 */
export function usePlayerHandler(options: UsePlayerHandlerOptions = {}): UsePlayerHandlerReturn {
  const isCastingRef = useRef(options.isCasting ?? false)
  isCastingRef.current = options.isCasting ?? false

  const onPlaybackFinishedRef = useRef<(() => void) | undefined>(undefined)

  const setOnPlaybackFinished = useCallback((handler: (() => void) | undefined) => {
    onPlaybackFinishedRef.current = handler
  }, [])
  // Player settings (persisted in local storage)
  const {
    settings,
    setVolume: setPersistedVolume,
    toggleMute: togglePersistedMute,
    setPlaybackRate: setPersistedPlaybackRate,
    incrementPlaybackRate: incrementPersistedPlaybackRate,
    decrementPlaybackRate: decrementPersistedPlaybackRate,
    updateSettings
  } = usePlayerSettings()

  // Player state
  const [playerState, setPlayerState] = useState<PlayerState>(PlayerState.IDLE)
  const [isWaitingForAudio, setIsWaitingForAudio] = useState(false)
  const currentTimeRef = useRef(0)
  const bufferedTimeRef = useRef(0)
  const [duration, setDuration] = useState(0)
  const [transcodePercentReady, setTranscodePercentReady] = useState(1)
  const [isHlsTranscode, setIsHlsTranscode] = useState(false)
  const isHlsTranscodeRef = useRef(false)
  isHlsTranscodeRef.current = isHlsTranscode
  const [playMethod, setPlayMethod] = useState<PlayMethod | null>(null)
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [displayTitle, setDisplayTitle] = useState<string | null>(null)
  const [displayAuthor, setDisplayAuthor] = useState<string | null>(null)
  const [chapters, setChapters] = useState<Chapter[]>([])
  const [currentChapter, setCurrentChapter] = useState<Chapter | null>(null)
  const [nextChapter, setNextChapter] = useState<Chapter | null>(null)
  const [previousChapter, setPreviousChapter] = useState<Chapter | null>(null)
  const chaptersRef = useRef(chapters)
  chaptersRef.current = chapters

  const syncChapterNav = useCallback((time: number) => {
    const chapterList = chaptersRef.current
    const current = chapterList.find((chapter) => chapter.start <= time && chapter.end > time) ?? null
    const next = chapterList.find((chapter) => chapter.start > time && chapter.end > time) ?? null
    const previous = chapterList.findLast((chapter) => chapter.end <= time && chapter.start < time) ?? null

    setCurrentChapter((prev) => (prev === current ? prev : current))
    setNextChapter((prev) => (prev === next ? prev : next))
    setPreviousChapter((prev) => (prev === previous ? prev : previous))
  }, [])

  const setPlaybackTime = useCallback(
    (time: number, bufferedTime = bufferedTimeRef.current) => {
      time = snapTimeToChapterStart(chaptersRef.current, time)
      currentTimeRef.current = time
      bufferedTimeRef.current = bufferedTime
      setPlayerProgress(time, bufferedTime)
      syncChapterNav(time)
    },
    [syncChapterNav]
  )

  const pollPlaybackProgress = useCallback(() => {
    if (!playerRef.current) return
    setPlaybackTime(playerRef.current.getCurrentTime(), bufferedTimeRef.current)
  }, [setPlaybackTime])

  const playerRef = useRef<PlayerBackend | null>(null)
  const playerKindRef = useRef<PlayerKind>('local')
  const audioTracksRef = useRef<AudioTrack[]>([])
  const libraryItemRef = useRef<LibraryItem | null>(null)
  const episodeIdRef = useRef<string | null>(null)
  // Incremented by every operation that replaces or tears down the current playback (load, switchPlayer,
  // transcode retry, closePlayer). Each one awaits closeSession before touching the refs and player, and
  // must give up if a newer operation started in the meantime.
  const playRequestRef = useRef(0)
  // Whether the user wants audio to play. A session re-created by a transcode retry starts only if so.
  const playIntentRef = useRef(false)
  // Latest seek while a session is being re-created. It is newer than the time in that session.
  const seekDuringRetryRef = useRef<number | null>(null)
  // Set while the current transcoded stream replaces a failed one: the segment that one failed on
  const rebuiltAfterRef = useRef<{ failedSegment: number | null } | null>(null)
  // Where newer progress of another device moved the player. Closing a session can find it.
  const movedToRef = useRef<number | null>(null)
  // Incremented to cancel a play that still waits for the saved progress
  const pendingPlayRef = useRef(0)
  const isPlayPendingRef = useRef(false)
  const [isPlayPending, setIsPlayPending] = useState(false)
  // The player keeps the audio of the previous item until the session of the new one is ready
  const isPreviousItemAudioRef = useRef(false)

  // Refs for values needed in callbacks (to avoid stale closures)
  const playbackRateRef = useRef(settings.playbackRate)
  playbackRateRef.current = settings.playbackRate

  const volumeRef = useRef(settings.volume)
  volumeRef.current = settings.volume

  const playerStateRef = useRef(playerState)
  playerStateRef.current = playerState

  const jumpForwardAmountRef = useRef(settings.jumpForwardAmount)
  jumpForwardAmountRef.current = settings.jumpForwardAmount

  const jumpBackwardAmountRef = useRef(settings.jumpBackwardAmount)
  jumpBackwardAmountRef.current = settings.jumpBackwardAmount

  // ============================================================================
  // Session Management
  // ============================================================================

  const handleSessionReady = useCallback((session: PlaybackSession, audioTracks: AudioTrack[], hlsTranscode: boolean) => {
    setSessionId(session.id)
    setDisplayTitle(session.displayTitle)
    setDisplayAuthor(session.displayAuthor)
    setChapters(normalizeChapters(session.chapters))
    setPlayMethod(session.playMethod)
    isHlsTranscodeRef.current = hlsTranscode
    setIsHlsTranscode(hlsTranscode)
    setTranscodePercentReady(hlsTranscode ? 0 : 1)
    setDuration(session.duration)

    audioTracksRef.current = audioTracks

    const item = libraryItemRef.current
    const player = playerRef.current
    if (!player || !item) return

    const startTime = seekDuringRetryRef.current ?? session.currentTime
    seekDuringRetryRef.current = null
    isPreviousItemAudioRef.current = false

    void (async () => {
      if (playerKindRef.current === 'cast') {
        await player.set(item, audioTracks, hlsTranscode, session.currentTime, true)
      } else {
        player.set(item, audioTracks, hlsTranscode, startTime, playIntentRef.current)
      }
    })()
  }, [])

  /** Playback must not start by itself later, when the server is back. Pressing play tries again. */
  const stopInErrorState = useCallback(() => {
    playIntentRef.current = false
    setPlayerState(PlayerState.ERROR)
  }, [])

  const handleSessionError = useCallback(
    (error: Error) => {
      console.error('[usePlayerHandler] Session error:', error)
      stopInErrorState()
    },
    [stopInErrorState]
  )

  const moveToNewerProgressRef = useRef<(time: number, isFinished: boolean) => void>(() => {})
  const progressCheck = useSavedProgressCheck((time, isFinished) => moveToNewerProgressRef.current(time, isFinished))

  const { startSession, closeSession, syncProgress, startSyncInterval, stopSyncInterval, getSessionId, wasClosedLocally } = usePlaybackSession({
    actions: playbackActions,
    progressCheck,
    onSessionReady: handleSessionReady,
    onError: handleSessionError
  })

  const syncProgressRef = useRef(syncProgress)
  syncProgressRef.current = syncProgress

  const handleStreamProgress = useCallback(
    (data: StreamProgressPayload) => {
      if (playerKindRef.current !== 'local' || !isHlsTranscodeRef.current) return
      if (getSessionId() !== data.stream || !data.numSegments) return

      setTranscodePercentReady(computeTranscodePercentReady(data.chunks, data.numSegments))
    },
    [getSessionId]
  )

  const handleStreamReady = useCallback(() => {
    if (playerKindRef.current !== 'local' || !isHlsTranscodeRef.current) return
    setTranscodePercentReady(1)
  }, [])

  useSocketEvent<StreamProgressPayload>('stream_progress', handleStreamProgress, [handleStreamProgress])
  useSocketEvent('stream_ready', handleStreamReady, [handleStreamReady])

  const handleItemUpdated = useCallback(
    (libraryItem: LibraryItem) => {
      const currentItem = libraryItemRef.current
      if (!currentItem || libraryItem.id !== currentItem.id) return
      if (!isBookMedia(libraryItem.media)) return

      const mergedItem = mergeLibraryItemUpdate(currentItem, libraryItem)
      libraryItemRef.current = mergedItem

      const updatedChapters = normalizeChapters(libraryItem.media.chapters)
      if (chaptersEqual(chaptersRef.current, updatedChapters)) return

      chaptersRef.current = updatedChapters
      setChapters(updatedChapters)
      syncChapterNav(currentTimeRef.current)
    },
    [syncChapterNav]
  )

  const handleItemsUpdated = useCallback(
    (libraryItems: LibraryItem[]) => {
      for (const libraryItem of libraryItems) {
        handleItemUpdated(libraryItem)
      }
    },
    [handleItemUpdated]
  )

  useSocketEvent<LibraryItem>('item_updated', handleItemUpdated, [handleItemUpdated])
  useSocketEvent<LibraryItem[]>('items_updated', handleItemsUpdated, [handleItemsUpdated])

  const isRetryingTranscodeRef = useRef(false)
  const retryWithForceTranscodeRef = useRef<() => Promise<void>>(async () => {})

  /** Another device has listened further while this client was disconnected. Go on from there, once the user presses play. */
  moveToNewerProgressRef.current = (time, isFinished) => {
    const player = playerRef.current
    // The item is being replaced
    if (!player || isPreviousItemAudioRef.current) return

    playIntentRef.current = false
    // Playing would start the item over and mark it as not finished. That takes another press.
    if (isFinished) cancelPendingPlay()
    stopSyncInterval()
    // Pausing a cast player that is paused already would start it
    if (player instanceof LocalAudioPlayer || playerStateRef.current === PlayerState.PLAYING) player.pause()

    movedToRef.current = time
    // Without a session, a new one is about to load its audio
    if (isRetryingTranscodeRef.current || !getSessionId()) seekDuringRetryRef.current = time
    void Promise.resolve(player.seek(time, false))
    setPlaybackTime(player.getCurrentTime())
  }

  retryWithForceTranscodeRef.current = async () => {
    const item = libraryItemRef.current
    const player = playerRef.current
    if (!item || !(player instanceof LocalAudioPlayer)) return
    if (playerKindRef.current !== 'local' || isCastingRef.current) return
    if (isRetryingTranscodeRef.current) return

    // Switching from direct play to a transcoded stream does not count as a rebuild
    if (isHlsTranscodeRef.current) {
      const previous = rebuiltAfterRef.current
      if (previous && !player.hasRecoveredFrom(previous.failedSegment)) {
        console.error('[usePlayerHandler] The new HLS stream failed too - giving up')
        stopInErrorState()
        return
      }
      rebuiltAfterRef.current = { failedSegment: player.failedHlsSegment }
    }

    isRetryingTranscodeRef.current = true
    const request = ++playRequestRef.current

    try {
      console.log('[usePlayerHandler] Audio player error - starting a new HLS stream')

      const resumeTime = player.getCurrentTime()
      stopSyncInterval()
      // Right away: until then the player shows a play button, although playback may go on by itself
      setPlayerState(PlayerState.LOADING)

      const canStart = await isServerUp()
      if (request !== playRequestRef.current) return
      if (!canStart) {
        console.error('[usePlayerHandler] The server is down - giving up')
        stopInErrorState()
        return
      }

      if (getSessionId()) {
        await closeSession(() => resumeTime)
      }
      if (request !== playRequestRef.current) return

      // The server may not have received the seek that triggered the failed request
      await startSession(item, player.playableMimeTypes, episodeIdRef.current ?? undefined, resumeTime, {
        ...getSessionOptions('local'),
        forceTranscode: true
      })
    } finally {
      isRetryingTranscodeRef.current = false
      seekDuringRetryRef.current = null
    }
  }

  // ============================================================================
  // Player Setup
  // ============================================================================

  const setupPlayerListeners = useCallback(
    (player: PlayerBackend) => {
      player.on('stateChange', (state) => {
        setPlayerState(state)

        // The browser can also start and pause playback. The audio element also pauses
        // when its audio is replaced, or a track ends, which says nothing about what the user wants.
        const isAutomaticPause = player instanceof LocalAudioPlayer && (playerStateRef.current === PlayerState.LOADING || player.isBetweenTracks)
        if (state === PlayerState.PLAYING) {
          playIntentRef.current = true
        } else if (state === PlayerState.PAUSED && !isAutomaticPause) {
          playIntentRef.current = false
        }

        if (state === PlayerState.PLAYING) {
          // Start sync interval when playing
          startSyncInterval(() => playerRef.current?.getCurrentTime() ?? 0)
          // Apply playback rate and volume from refs to avoid stale closures
          player.setPlaybackRate(playbackRateRef.current)
          player.setVolume(volumeRef.current)
        } else {
          stopSyncInterval()
        }

        // Update current time on state changes
        if (state !== PlayerState.LOADING) {
          setPlaybackTime(player.getCurrentTime())
        }

        // Update duration when loaded
        if (state === PlayerState.LOADED || state === PlayerState.PLAYING) {
          setDuration(player.getDuration())
        }
      })

      player.on('buffertimeUpdate', (time) => {
        setPlaybackTime(currentTimeRef.current, time)
      })

      player.on('bufferingChange', setIsWaitingForAudio)

      player.on('durationChange', (dur) => {
        setDuration(dur)
      })

      player.on('error', (error) => {
        console.error('[usePlayerHandler] Player error:', error)
        if (isPreviousItemAudioRef.current) return
        void retryWithForceTranscodeRef.current()
      })

      player.on('finished', () => {
        void (async () => {
          stopSyncInterval()

          const player = playerRef.current
          if (!player) {
            onPlaybackFinishedRef.current?.()
            return
          }

          const duration = player.getDuration()
          const finalTime = duration > 0 ? duration : player.getCurrentTime()
          setPlaybackTime(finalTime)
          const isUpToDate = await syncProgressRef.current(finalTime, { force: true })
          // The player has moved to the newer progress of another device instead
          if (!isUpToDate) return
          onPlaybackFinishedRef.current?.()
        })()
      })
    },
    [startSyncInterval, stopSyncInterval, setPlaybackTime]
  )

  // Single progress poll during playback
  useEffect(() => {
    if (playerState !== PlayerState.PLAYING) return

    pollPlaybackProgress()
    const interval = setInterval(pollPlaybackProgress, PLAYER_PROGRESS_POLL_MS)
    return () => clearInterval(interval)
  }, [playerState, pollPlaybackProgress])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      // Without a player, it would save position 0
      stopSyncInterval()
      if (playerRef.current) {
        playerRef.current.destroy()
        playerRef.current = null
      }
    }
  }, [stopSyncInterval])

  const cancelPendingPlay = useCallback(() => {
    pendingPlayRef.current++
    isPlayPendingRef.current = false
    setIsPlayPending(false)
  }, [])

  const switchPlayer = useCallback(
    async (targetKind: PlayerKind) => {
      const item = libraryItemRef.current
      if (!item) return

      const request = ++playRequestRef.current
      cancelPendingPlay()
      rebuiltAfterRef.current = null
      movedToRef.current = null
      const resumeTime = playerRef.current?.getCurrentTime() ?? 0
      const episodeId = episodeIdRef.current

      stopSyncInterval()
      if (getSessionId()) {
        await closeSession(() => playerRef.current?.getCurrentTime() ?? resumeTime)
      }
      if (request !== playRequestRef.current) return

      playerRef.current?.destroy()
      playerRef.current = null

      setPlayerState(PlayerState.LOADING)

      const player = createPlayerInstance(targetKind)
      playerRef.current = player
      playerKindRef.current = targetKind
      setupPlayerListeners(player)

      // Switching the output always starts playback
      playIntentRef.current = true
      const startTime = movedToRef.current ?? resumeTime
      const session = await startSession(item, player.playableMimeTypes, episodeId ?? undefined, startTime, getSessionOptions(targetKind))
      // Not followed yet if this replaced a load that was still starting
      if (session) progressCheck.track(item.id, episodeId, session)
    },
    [cancelPendingPlay, closeSession, getSessionId, progressCheck, setupPlayerListeners, startSession, stopSyncInterval]
  )

  useEffect(() => {
    return subscribeCastSessionActive((isActive) => {
      if (!libraryItemRef.current) return

      queueMicrotask(() => {
        if (isActive && playerKindRef.current === 'local') {
          void switchPlayer('cast')
        } else if (!isActive && playerKindRef.current === 'cast') {
          void switchPlayer('local')
        }
      })
    })
  }, [switchPlayer])

  // ============================================================================
  // Controls
  // ============================================================================

  const load = useCallback(
    async (libraryItem: LibraryItem, episodeId?: string | null, startTimeOverride?: number) => {
      const request = ++playRequestRef.current
      cancelPendingPlay()
      playIntentRef.current = true
      seekDuringRetryRef.current = null
      rebuiltAfterRef.current = null
      isPreviousItemAudioRef.current = true

      // Enter LOADING before closing the previous session so UI does not keep
      // showing PLAYING for the newly selected item while closeSession awaits.
      playerStateRef.current = PlayerState.LOADING
      setPlayerState(PlayerState.LOADING)

      // Close existing session if any (use session ref, not React state, to avoid stale/double close)
      if (getSessionId()) {
        stopSyncInterval()
        await closeSession(() => playerRef.current?.getCurrentTime() ?? 0)
      }

      // A newer load (or a close) started while the old session was closing: it owns the player now
      if (request !== playRequestRef.current) return

      progressCheck.stopTracking()

      // Store reference to library item
      libraryItemRef.current = libraryItem
      episodeIdRef.current = episodeId ?? null
      isHlsTranscodeRef.current = false
      setIsHlsTranscode(false)
      setTranscodePercentReady(1)

      const targetKind: PlayerKind = isCastingRef.current && getCastRemotePlayerHandles() ? 'cast' : 'local'

      if (!playerRef.current || playerKindRef.current !== targetKind) {
        playerRef.current?.destroy()
        playerRef.current = createPlayerInstance(targetKind)
        playerKindRef.current = targetKind
        setupPlayerListeners(playerRef.current)
      }

      // Start session - this will trigger handleSessionReady which starts playback unless the user paused meanwhile
      const session = await startSession(
        libraryItem,
        playerRef.current.playableMimeTypes,
        episodeId ?? undefined,
        startTimeOverride,
        getSessionOptions(targetKind)
      )
      if (session) progressCheck.track(libraryItem.id, episodeId ?? null, session)
    },
    [cancelPendingPlay, closeSession, getSessionId, progressCheck, stopSyncInterval, setupPlayerListeners, startSession]
  )

  /** After the audio of the current item failed for good, pressing play tries once more. Returns whether it does. */
  const retryFailedAudio = useCallback(() => {
    if (playerStateRef.current !== PlayerState.ERROR || !(playerRef.current instanceof LocalAudioPlayer)) return false
    if (isPreviousItemAudioRef.current || isRetryingTranscodeRef.current) return false
    rebuiltAfterRef.current = null
    void retryWithForceTranscodeRef.current()
    return true
  }, [])

  const startPlayback = useCallback(() => {
    playIntentRef.current = true
    if (retryFailedAudio()) return
    playerRef.current?.play()
  }, [retryFailedAudio])

  /** Another device may have listened further while this client was disconnected. If so, the check moves the player first. */
  const playAfterProgressCheck = useCallback(() => {
    if (isPlayPendingRef.current) return
    const pendingPlay = ++pendingPlayRef.current
    isPlayPendingRef.current = true
    setIsPlayPending(true)

    void progressCheck.checkBeforePlay().then(() => {
      if (pendingPlay !== pendingPlayRef.current) return
      cancelPendingPlay()
      // Something else may have started it, for example the remote control of a cast device
      if (playerStateRef.current !== PlayerState.PLAYING) startPlayback()
    })
  }, [cancelPendingPlay, progressCheck, startPlayback])

  const play = useCallback(() => {
    // Browsers may only allow playback right after a user action, so don't wait without a reason
    if (playerStateRef.current !== PlayerState.PLAYING && progressCheck.isNeeded()) playAfterProgressCheck()
    else startPlayback()
  }, [playAfterProgressCheck, progressCheck, startPlayback])

  const pause = useCallback(() => {
    cancelPendingPlay()
    playIntentRef.current = false
    playerRef.current?.pause()
  }, [cancelPendingPlay])

  const playPause = useCallback(() => {
    if (isPlayPendingRef.current) {
      cancelPendingPlay()
      return
    }
    if (playerStateRef.current === PlayerState.LOADING) return
    if (playerStateRef.current !== PlayerState.PLAYING && progressCheck.isNeeded()) {
      playAfterProgressCheck()
      return
    }
    playIntentRef.current = playerStateRef.current !== PlayerState.PLAYING
    if (retryFailedAudio()) return
    playerRef.current?.playPause()
  }, [cancelPendingPlay, playAfterProgressCheck, progressCheck, retryFailedAudio])

  const seek = useCallback(
    (time: number, shouldSync = true) => {
      if (!playerRef.current) return
      const isPlaying = playerStateRef.current === PlayerState.PLAYING
      if (isRetryingTranscodeRef.current) seekDuringRetryRef.current = time
      void Promise.resolve(playerRef.current.seek(time, isPlaying))
      setPlaybackTime(playerRef.current.getCurrentTime())
      // Update progress if paused
      if (!isPlaying && shouldSync) void syncProgressRef.current(time)
    },
    [setPlaybackTime]
  )

  const jumpForward = useCallback(() => {
    const player = playerRef.current
    if (!player) return
    const newTime = Math.min(player.getCurrentTime() + jumpForwardAmountRef.current, player.getDuration())
    seek(newTime)
  }, [seek])

  const jumpBackward = useCallback(() => {
    const player = playerRef.current
    if (!player) return
    const newTime = Math.max(player.getCurrentTime() - jumpBackwardAmountRef.current, 0)
    seek(newTime)
  }, [seek])

  const setVolume = useCallback(
    (vol: number) => {
      setPersistedVolume(vol)
      playerRef.current?.setVolume(vol)
    },
    [setPersistedVolume]
  )

  const toggleMute = useCallback(() => {
    const newVolume = togglePersistedMute()
    playerRef.current?.setVolume(newVolume)
  }, [togglePersistedMute])

  const setPlaybackRate = useCallback(
    (rate: number) => {
      setPersistedPlaybackRate(rate)
      playerRef.current?.setPlaybackRate(rate)
    },
    [setPersistedPlaybackRate]
  )

  const incrementPlaybackRate = useCallback(() => {
    const newRate = incrementPersistedPlaybackRate()
    playerRef.current?.setPlaybackRate(newRate)
  }, [incrementPersistedPlaybackRate])

  const decrementPlaybackRate = useCallback(() => {
    const newRate = decrementPersistedPlaybackRate()
    playerRef.current?.setPlaybackRate(newRate)
  }, [decrementPersistedPlaybackRate])

  const getCurrentTime = useCallback(() => playerRef.current?.getCurrentTime() ?? currentTimeRef.current, [])

  const stopPlaybackImmediately = useCallback(() => {
    cancelPendingPlay()
    stopSyncInterval()

    if (playerRef.current) {
      playerRef.current.destroy()
      playerRef.current = null
    }

    if (playerStateRef.current !== PlayerState.IDLE) {
      setPlayerState(PlayerState.IDLE)
    }
  }, [cancelPendingPlay, stopSyncInterval])

  const closePlayer = useCallback(
    async (localOnly = false) => {
      const savedTime = playerRef.current?.getCurrentTime() ?? currentTimeRef.current
      playRequestRef.current++ // cancels a load that is still waiting for the old session to close
      stopPlaybackImmediately()
      await closeSession(localOnly ? undefined : () => savedTime, localOnly)
      progressCheck.stopTracking()

      // Reset state
      setPlayerState(PlayerState.IDLE)
      currentTimeRef.current = 0
      bufferedTimeRef.current = 0
      resetPlayerProgress()
      setDuration(0)
      setTranscodePercentReady(1)
      setSessionId(null)
      setDisplayTitle(null)
      setDisplayAuthor(null)
      setChapters([])
      setCurrentChapter(null)
      setNextChapter(null)
      setPreviousChapter(null)
      setPlayMethod(null)
      isHlsTranscodeRef.current = false
      setIsHlsTranscode(false)
      audioTracksRef.current = []
      libraryItemRef.current = null
      episodeIdRef.current = null
      rebuiltAfterRef.current = null
      playerKindRef.current = 'local'
    },
    [closeSession, progressCheck, stopPlaybackImmediately]
  )

  // Keep the saved chapter-track preference, but treat it as off when this item has no chapters
  const effectiveSettings = useMemo(() => {
    if (chapters.length > 0 || !settings.useChapterTrack) {
      return settings
    }
    return { ...settings, useChapterTrack: false }
  }, [settings, chapters.length])

  const controls = useMemo(
    (): PlayerHandlerControls => ({
      load,
      play,
      pause,
      playPause,
      seek,
      jumpForward,
      jumpBackward,
      setVolume,
      toggleMute,
      setPlaybackRate,
      incrementPlaybackRate,
      decrementPlaybackRate,
      updateSettings,
      stopPlaybackImmediately,
      closePlayer,
      getCurrentTime,
      wasSessionClosedLocally: wasClosedLocally
    }),
    [
      load,
      play,
      pause,
      playPause,
      seek,
      jumpForward,
      jumpBackward,
      setVolume,
      toggleMute,
      setPlaybackRate,
      incrementPlaybackRate,
      decrementPlaybackRate,
      updateSettings,
      stopPlaybackImmediately,
      closePlayer,
      getCurrentTime,
      wasClosedLocally
    ]
  )

  return {
    state: {
      playerState,
      isBuffering: isPlayPending || (isWaitingForAudio && playerState === PlayerState.PLAYING),
      duration,
      transcodePercentReady,
      volume: settings.volume,
      isHlsTranscode,
      playMethod,
      sessionId,
      displayTitle,
      displayAuthor,
      chapters,
      currentChapter,
      nextChapter,
      previousChapter,
      settings: effectiveSettings
    },
    controls,
    setOnPlaybackFinished
  }
}
