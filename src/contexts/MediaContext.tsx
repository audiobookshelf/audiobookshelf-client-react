'use client'

import { getExpandedLibraryItemAction } from '@/app/actions/mediaActions'
import MediaPlayerContainer from '@/components/player/MediaPlayerContainer'
import { useChromecast } from '@/contexts/ChromecastContext'
import { useSocketEvent } from '@/contexts/SocketContext'
import { useGlobalToast } from '@/contexts/ToastContext'
import { usePlayerHandler, type PlayerHandlerControls, type PlayerHandlerState } from '@/hooks/usePlayerHandler'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { startViewTransition } from '@/lib/startViewTransition'
import { EpisodesRemovedPayload, isPodcastLibraryItem, LibraryItem, LibraryItemRemovedPayload, PlayerState } from '@/types/api'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

export interface PlayerQueueItem {
  libraryItemId: string
  libraryId: string
  episodeId: string | null
  title: string
  subtitle: string
  caption: string
  duration: number | null
  coverPath: string | null
}

interface MediaContextValue {
  // Stream state
  streamLibraryItem: LibraryItem | null
  streamEpisodeId: string | null
  playerQueueItems: PlayerQueueItem[]
  playerQueueAutoPlay: boolean
  setPlayerQueueAutoPlay: (autoPlay: boolean) => void
  currentPlayerQueueIndex: number
  hasNextItemInQueue: boolean
  hasPreviousItemInQueue: boolean
  libraryItemIdStreaming: string | null
  isPlayerFullscreen: boolean
  setPlayerFullscreen: (fullscreen: boolean) => void

  // Stream utilities
  isStreaming: (libraryItemId: string, episodeId?: string | null) => boolean
  isStreamingFromDifferentLibrary: (libraryId?: string) => boolean
  isPlaying: (libraryItemId: string, episodeId?: string | null) => boolean
  getIsMediaQueued: (libraryItemId: string, episodeId?: string | null) => boolean

  // Stream actions
  clearStreamMedia: () => void
  addItemToQueue: (item: PlayerQueueItem) => void
  removeItemFromQueue: (params: { libraryItemId: string; episodeId?: string | null }) => void

  // Main play function
  playItem: (params: { libraryItem: LibraryItem; episodeId?: string | null; startTime?: number; queueItems?: PlayerQueueItem[] }) => Promise<void>
  /**
   * Call when the user asks to play something, BEFORE fetching what is needed to play it.
   * The returned function tells you, after the fetch, whether you are still the latest request.
   * If it returns false, the user has asked for something else since: do not call playItem.
   */
  beginPlayRequest: () => () => boolean
  playQueueItemAtIndex: (index: number) => Promise<void>
  playNextInQueue: () => Promise<void>
  playPreviousInQueue: () => Promise<void>

  // Player controls
  playerControls: PlayerHandlerControls
  // Player load state enum (changes on play/pause/load only)
  playerLoadState: PlayerState
}

const MediaContext = createContext<MediaContextValue | undefined>(undefined)
const PlayerStateContext = createContext<PlayerHandlerState | undefined>(undefined)

const LOCAL_STORAGE_AUTO_PLAY_KEY = 'playerQueueAutoPlay'

interface OtherSessionProgressPayload {
  data?: { libraryItemId: string; episodeId?: string | null; currentTime: number } | null
  deviceDescription?: string
  sessionId?: string
}

function readPlayerQueueAutoPlay(): boolean {
  if (typeof window === 'undefined') return true
  return localStorage.getItem(LOCAL_STORAGE_AUTO_PLAY_KEY) !== '0'
}

function pruneQueueItems(prev: PlayerQueueItem[], shouldRemove: (item: PlayerQueueItem) => boolean): PlayerQueueItem[] {
  return prev.some(shouldRemove) ? prev.filter((item) => !shouldRemove(item)) : prev
}

function matchesQueueItem(item: PlayerQueueItem, libraryItemId: string, episodeId?: string | null): boolean {
  if (!episodeId) return item.libraryItemId === libraryItemId
  return item.libraryItemId === libraryItemId && item.episodeId === episodeId
}

export function MediaProvider({ children }: { children: React.ReactNode }) {
  const { showToast, removeToast } = useGlobalToast()
  const t = useTypeSafeTranslations()

  // Stream state
  const [streamLibraryItem, setStreamLibraryItem] = useState<LibraryItem | null>(null)
  const [streamEpisodeId, setStreamEpisodeId] = useState<string | null>(null)
  const [playerQueueItems, setPlayerQueueItems] = useState<PlayerQueueItem[]>([])
  const [playerQueueAutoPlay, setPlayerQueueAutoPlayState] = useState<boolean>(() => readPlayerQueueAutoPlay())
  const [isPlayerFullscreen, setIsPlayerFullscreen] = useState(false)
  const isPlayerFullscreenRef = useRef(isPlayerFullscreen)
  isPlayerFullscreenRef.current = isPlayerFullscreen

  const setPlayerFullscreen = useCallback((fullscreen: boolean) => {
    if (isPlayerFullscreenRef.current === fullscreen) return

    const apply = () => {
      flushSync(() => setIsPlayerFullscreen(fullscreen))
    }

    const canMorphCover = typeof document !== 'undefined' && document.querySelector('[data-cy="player-cover"]')
    if (canMorphCover) {
      startViewTransition(apply)
    } else {
      apply()
    }
  }, [])

  const playerQueueItemsRef = useRef(playerQueueItems)
  playerQueueItemsRef.current = playerQueueItems
  const streamLibraryItemRef = useRef(streamLibraryItem)
  streamLibraryItemRef.current = streamLibraryItem
  const streamEpisodeIdRef = useRef(streamEpisodeId)
  streamEpisodeIdRef.current = streamEpisodeId
  const playerQueueAutoPlayRef = useRef(playerQueueAutoPlay)
  playerQueueAutoPlayRef.current = playerQueueAutoPlay
  // Counts play requests in the order the user made them (see beginPlayRequest)
  const playRequestRef = useRef(0)

  const { isCasting } = useChromecast()
  const { state: playerHandlerState, controls: playerControls, setOnPlaybackFinished } = usePlayerHandler({ isCasting })
  const playbackSessionIdRef = useRef<string | null>(playerHandlerState.sessionId)
  playbackSessionIdRef.current = playerHandlerState.sessionId
  const playerStateRef = useRef(playerHandlerState.playerState)
  playerStateRef.current = playerHandlerState.playerState
  const otherSessionToastIdRef = useRef<string | null>(null)
  const otherSessionIdRef = useRef<string | null>(null)

  const libraryItemIdStreaming = useMemo(() => streamLibraryItem?.id ?? null, [streamLibraryItem])

  const setPlayerQueueAutoPlay = useCallback((autoPlay: boolean) => {
    setPlayerQueueAutoPlayState(autoPlay)
    if (typeof window !== 'undefined') {
      localStorage.setItem(LOCAL_STORAGE_AUTO_PLAY_KEY, autoPlay ? '1' : '0')
    }
  }, [])

  const currentPlayerQueueIndex = useMemo(() => {
    if (!streamLibraryItem) return -1
    return playerQueueItems.findIndex((item) => matchesQueueItem(item, streamLibraryItem.id, streamEpisodeId))
  }, [playerQueueItems, streamEpisodeId, streamLibraryItem])

  const hasNextItemInQueue = useMemo(
    () => currentPlayerQueueIndex >= 0 && currentPlayerQueueIndex < playerQueueItems.length - 1,
    [currentPlayerQueueIndex, playerQueueItems.length]
  )

  const hasPreviousItemInQueue = useMemo(() => currentPlayerQueueIndex > 0, [currentPlayerQueueIndex])

  // ============================================================================
  // Stream Actions
  // ============================================================================

  const clearStreamMedia = useCallback(async () => {
    // Close the player first
    await playerControls.closePlayer()
    // Then clear stream state
    setStreamLibraryItem(null)
    setStreamEpisodeId(null)
    setPlayerQueueItems([])
    flushSync(() => setIsPlayerFullscreen(false))
  }, [playerControls])

  // ============================================================================
  // Stream Utilities
  // ============================================================================

  const isStreaming = useCallback(
    (libraryItemId: string, episodeId?: string | null) => {
      if (!streamLibraryItem) return false
      if (!episodeId) {
        return streamLibraryItem.id === libraryItemId
      }
      return streamLibraryItem.id === libraryItemId && streamEpisodeId === episodeId
    },
    [streamLibraryItem, streamEpisodeId]
  )

  const isStreamingFromDifferentLibrary = useCallback(
    (libraryId?: string) => {
      if (!streamLibraryItem || !libraryId) return false
      return streamLibraryItem.libraryId !== libraryId
    },
    [streamLibraryItem]
  )

  const isPlaying = useCallback(
    (libraryItemId: string, episodeId?: string | null) => {
      if (!isStreaming(libraryItemId, episodeId)) return false
      return playerHandlerState.playerState === PlayerState.PLAYING
    },
    [isStreaming, playerHandlerState.playerState]
  )

  const getIsMediaQueued = useCallback(
    (libraryItemId: string, episodeId?: string | null) => {
      return playerQueueItems.some((item) => matchesQueueItem(item, libraryItemId, episodeId))
    },
    [playerQueueItems]
  )

  // ============================================================================
  // Queue Actions
  // ============================================================================

  const addItemToQueue = useCallback((item: PlayerQueueItem) => {
    setPlayerQueueItems((prev) => {
      if (prev.some((i) => matchesQueueItem(i, item.libraryItemId, item.episodeId))) return prev
      return [...prev, item]
    })
  }, [])

  const handleLibraryItemRemoved = useCallback((payload: LibraryItemRemovedPayload) => {
    setPlayerQueueItems((prev) => pruneQueueItems(prev, (item) => item.libraryItemId === payload.id))
  }, [])

  // v3 sockets report removed episodes with `episodes_removed` instead of an expanded `item_updated`
  const handleEpisodesRemoved = useCallback((payload: EpisodesRemovedPayload) => {
    const removedEpisodeIds = new Set(payload.episodes.map((episode) => episode.id))
    setPlayerQueueItems((prev) =>
      pruneQueueItems(prev, (item) => item.libraryItemId === payload.libraryItemId && !!item.episodeId && removedEpisodeIds.has(item.episodeId))
    )
  }, [])

  const handleLibraryItemsUpdated = useCallback((updatedItems: LibraryItem[]) => {
    setPlayerQueueItems((prev) => {
      if (prev.length === 0) return prev

      const episodeIdsByPodcast = new Map<string, Set<string>>()
      for (const updatedItem of updatedItems) {
        if (!isPodcastLibraryItem(updatedItem) || !updatedItem.media.episodes) continue
        if (!prev.some((item) => item.libraryItemId === updatedItem.id && item.episodeId)) continue
        episodeIdsByPodcast.set(updatedItem.id, new Set(updatedItem.media.episodes.map((episode) => episode.id)))
      }

      if (episodeIdsByPodcast.size === 0) return prev

      return pruneQueueItems(prev, (item) => {
        if (!item.episodeId) return false
        const validIds = episodeIdsByPodcast.get(item.libraryItemId)
        return validIds ? !validIds.has(item.episodeId) : false
      })
    })
  }, [])

  const handleLibraryItemUpdated = useCallback(
    (updatedItem: LibraryItem) => {
      handleLibraryItemsUpdated([updatedItem])
    },
    [handleLibraryItemsUpdated]
  )

  useSocketEvent<LibraryItemRemovedPayload>('item_removed', handleLibraryItemRemoved, [handleLibraryItemRemoved])
  useSocketEvent<EpisodesRemovedPayload>('episodes_removed', handleEpisodesRemoved, [handleEpisodesRemoved])
  useSocketEvent<LibraryItem>('item_updated', handleLibraryItemUpdated, [handleLibraryItemUpdated])
  useSocketEvent<LibraryItem[]>('items_updated', handleLibraryItemsUpdated, [handleLibraryItemsUpdated])

  // Another device updated progress for the item loaded in this player.
  const handleOtherSessionProgress = useCallback(
    (payload: OtherSessionProgressPayload) => {
      const progress = payload.data
      if (!progress || !payload.sessionId || payload.sessionId === playbackSessionIdRef.current) return

      const streamingItem = streamLibraryItemRef.current
      if (!streamingItem || streamingItem.id !== progress.libraryItemId) return
      if (progress.episodeId && streamEpisodeIdRef.current !== progress.episodeId) return

      otherSessionIdRef.current = payload.sessionId
      if (playerStateRef.current === PlayerState.PLAYING) {
        if (otherSessionToastIdRef.current) return
        otherSessionToastIdRef.current = showToast(t('MessageAnotherSessionOpen', { 0: payload.deviceDescription || '' }), {
          type: 'warning',
          duration: 20000,
          onDismiss: () => {
            otherSessionToastIdRef.current = null
          }
        })
        return
      }

      playerControls.seek(progress.currentTime, false)
    },
    [playerControls, showToast, t]
  )

  useSocketEvent<OtherSessionProgressPayload>('user_item_progress_updated', handleOtherSessionProgress, [handleOtherSessionProgress])

  const handleSessionClosed = useCallback(
    (sessionId: string) => {
      if (!sessionId) return
      if (sessionId === otherSessionIdRef.current || sessionId === playbackSessionIdRef.current) {
        otherSessionIdRef.current = null
        if (otherSessionToastIdRef.current) {
          removeToast(otherSessionToastIdRef.current)
          otherSessionToastIdRef.current = null
        }
      }
      if (sessionId !== playbackSessionIdRef.current) return
      // The server tells every socket of the user about a close, including the one that asked for it
      // (e.g. load() closing the previous book). That echo must not tear down the playback now starting.
      if (playerControls.wasSessionClosedLocally(sessionId)) return

      void playerControls.closePlayer(true).finally(() => {
        setStreamLibraryItem(null)
        setStreamEpisodeId(null)
        setPlayerQueueItems([])
        flushSync(() => setIsPlayerFullscreen(false))
      })
    },
    [playerControls, removeToast]
  )

  useSocketEvent<string>('user_session_closed', handleSessionClosed, [handleSessionClosed])

  // ============================================================================
  // Main Play Function
  // ============================================================================

  const beginPlayRequest = useCallback(() => {
    const request = ++playRequestRef.current
    return () => request === playRequestRef.current
  }, [])

  const playItem = useCallback(
    async ({
      libraryItem,
      episodeId = null,
      startTime,
      queueItems = []
    }: {
      libraryItem: LibraryItem
      episodeId?: string | null
      startTime?: number
      queueItems?: PlayerQueueItem[]
    }) => {
      // A direct play also supersedes any request still fetching its item
      playRequestRef.current++

      // Set stream state
      setStreamLibraryItem(libraryItem)
      setStreamEpisodeId(episodeId)
      setPlayerQueueItems(queueItems)

      // Load and start playback via player handler
      await playerControls.load(libraryItem, episodeId, startTime)
    },
    [playerControls]
  )

  const playQueueItem = useCallback(
    async (item: PlayerQueueItem, queueItems: PlayerQueueItem[]) => {
      const isCurrentRequest = beginPlayRequest()
      try {
        const libraryItem = await getExpandedLibraryItemAction(item.libraryItemId)
        if (!isCurrentRequest()) return
        await playItem({
          libraryItem,
          episodeId: item.episodeId,
          queueItems
        })
      } catch (error) {
        console.error('[MediaContext] Failed to play queue item', item, error)
      }
    },
    [beginPlayRequest, playItem]
  )

  const removeItemFromQueue = useCallback(
    ({ libraryItemId, episodeId }: { libraryItemId: string; episodeId?: string | null }) => {
      const isRemovingCurrentStream =
        streamLibraryItemRef.current?.id === libraryItemId && (episodeId ? streamEpisodeIdRef.current === episodeId : !streamEpisodeIdRef.current)

      const prev = playerQueueItemsRef.current
      const currentIndex = prev.findIndex((item) => matchesQueueItem(item, libraryItemId, episodeId))
      const nextQueue = prev.filter((item) => !matchesQueueItem(item, libraryItemId, episodeId))

      setPlayerQueueItems(nextQueue)

      if (isRemovingCurrentStream && playerQueueAutoPlayRef.current && currentIndex >= 0) {
        const nextItem = nextQueue[currentIndex] ?? null
        if (nextItem) {
          void playQueueItem(nextItem, nextQueue)
        } else {
          void clearStreamMedia()
        }
      }
    },
    [clearStreamMedia, playQueueItem]
  )

  const playQueueItemAtIndex = useCallback(
    async (index: number) => {
      const queue = playerQueueItemsRef.current
      const item = queue[index]
      if (!item) {
        console.error('[MediaContext] playQueueItemAtIndex: No item found at index', index)
        return
      }

      await playQueueItem(item, queue)
    },
    [playQueueItem]
  )

  const getCurrentQueueIndex = useCallback(() => {
    const queue = playerQueueItemsRef.current
    const libraryItemId = streamLibraryItemRef.current?.id
    if (!libraryItemId) return -1

    const episodeId = streamEpisodeIdRef.current
    return queue.findIndex((item) => matchesQueueItem(item, libraryItemId, episodeId))
  }, [])

  const playNextInQueue = useCallback(async () => {
    const queue = playerQueueItemsRef.current
    const currentIndex = getCurrentQueueIndex()
    if (currentIndex < 0 || currentIndex >= queue.length - 1) return

    await playQueueItemAtIndex(currentIndex + 1)
  }, [getCurrentQueueIndex, playQueueItemAtIndex])

  const playPreviousInQueue = useCallback(async () => {
    const currentIndex = getCurrentQueueIndex()
    if (currentIndex <= 0) return

    await playQueueItemAtIndex(currentIndex - 1)
  }, [getCurrentQueueIndex, playQueueItemAtIndex])

  const handlePlaybackFinished = useCallback(() => {
    void (async () => {
      const queue = playerQueueItemsRef.current
      if (!queue.length || !playerQueueAutoPlayRef.current) return
      if (!streamLibraryItemRef.current?.id) return

      let currentQueueIndex = getCurrentQueueIndex()

      if (currentQueueIndex < 0) {
        console.error('[MediaContext] Media finished not found in queue - using first in queue', queue)
        currentQueueIndex = -1
      }

      if (currentQueueIndex === queue.length - 1) return

      const nextItemInQueue = queue[currentQueueIndex + 1]
      if (!nextItemInQueue) return

      await playQueueItem(nextItemInQueue, queue)
    })()
  }, [getCurrentQueueIndex, playQueueItem])

  useEffect(() => {
    setOnPlaybackFinished(handlePlaybackFinished)
    return () => setOnPlaybackFinished(undefined)
  }, [handlePlaybackFinished, setOnPlaybackFinished])

  // ============================================================================
  // Context Value
  // ============================================================================

  const value: MediaContextValue = useMemo(
    () => ({
      // Stream state
      streamLibraryItem,
      streamEpisodeId,
      playerQueueItems,
      playerQueueAutoPlay,
      setPlayerQueueAutoPlay,
      currentPlayerQueueIndex,
      hasNextItemInQueue,
      hasPreviousItemInQueue,
      libraryItemIdStreaming,
      isPlayerFullscreen,
      setPlayerFullscreen,

      // Stream utilities
      isStreaming,
      isStreamingFromDifferentLibrary,
      isPlaying,
      getIsMediaQueued,

      // Stream actions
      clearStreamMedia,
      addItemToQueue,
      removeItemFromQueue,

      // Main play function
      playItem,
      beginPlayRequest,
      playQueueItemAtIndex,
      playNextInQueue,
      playPreviousInQueue,

      playerControls,
      playerLoadState: playerHandlerState.playerState
    }),
    [
      streamLibraryItem,
      streamEpisodeId,
      playerQueueItems,
      playerQueueAutoPlay,
      setPlayerQueueAutoPlay,
      currentPlayerQueueIndex,
      hasNextItemInQueue,
      hasPreviousItemInQueue,
      libraryItemIdStreaming,
      isPlayerFullscreen,
      setPlayerFullscreen,
      isStreaming,
      isStreamingFromDifferentLibrary,
      isPlaying,
      getIsMediaQueued,
      clearStreamMedia,
      addItemToQueue,
      removeItemFromQueue,
      playItem,
      beginPlayRequest,
      playQueueItemAtIndex,
      playNextInQueue,
      playPreviousInQueue,
      playerHandlerState.playerState,
      playerControls
    ]
  )

  return (
    <MediaContext.Provider value={value}>
      <div inert={isPlayerFullscreen}>{children}</div>
      <PlayerStateContext.Provider value={playerHandlerState}>
        <MediaPlayerContainer />
      </PlayerStateContext.Provider>
    </MediaContext.Provider>
  )
}

export function useMediaContext(): MediaContextValue {
  const ctx = useContext(MediaContext)
  if (!ctx) {
    throw new Error('useMediaContext must be used within a MediaProvider')
  }
  return ctx
}

/** Ticking player state (only subscribe within the player UI subtree) */
export function usePlayerState(): PlayerHandlerState {
  const ctx = useContext(PlayerStateContext)
  if (!ctx) {
    throw new Error('usePlayerState must be used within MediaProvider player state context')
  }
  return ctx
}
