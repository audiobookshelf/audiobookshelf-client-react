'use client'

import { useSocketEvent } from '@/contexts/SocketContext'
import { usePodcastDownloadQueueState } from '@/hooks/usePodcastDownloadQueueState'
import type {
  BookLibraryItem,
  EpisodeAddedPayload,
  EpisodesRemovedPayload,
  EpisodesUpdatedPayload,
  MediaItemShare,
  PodcastEpisodeDownload,
  PodcastLibraryItem,
  RssFeed
} from '@/types/api'
import { useCallback, useState } from 'react'

interface UseItemPageSocketOptions {
  libraryItemId: string
  mediaId?: string
  isPodcast: boolean
  onItemUpdated?: (libraryItem: BookLibraryItem | PodcastLibraryItem) => void
  onEpisodeAdded?: (payload: EpisodeAddedPayload) => void
  onEpisodesRemoved?: (payload: EpisodesRemovedPayload) => void
  onEpisodesUpdated?: (payload: EpisodesUpdatedPayload) => void
  initialRssFeed?: RssFeed | null
  initialEpisodeDownloadsQueued?: PodcastEpisodeDownload[]
  initialEpisodesDownloading?: PodcastEpisodeDownload[]
}

interface UseItemPageSocketReturn {
  rssFeed: RssFeed | null
  mediaItemShare: MediaItemShare | null
  episodesDownloading: PodcastEpisodeDownload[]
  episodeDownloadsQueued: PodcastEpisodeDownload[]
}

/**
 * Custom hook for handling real-time socket updates on the item page.
 *
 * Listens for:
 * - item_updated: when the library item is modified (minified for podcast episode downloads)
 * - episode_added / episodes_removed / episodes_updated: podcast episodes added, removed or updated
 * - rss_feed_open/closed: when RSS feed status changes
 * - share_open/closed: when share status changes
 * - episode_download_queued/started/finished/queue_cleared: podcast episode downloads
 */
export function useItemPageSocket({
  libraryItemId,
  mediaId,
  isPodcast,
  onItemUpdated,
  onEpisodeAdded,
  onEpisodesRemoved,
  onEpisodesUpdated,
  initialRssFeed = null,
  initialEpisodeDownloadsQueued = [],
  initialEpisodesDownloading = []
}: UseItemPageSocketOptions): UseItemPageSocketReturn {
  const [rssFeed, setRssFeed] = useState<RssFeed | null>(initialRssFeed ?? null)
  const [mediaItemShare, setMediaItemShare] = useState<MediaItemShare | null>(null)
  const { episodesDownloading, episodeDownloadsQueued, enqueueDownload, startDownload, finishDownload, clearQueuedDownloads } =
    usePodcastDownloadQueueState({
      initialDownloading: initialEpisodesDownloading,
      initialQueued: initialEpisodeDownloadsQueued
    })

  // Item updated event
  const handleItemUpdated = useCallback(
    (libraryItem: BookLibraryItem | PodcastLibraryItem) => {
      if (libraryItem.id === libraryItemId) {
        onItemUpdated?.(libraryItem)
      }
    },
    [libraryItemId, onItemUpdated]
  )

  // Episode added/removed events (podcasts only)
  const handleEpisodeAdded = useCallback(
    (payload: EpisodeAddedPayload) => {
      if (payload.libraryItemId === libraryItemId) {
        onEpisodeAdded?.(payload)
      }
    },
    [libraryItemId, onEpisodeAdded]
  )

  const handleEpisodesRemoved = useCallback(
    (payload: EpisodesRemovedPayload) => {
      if (payload.libraryItemId === libraryItemId) {
        onEpisodesRemoved?.(payload)
      }
    },
    [libraryItemId, onEpisodesRemoved]
  )

  const handleEpisodesUpdated = useCallback(
    (payload: EpisodesUpdatedPayload) => {
      if (payload.libraryItemId === libraryItemId) {
        onEpisodesUpdated?.(payload)
      }
    },
    [libraryItemId, onEpisodesUpdated]
  )

  // RSS Feed events
  const handleRssFeedOpen = useCallback(
    (data: RssFeed) => {
      if (data.entityId === libraryItemId) {
        setRssFeed(data)
      }
    },
    [libraryItemId]
  )

  const handleRssFeedClosed = useCallback(
    (data: RssFeed) => {
      if (data.entityId === libraryItemId) {
        setRssFeed(null)
      }
    },
    [libraryItemId]
  )

  // Share events
  const handleShareOpen = useCallback(
    (data: MediaItemShare) => {
      if (data.mediaItemId === mediaId) {
        setMediaItemShare(data)
      }
    },
    [mediaId]
  )

  const handleShareClosed = useCallback(
    (data: MediaItemShare) => {
      if (data.mediaItemId === mediaId) {
        setMediaItemShare(null)
      }
    },
    [mediaId]
  )

  // Episode download events (podcasts only)
  const handleEpisodeDownloadQueued = useCallback(
    (data: PodcastEpisodeDownload) => {
      if (data.libraryItemId === libraryItemId) {
        enqueueDownload(data)
      }
    },
    [enqueueDownload, libraryItemId]
  )

  const handleEpisodeDownloadStarted = useCallback(
    (data: PodcastEpisodeDownload) => {
      if (data.libraryItemId === libraryItemId) {
        startDownload(data)
      }
    },
    [libraryItemId, startDownload]
  )

  const handleEpisodeDownloadFinished = useCallback(
    (data: PodcastEpisodeDownload) => {
      if (data.libraryItemId === libraryItemId) {
        finishDownload(data)
      }
    },
    [finishDownload, libraryItemId]
  )

  const handleEpisodeDownloadQueueCleared = useCallback(
    (itemId: string) => {
      if (itemId === libraryItemId) {
        clearQueuedDownloads()
      }
    },
    [clearQueuedDownloads, libraryItemId]
  )

  // Register socket event listeners
  useSocketEvent<BookLibraryItem | PodcastLibraryItem>('item_updated', handleItemUpdated, [libraryItemId])
  useSocketEvent<EpisodeAddedPayload>('episode_added', handleEpisodeAdded)
  useSocketEvent<EpisodesRemovedPayload>('episodes_removed', handleEpisodesRemoved)
  useSocketEvent<EpisodesUpdatedPayload>('episodes_updated', handleEpisodesUpdated)
  useSocketEvent<RssFeed>('rss_feed_open', handleRssFeedOpen, [libraryItemId])
  useSocketEvent<RssFeed>('rss_feed_closed', handleRssFeedClosed, [libraryItemId])
  useSocketEvent<MediaItemShare>('share_open', handleShareOpen, [mediaId])
  useSocketEvent<MediaItemShare>('share_closed', handleShareClosed, [mediaId])

  // Episode download events - always register but callbacks filter by isPodcast and libraryItemId
  useSocketEvent<PodcastEpisodeDownload>('episode_download_queued', handleEpisodeDownloadQueued, [libraryItemId, isPodcast])
  useSocketEvent<PodcastEpisodeDownload>('episode_download_started', handleEpisodeDownloadStarted, [libraryItemId, isPodcast])
  useSocketEvent<PodcastEpisodeDownload>('episode_download_finished', handleEpisodeDownloadFinished, [libraryItemId, isPodcast])
  useSocketEvent<string>('episode_download_queue_cleared', handleEpisodeDownloadQueueCleared, [libraryItemId, isPodcast])

  return {
    rssFeed,
    mediaItemShare,
    episodesDownloading,
    episodeDownloadsQueued
  }
}
