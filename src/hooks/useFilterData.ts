'use client'

import { fetchLibraryFilterDataAction } from '@/app/actions/libraryActions'
import { useSocketEvent } from '@/contexts/SocketContext'
import { mergeItemIntoFilterData } from '@/lib/filterUtils'
import { LibraryFilterData, LibraryItem, LibraryItemRemovedPayload, Task } from '@/types/api'
import { useCallback, useEffect, useRef, useState } from 'react'

const FILTER_DATA_REFETCH_TASK_ACTIONS = ['library-scan', 'watcher-scan', 'batch-item-scan']
const FILTER_DATA_REFETCH_DEBOUNCE_MS = 300

/**
 * Hook to fetch and manage library filter data.
 * Provides filter data for populating filter dropdown menus,
 * and utility functions for updating filter data based on socket events.
 *
 * `numIssues` is loaded from `/filterdata` and refreshed after scans, deletes,
 * and when the Issues bookshelf loads (`setNumIssues`).
 */
export function useFilterData(libraryId: string | undefined) {
  const [filterData, setFilterData] = useState<LibraryFilterData | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<Error | null>(null)
  const refetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const fetchFilterData = useCallback(
    async (isActive: () => boolean = () => true, options?: { silent?: boolean }) => {
      if (!libraryId) {
        setFilterData(null)
        return
      }

      if (!options?.silent) {
        setIsLoading(true)
        setError(null)
      }
      try {
        const data = await fetchLibraryFilterDataAction(libraryId)
        if (!isActive()) return
        setFilterData(data)
      } catch (err) {
        if (!isActive()) return
        setError(err instanceof Error ? err : new Error('Failed to fetch filter data'))
        console.error('Failed to fetch filter data:', err)
      } finally {
        if (isActive() && !options?.silent) {
          setIsLoading(false)
        }
      }
    },
    [libraryId]
  )

  const refetchFilterDataSilently = useCallback(() => {
    void fetchFilterData(() => true, { silent: true })
  }, [fetchFilterData])

  const scheduleSilentRefetch = useCallback(() => {
    if (refetchTimerRef.current) {
      clearTimeout(refetchTimerRef.current)
    }
    refetchTimerRef.current = setTimeout(() => {
      refetchTimerRef.current = null
      refetchFilterDataSilently()
    }, FILTER_DATA_REFETCH_DEBOUNCE_MS)
  }, [refetchFilterDataSilently])

  useEffect(() => {
    return () => {
      if (refetchTimerRef.current) {
        clearTimeout(refetchTimerRef.current)
      }
    }
  }, [])

  // Fetch filter data when library changes
  useEffect(() => {
    if (!libraryId) {
      setFilterData(null)
      return
    }

    let cancelled = false

    setFilterData(null)
    void fetchFilterData(() => !cancelled)

    return () => {
      cancelled = true
    }
  }, [libraryId, fetchFilterData])

  /**
   * Update filter data incrementally when library items are added or updated.
   * Adds any new authors/series/genres/etc. that don't already exist.
   */
  const updateFilterDataWithItems = useCallback(
    (items: LibraryItem[]) => {
      if (!libraryId || items.length === 0) return
      setFilterData((prev) => {
        if (!prev) return prev
        let next = prev
        for (const item of items) {
          if (item.libraryId === libraryId) {
            next = mergeItemIntoFilterData(next, item)
          }
        }
        return next
      })
    },
    [libraryId]
  )

  const updateFilterDataWithItem = useCallback(
    (item: LibraryItem) => {
      updateFilterDataWithItems([item])
    },
    [updateFilterDataWithItems]
  )

  /**
   * Remove a series from filter data when it's deleted.
   */
  const removeSeriesFromFilterData = useCallback((seriesId: string) => {
    setFilterData((prev) => {
      if (!prev) return prev
      const nextSeries = prev.series.filter((s) => s.id !== seriesId)
      if (nextSeries.length === prev.series.length) return prev
      return {
        ...prev,
        series: nextSeries
      }
    })
  }, [])

  /** Patch numIssues when the Issues bookshelf total is authoritative. */
  const setNumIssues = useCallback((count: number) => {
    setFilterData((prev) => {
      if (!prev || (prev.numIssues ?? 0) === count) return prev
      return { ...prev, numIssues: count }
    })
  }, [])

  const handleItemRemoved = useCallback(
    (payload: LibraryItemRemovedPayload) => {
      if (!libraryId || payload.libraryId !== libraryId) return
      scheduleSilentRefetch()
    },
    [libraryId, scheduleSilentRefetch]
  )

  const handleSeriesRemoved = useCallback(
    (data: { id: string; libraryId: string }) => {
      if (libraryId && data.libraryId === libraryId) {
        removeSeriesFromFilterData(data.id)
      }
    },
    [libraryId, removeSeriesFromFilterData]
  )

  const handleTaskFinished = useCallback(
    (task: Task) => {
      if (!libraryId || task.data?.libraryId !== libraryId) return
      if (!FILTER_DATA_REFETCH_TASK_ACTIONS.includes(task.action)) return
      scheduleSilentRefetch()
    },
    [libraryId, scheduleSilentRefetch]
  )

  useSocketEvent<LibraryItem>('item_added', updateFilterDataWithItem)
  useSocketEvent<LibraryItem>('item_updated', updateFilterDataWithItem)
  useSocketEvent<LibraryItem[]>('items_added', updateFilterDataWithItems)
  useSocketEvent<LibraryItem[]>('items_updated', updateFilterDataWithItems)
  useSocketEvent<LibraryItemRemovedPayload>('item_removed', handleItemRemoved)
  useSocketEvent<{ id: string; libraryId: string }>('series_removed', handleSeriesRemoved)
  useSocketEvent<Task>('task_finished', handleTaskFinished, [handleTaskFinished])

  return {
    filterData,
    isLoading,
    error,
    setNumIssues,
    refetchFilterDataSilently
  }
}
