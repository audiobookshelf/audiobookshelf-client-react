import { getMediaProgressAction } from '@/app/actions/playbackActions'
import { useSocket, useSocketEvent } from '@/contexts/SocketContext'
import type { MediaProgress, PlaybackSession, User } from '@/types/api'
import { useCallback, useEffect, useMemo, useRef } from 'react'

// The server pings every 25 seconds and allows 20 more for the answer. After that the connection is dead,
// but a computer that just woke up may not have noticed yet.
const MAX_PING_AGE_MS = 45000

// How long pressing play waits for the check while the server doesn't answer
const PLAY_WAIT_MS = 3000
const PLAY_RETRY_MS = 500

/**
 * - `unchanged`: no other device has moved the progress
 * - `newer`: another device has, and `onNewerProgress` was called
 * - `failed`: unknown, because the server did not answer
 */
export type SavedProgressCheckResult = 'unchanged' | 'newer' | 'failed'

interface TrackedItem {
  libraryItemId: string
  episodeId: string | null
  userId: string
  /** When the first session of the item started (server time) */
  startedAt: number
  /** Every position that the server can have without another device being involved */
  knownPositions: Set<number>
}

export interface SavedProgressCheck {
  /** Follow the progress of the loaded item, unless it is followed already. The session must be as the server sent it. */
  track: (libraryItemId: string, episodeId: string | null, session: PlaybackSession) => void
  stopTracking: () => void
  /** Must be called with every position that is sent to the server, before sending it */
  notePosition: (time: number) => void
  /** Whether another device may have moved the progress without this client hearing about it */
  isNeeded: () => boolean
  check: () => Promise<SavedProgressCheckResult>
  /** Checks until the server answers, but only for a few seconds */
  checkBeforePlay: () => Promise<void>
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * Live events tell the player when another device moves the progress of its item. Events sent while the socket
 * is disconnected are lost, so after that the saved progress has to be fetched before it is overwritten.
 *
 * Progress does not say which device saved it. It was another one if this client neither sent the
 * position nor heard of it.
 */
export function useSavedProgressCheck(onNewerProgress: (time: number, isFinished: boolean) => void): SavedProgressCheck {
  const { socket } = useSocket()

  const onNewerProgressRef = useRef(onNewerProgress)
  onNewerProgressRef.current = onNewerProgress

  const itemRef = useRef<TrackedItem | null>(null)
  const hasMissedEventsRef = useRef(false)
  const isSocketReadyRef = useRef(false)
  const disconnectCountRef = useRef(0)
  const lastPingRef = useRef<number | null>(null)
  const newerCountRef = useRef(0)

  const track = useCallback((libraryItemId: string, episodeId: string | null, session: PlaybackSession) => {
    if (itemRef.current) return
    itemRef.current = {
      libraryItemId,
      episodeId,
      userId: session.userId,
      startedAt: session.startedAt,
      knownPositions: new Set([session.currentTime])
    }
  }, [])

  const stopTracking = useCallback(() => {
    itemRef.current = null
  }, [])

  const notePosition = useCallback((time: number) => {
    itemRef.current?.knownPositions.add(time)
  }, [])

  const isNeeded = useCallback(() => {
    if (hasMissedEventsRef.current) return true
    return lastPingRef.current !== null && Date.now() - lastPingRef.current > MAX_PING_AGE_MS
  }, [])

  const check = useCallback(async (): Promise<SavedProgressCheckResult> => {
    // Until the socket is back, more events can be missed after this check
    const isSocketReady = isSocketReadyRef.current
    const disconnectCount = disconnectCountRef.current
    const newerCount = newerCountRef.current
    const item = itemRef.current

    let progress: MediaProgress | null = null
    if (item) {
      try {
        progress = await getMediaProgressAction(item.libraryItemId, item.episodeId)
      } catch (error) {
        console.error('[useSavedProgressCheck] Failed to get the saved progress:', error)
        return 'failed'
      }
      // The answer is about an item that is no longer loaded
      if (itemRef.current !== item) return 'failed'
    }

    if (isSocketReady && disconnectCount === disconnectCountRef.current) hasMissedEventsRef.current = false
    // Another check found it first, so the position is known by now
    if (newerCount !== newerCountRef.current) return 'newer'
    if (!item || !progress || item.knownPositions.has(progress.currentTime)) return 'unchanged'

    item.knownPositions.add(progress.currentTime)
    // The session of a finished item starts at 0, whatever position is saved
    if (progress.isFinished && progress.lastUpdate <= item.startedAt) return 'unchanged'

    newerCountRef.current++
    onNewerProgressRef.current(progress.currentTime, progress.isFinished)
    return 'newer'
  }, [])

  const checkBeforePlay = useCallback(async () => {
    const deadline = Date.now() + PLAY_WAIT_MS
    while (Date.now() < deadline) {
      const result = await Promise.race([check(), wait(deadline - Date.now())])
      if (result !== 'failed') return
      await wait(PLAY_RETRY_MS)
    }
  }, [check])

  const handleDisconnect = useCallback(() => {
    hasMissedEventsRef.current = true
    isSocketReadyRef.current = false
    disconnectCountRef.current++
  }, [])

  // The server sends this after every login, including after a reconnect
  const handleInit = useCallback(() => {
    isSocketReadyRef.current = true
    lastPingRef.current = Date.now()
    if (hasMissedEventsRef.current) void check()
  }, [check])

  const noteProgress = useCallback(
    (progress: MediaProgress | null | undefined) => {
      const item = itemRef.current
      // The position can be from a missed event, which the check still has to find
      if (!item || !progress || isNeeded()) return
      if (progress.libraryItemId !== item.libraryItemId || (progress.episodeId ?? null) !== item.episodeId) return
      item.knownPositions.add(progress.currentTime)
    },
    [isNeeded]
  )

  const handleProgressUpdated = useCallback((payload: { data?: MediaProgress | null }) => noteProgress(payload.data), [noteProgress])

  const handleUserUpdated = useCallback(
    (user: User) => {
      if (user.id === itemRef.current?.userId) user.mediaProgress?.forEach(noteProgress)
    },
    [noteProgress]
  )

  useSocketEvent('disconnect', handleDisconnect)
  useSocketEvent('init', handleInit)
  useSocketEvent<{ data?: MediaProgress | null }>('user_item_progress_updated', handleProgressUpdated)
  useSocketEvent<User>('user_updated', handleUserUpdated)

  useEffect(() => {
    if (!socket) return
    const handlePing = () => {
      lastPingRef.current = Date.now()
    }
    socket.io.on('ping', handlePing)
    return () => {
      socket.io.off('ping', handlePing)
    }
  }, [socket])

  return useMemo(
    () => ({ track, stopTracking, notePosition, isNeeded, check, checkBeforePlay }),
    [track, stopTracking, notePosition, isNeeded, check, checkBeforePlay]
  )
}
