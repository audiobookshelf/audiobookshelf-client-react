'use client'

import { useLibrary } from '@/contexts/LibraryContext'
import { useSocketEvent } from '@/contexts/SocketContext'
import { usePodcastDownloadQueueState } from '@/hooks/usePodcastDownloadQueueState'
import type { PodcastEpisodeDownload } from '@/types/api'
import { useCallback } from 'react'

/** TODO(debug): set to false before merge — keeps rows in PodcastDownloadQueueTable */
const DEBUG_KEEP_QUEUE_TABLE_ITEMS = false

interface UseLibraryDownloadQueueSocketOptions {
  initialQueue: PodcastEpisodeDownload[]
  initialCurrentDownload?: PodcastEpisodeDownload
}

interface UseLibraryDownloadQueueSocketReturn {
  episodesDownloading: PodcastEpisodeDownload[]
  episodeDownloadsQueued: PodcastEpisodeDownload[]
}

export function useLibraryDownloadQueueSocket({
  initialQueue,
  initialCurrentDownload
}: UseLibraryDownloadQueueSocketOptions): UseLibraryDownloadQueueSocketReturn {
  const { library } = useLibrary()
  const libraryId = library.id

  const { episodesDownloading, episodeDownloadsQueued, enqueueDownload, startDownload, finishDownload, clearQueuedDownloads } =
    usePodcastDownloadQueueState({
      initialDownloading: initialCurrentDownload ? [initialCurrentDownload] : [],
      initialQueued: initialQueue,
      keepQueuedItems: DEBUG_KEEP_QUEUE_TABLE_ITEMS
    })

  const handleEpisodeDownloadQueued = useCallback(
    (data: PodcastEpisodeDownload) => {
      if (data.libraryId === libraryId) {
        enqueueDownload(data)
      }
    },
    [enqueueDownload, libraryId]
  )

  const handleEpisodeDownloadStarted = useCallback(
    (data: PodcastEpisodeDownload) => {
      if (data.libraryId === libraryId) {
        startDownload(data)
      }
    },
    [libraryId, startDownload]
  )

  const handleEpisodeDownloadFinished = useCallback(
    (data: PodcastEpisodeDownload) => {
      if (data.libraryId === libraryId) {
        finishDownload(data)
      }
    },
    [finishDownload, libraryId]
  )

  const handleEpisodeDownloadQueueCleared = useCallback(
    (libraryItemId: string) => {
      clearQueuedDownloads(libraryItemId)
    },
    [clearQueuedDownloads]
  )

  useSocketEvent<PodcastEpisodeDownload>('episode_download_queued', handleEpisodeDownloadQueued, [libraryId])
  useSocketEvent<PodcastEpisodeDownload>('episode_download_started', handleEpisodeDownloadStarted, [libraryId])
  useSocketEvent<PodcastEpisodeDownload>('episode_download_finished', handleEpisodeDownloadFinished, [libraryId])
  useSocketEvent<string>('episode_download_queue_cleared', handleEpisodeDownloadQueueCleared, [libraryId])

  return {
    episodesDownloading,
    episodeDownloadsQueued
  }
}
