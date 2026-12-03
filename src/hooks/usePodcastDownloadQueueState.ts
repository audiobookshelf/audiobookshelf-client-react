'use client'

import type { PodcastEpisodeDownload } from '@/types/api'
import { useCallback, useEffect, useRef, useState } from 'react'

/** Coalesce bursts of `episode_download_queued` socket events (e.g. queuing 1,000+ episodes). */
export const EPISODE_DOWNLOAD_QUEUE_BATCH_MS = 200

interface UsePodcastDownloadQueueStateOptions {
  initialDownloading?: PodcastEpisodeDownload[]
  initialQueued?: PodcastEpisodeDownload[]
  /** Debug option to keep rows in the queued list on start/finish/clear. */
  keepQueuedItems?: boolean
}

/**
 * Manages active and queued podcast episode downloads, batching bursts of
 * `episode_download_queued` events into a single state update while flushing
 * pending queued items before start/finish/clear updates.
 */
export function usePodcastDownloadQueueState({
  initialDownloading = [],
  initialQueued = [],
  keepQueuedItems = false
}: UsePodcastDownloadQueueStateOptions = {}) {
  const [episodesDownloading, setEpisodesDownloading] = useState<PodcastEpisodeDownload[]>(initialDownloading)
  const [episodeDownloadsQueued, setEpisodeDownloadsQueued] = useState<PodcastEpisodeDownload[]>(initialQueued)

  const pendingQueuedRef = useRef<PodcastEpisodeDownload[]>([])
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const keepQueuedItemsRef = useRef(keepQueuedItems)
  keepQueuedItemsRef.current = keepQueuedItems

  const flushPendingQueued = useCallback(() => {
    if (flushTimerRef.current !== null) {
      clearTimeout(flushTimerRef.current)
      flushTimerRef.current = null
    }

    const batch = pendingQueuedRef.current
    if (batch.length === 0) return
    pendingQueuedRef.current = []

    setEpisodeDownloadsQueued((prev) => {
      const existingIds = new Set(prev.map((d) => d.id))
      const toAdd: PodcastEpisodeDownload[] = []
      for (const item of batch) {
        if (!existingIds.has(item.id)) {
          existingIds.add(item.id)
          toAdd.push(item)
        }
      }
      return toAdd.length > 0 ? [...prev, ...toAdd] : prev
    })
  }, [])

  useEffect(() => {
    return () => {
      if (flushTimerRef.current !== null) {
        clearTimeout(flushTimerRef.current)
        flushTimerRef.current = null
      }
      pendingQueuedRef.current = []
    }
  }, [])

  const enqueueDownload = useCallback(
    (download: PodcastEpisodeDownload) => {
      pendingQueuedRef.current.push(download)
      if (flushTimerRef.current === null) {
        flushTimerRef.current = setTimeout(flushPendingQueued, EPISODE_DOWNLOAD_QUEUE_BATCH_MS)
      }
    },
    [flushPendingQueued]
  )

  const startDownload = useCallback(
    (download: PodcastEpisodeDownload) => {
      flushPendingQueued()
      if (!keepQueuedItemsRef.current) {
        setEpisodeDownloadsQueued((prev) => prev.filter((d) => d.id !== download.id))
      }
      setEpisodesDownloading((prev) => (prev.some((d) => d.id === download.id) ? prev : [...prev, download]))
    },
    [flushPendingQueued]
  )

  const finishDownload = useCallback(
    (download: PodcastEpisodeDownload) => {
      flushPendingQueued()
      if (!keepQueuedItemsRef.current) {
        setEpisodeDownloadsQueued((prev) => prev.filter((d) => d.id !== download.id))
      }
      setEpisodesDownloading((prev) => prev.filter((d) => d.id !== download.id))
    },
    [flushPendingQueued]
  )

  const clearQueuedDownloads = useCallback(
    (libraryItemId?: string) => {
      flushPendingQueued()
      if (keepQueuedItemsRef.current) return
      setEpisodeDownloadsQueued((prev) => (libraryItemId ? prev.filter((d) => d.libraryItemId !== libraryItemId) : []))
    },
    [flushPendingQueued]
  )

  return {
    episodesDownloading,
    episodeDownloadsQueued,
    enqueueDownload,
    startDownload,
    finishDownload,
    clearQueuedDownloads
  }
}
