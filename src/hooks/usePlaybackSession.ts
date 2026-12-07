import type { closePlaybackSession, startPlaybackSession, syncPlaybackSession } from '@/app/actions/playbackActions'
import { useGlobalToast } from '@/contexts/ToastContext'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { ApiError } from '@/lib/apiErrors'
import { generateUUID } from '@/lib/cryptoUtils'
import { AudioTrack } from '@/lib/player/AudioTrack'
import type { LibraryItem, PlaybackSession, StartSessionPayload } from '@/types/api'
import { PlayMethod } from '@/types/api'
import { useCallback, useRef } from 'react'

const FIRST_SYNC_DELAY = 20 // seconds - first sync after this much listening time
const SUBSEQUENT_SYNC_INTERVAL = 10 // seconds - subsequent syncs every this many seconds

// Generate or retrieve a persistent device ID
function getDeviceId(): string {
  if (typeof window === 'undefined') return 'server'

  let deviceId = localStorage.getItem('absDeviceId')
  if (!deviceId) {
    deviceId = generateUUID()
    localStorage.setItem('absDeviceId', deviceId)
  }
  return deviceId
}

/**
 * Server calls the hook depends on. They are passed in (not imported) so the hook can be tested
 * without a Next server, and so tests can control when each request resolves.
 */
export interface PlaybackSessionActions {
  startPlaybackSession: typeof startPlaybackSession
  syncPlaybackSession: typeof syncPlaybackSession
  closePlaybackSession: typeof closePlaybackSession
}

interface UsePlaybackSessionOptions {
  /** Server actions to use. Must be a stable reference (module constant), or the callbacks below are recreated every render */
  actions: PlaybackSessionActions
  /** Callback when session is ready */
  onSessionReady?: (session: PlaybackSession, audioTracks: AudioTrack[], isHlsTranscode: boolean) => void
  /** Callback on session error */
  onError?: (error: Error) => void
  /** Get current playback time */
  getCurrentTime?: () => number
}

export interface StartSessionOptions {
  mediaPlayer?: StartSessionPayload['mediaPlayer']
  forceDirectPlay?: boolean
  forceTranscode?: boolean
}

interface UsePlaybackSessionReturn {
  /** Start a new playback session */
  startSession: (
    libraryItem: LibraryItem,
    supportedMimeTypes: string[],
    episodeId?: string,
    startTimeOverride?: number,
    options?: StartSessionOptions
  ) => Promise<PlaybackSession | null>
  /** Sync progress to server */
  syncProgress: (currentTime: number, options?: { force?: boolean }) => Promise<void>
  /** Close the current session. `localOnly` drops it without telling the server */
  closeSession: (getCurrentTime?: () => number, localOnly?: boolean) => Promise<void>
  /** Start the sync interval (call when playback starts) */
  startSyncInterval: (getCurrentTime: () => number) => void
  /** Stop the sync interval (call when playback stops) */
  stopSyncInterval: () => void
  /** Get the current session ID */
  getSessionId: () => string | null
  /** True if this client itself asked the server to close that session */
  wasClosedLocally: (sessionId: string) => boolean
}

/**
 * Hook for managing playback sessions with the server
 * Handles session lifecycle: start, sync progress, and close
 */
export function usePlaybackSession(options: UsePlaybackSessionOptions): UsePlaybackSessionReturn {
  const { onSessionReady, onError, actions } = options
  const { showToast, removeToast } = useGlobalToast()
  const t = useTypeSafeTranslations()

  // Session state (using refs to avoid re-renders on internal state changes)
  const sessionRef = useRef<PlaybackSession | null>(null)
  // Incremented by every startSession and closeSession call. A start whose number is no longer
  // current when the server answers has been superseded (or the session was closed meanwhile).
  const startGenRef = useRef(0)
  // Sessions this client asked the server to close. The server echoes a `user_session_closed` event to
  // every socket of the user, including ours, and that echo must not be mistaken for an outside close.
  const locallyClosedIdsRef = useRef(new Set<string>())
  const lastSyncTimeRef = useRef(0)
  const listeningTimeSinceSync = useRef(0)
  const failedSyncsRef = useRef(0)
  const syncFailureToastIdRef = useRef<string | null>(null)
  const syncIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const lastTickRef = useRef(Date.now())

  const dismissSyncFailureToast = useCallback(() => {
    if (syncFailureToastIdRef.current) {
      removeToast(syncFailureToastIdRef.current)
      syncFailureToastIdRef.current = null
    }
  }, [removeToast])

  const getSessionId = useCallback(() => {
    return sessionRef.current?.id ?? null
  }, [])

  const markClosedLocally = useCallback((sessionId: string) => {
    const ids = locallyClosedIdsRef.current
    ids.add(sessionId)
    if (ids.size > 20) ids.delete(ids.values().next().value as string) // only recent ids matter
  }, [])

  const wasClosedLocally = useCallback((sessionId: string) => locallyClosedIdsRef.current.has(sessionId), [])

  /**
   * Start a new playback session
   */
  const startSession = useCallback(
    async (
      libraryItem: LibraryItem,
      supportedMimeTypes: string[],
      episodeId?: string,
      startTimeOverride?: number,
      options: StartSessionOptions = {}
    ): Promise<PlaybackSession | null> => {
      const startGen = ++startGenRef.current
      const isSuperseded = () => startGen !== startGenRef.current

      try {
        const payload: StartSessionPayload = {
          deviceInfo: {
            clientName: 'Audiobookshelf Web (React)',
            deviceId: getDeviceId()
          },
          supportedMimeTypes,
          mediaPlayer: options.mediaPlayer ?? 'html5',
          forceTranscode: options.forceTranscode ?? false,
          forceDirectPlay: options.forceDirectPlay ?? false
        }

        const session = await actions.startPlaybackSession(libraryItem.id, payload, episodeId)

        // A newer start (or a close) happened while we were waiting. The server has already
        // created this session, so close it, and leave all state to the newer request.
        if (isSuperseded()) {
          if (session) {
            markClosedLocally(session.id)
            actions.closePlaybackSession(session.id, null).catch((error) => {
              if (error instanceof ApiError && error.status === 404) return
              console.error('[usePlaybackSession] Failed to close superseded session:', error)
            })
          }
          return null
        }

        if (!session) {
          throw new Error('Failed to start playback session')
        }

        sessionRef.current = session
        lastSyncTimeRef.current = 0
        listeningTimeSinceSync.current = 0
        failedSyncsRef.current = 0
        dismissSyncFailureToast()

        // Determine if this is an HLS transcode or direct play
        const isHlsTranscode = session.playMethod !== PlayMethod.DIRECT_PLAY

        // Create AudioTrack instances from session data
        const audioTracks = session.audioTracks.map((track) => new AudioTrack(track, session.id))

        // Calculate start time (override if provided, otherwise use session's current time)
        const startTime = startTimeOverride ?? session.currentTime

        // Notify caller
        onSessionReady?.(
          {
            ...session,
            currentTime: startTime
          },
          audioTracks,
          isHlsTranscode
        )

        return session
      } catch (error) {
        console.error('[usePlaybackSession] Failed to start session:', error)
        // A superseded request failing must not put the player into the error state for the newer one
        if (isSuperseded()) return null
        onError?.(error instanceof Error ? error : new Error('Unknown error'))
        return null
      }
    },
    [actions, dismissSyncFailureToast, markClosedLocally, onSessionReady, onError]
  )

  /**
   * Sync progress to server (debounced by minimum diff)
   */
  const syncProgress = useCallback(
    async (currentTime: number, options?: { force?: boolean }) => {
      const session = sessionRef.current
      if (!session) return

      // Skip if time hasn't changed enough (always sync when playback finishes)
      const diffSinceLastSync = Math.abs(lastSyncTimeRef.current - currentTime)
      if (!options?.force && diffSinceLastSync < 1) return

      lastSyncTimeRef.current = currentTime
      const timeListened = Math.max(0, Math.floor(listeningTimeSinceSync.current))
      listeningTimeSinceSync.current = 0

      try {
        await actions.syncPlaybackSession(session.id, {
          currentTime,
          timeListened
        })

        failedSyncsRef.current = 0
        dismissSyncFailureToast()
      } catch (error) {
        console.error('[usePlaybackSession] Sync failed:', error)
        failedSyncsRef.current++

        if (failedSyncsRef.current >= 4 && !syncFailureToastIdRef.current) {
          syncFailureToastIdRef.current = showToast(t('ToastProgressIsNotBeingSynced'), {
            type: 'warning',
            duration: 0,
            onDismiss: () => {
              syncFailureToastIdRef.current = null
            }
          })
        }
      }
    },
    [actions, dismissSyncFailureToast, showToast, t]
  )

  /**
   * Start the sync interval
   */
  const startSyncInterval = useCallback(
    (getCurrentTime: () => number) => {
      // Clear any existing interval
      if (syncIntervalRef.current) {
        clearInterval(syncIntervalRef.current)
      }

      lastTickRef.current = Date.now()

      syncIntervalRef.current = setInterval(() => {
        if (!sessionRef.current) return

        // Calculate elapsed time since last tick
        const now = Date.now()
        const elapsed = (now - lastTickRef.current) / 1000
        lastTickRef.current = now

        listeningTimeSinceSync.current += elapsed

        // Determine sync threshold
        const syncThreshold = lastSyncTimeRef.current > 0 ? SUBSEQUENT_SYNC_INTERVAL : FIRST_SYNC_DELAY

        if (listeningTimeSinceSync.current >= syncThreshold) {
          const currentTime = getCurrentTime()
          syncProgress(currentTime)
        }
      }, 1000)
    },
    [syncProgress]
  )

  /**
   * Stop the sync interval
   */
  const stopSyncInterval = useCallback(() => {
    if (syncIntervalRef.current) {
      clearInterval(syncIntervalRef.current)
      syncIntervalRef.current = null
    }
  }, [])

  /**
   * Close the current session
   */
  const closeSession = useCallback(
    async (getCurrentTime?: () => number, localOnly = false) => {
      // Invalidate any start still waiting on the server (it has no sessionRef yet, so this must come first)
      startGenRef.current++
      stopSyncInterval()

      const session = sessionRef.current
      if (!session) return

      try {
        if (localOnly) return

        // Prepare sync data if enough time has passed
        const timeListened = Math.max(0, Math.floor(listeningTimeSinceSync.current))
        let syncData = null

        // When opening player and quickly closing, dont save progress
        if (timeListened > FIRST_SYNC_DELAY && getCurrentTime) {
          syncData = {
            currentTime: getCurrentTime(),
            timeListened
          }
        }

        markClosedLocally(session.id)
        await actions.closePlaybackSession(session.id, syncData)
      } catch (error) {
        // Session may already be closed when switching queue items quickly
        if (error instanceof ApiError && error.status === 404) return
        console.error('[usePlaybackSession] Failed to close session:', error)
      } finally {
        sessionRef.current = null
        lastSyncTimeRef.current = 0
        listeningTimeSinceSync.current = 0
        dismissSyncFailureToast()
      }
    },
    [actions, dismissSyncFailureToast, markClosedLocally, stopSyncInterval]
  )

  return {
    wasClosedLocally,
    startSession,
    syncProgress,
    closeSession,
    startSyncInterval,
    stopSyncInterval,
    getSessionId
  }
}
