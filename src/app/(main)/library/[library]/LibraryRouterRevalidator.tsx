'use client'

import { revalidateLibraryLayoutAction } from '@/app/actions/libraryActions'
import { useLibrary } from '@/contexts/LibraryContext'
import { useSocketEvent } from '@/contexts/SocketContext'
import { isHistoryTrapActive, subscribeHistoryTrapChange } from '@/lib/historyTrap'
import { usePathname } from 'next/navigation'
import { useCallback, useEffect, useRef } from 'react'

/** One revalidate after library socket events have been quiet this long. */
const REVALIDATE_QUIET_MS = 300
/** Backoff steps between background revalidations during sustained socket streams (e.g. bulk downloads or scans). */
const REVALIDATE_COOLDOWN_STEPS_MS = [5000, 15000, 30000, 60000]

function libraryIdsIn(data: unknown): string[] {
  if (!data || typeof data !== 'object') return []
  if (Array.isArray(data)) {
    return data.flatMap((entry) => libraryIdsIn(entry))
  }

  const record = data as { libraryId?: unknown; libraryItem?: unknown }
  const ids: string[] = []
  if (typeof record.libraryId === 'string') ids.push(record.libraryId)
  if (record.libraryItem) ids.push(...libraryIdsIn(record.libraryItem))
  return ids
}

/** Payloads with no library id (share, RSS) apply to the open library. */
function isForOpenLibrary(libraryId: string, data: unknown): boolean {
  const ids = libraryIdsIn(data)
  if (ids.length === 0) return true
  return ids.includes(libraryId)
}

/**
 * Library socket events update the mounted page directly. This drops the router
 * cache for the open library so Back and later visits render current server data.
 */
export default function LibraryRouterRevalidator() {
  const { library } = useLibrary()
  const libraryId = library.id
  const pathname = usePathname()

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingLibraryIdRef = useRef<string | null>(null)
  /** Revalidate requested while a dialog dummy is the current history entry. */
  const deferredLibraryIdRef = useRef<string | null>(null)
  const inFlightRef = useRef(false)
  const lastRevalidateFinishedAtRef = useRef(0)
  const cooldownStepRef = useRef(0)
  const throttledBurstRef = useRef(false)
  const isMountedRef = useRef(true)
  const pathnameRef = useRef(pathname)

  const getCurrentCooldownMs = useCallback(() => {
    return REVALIDATE_COOLDOWN_STEPS_MS[Math.min(cooldownStepRef.current, REVALIDATE_COOLDOWN_STEPS_MS.length - 1)]
  }, [])

  const getNextDelayMs = useCallback(() => {
    if (lastRevalidateFinishedAtRef.current === 0) return REVALIDATE_QUIET_MS
    const elapsed = Date.now() - lastRevalidateFinishedAtRef.current
    const remainingCooldown = Math.max(0, getCurrentCooldownMs() - elapsed)
    return Math.max(REVALIDATE_QUIET_MS, remainingCooldown)
  }, [getCurrentCooldownMs])

  const scheduleTimerRef = useRef<(delayMs: number) => void>(() => {})

  // Next's action response replaceStates the current history entry and drops
  // the dialog dummy marker, so Back no longer closes the dialog and an extra
  // same-URL entry is left behind. Wait until that dummy is gone.
  const requestRevalidate = useCallback(
    (nextLibraryId: string, bypassCooldown = false) => {
      if (isHistoryTrapActive()) {
        deferredLibraryIdRef.current = nextLibraryId
        return
      }
      if (inFlightRef.current) {
        throttledBurstRef.current = true
        pendingLibraryIdRef.current = nextLibraryId
        return
      }
      if (!bypassCooldown && lastRevalidateFinishedAtRef.current > 0) {
        const elapsed = Date.now() - lastRevalidateFinishedAtRef.current
        if (elapsed < getCurrentCooldownMs()) {
          throttledBurstRef.current = true
          pendingLibraryIdRef.current = nextLibraryId
          scheduleTimerRef.current(getNextDelayMs())
          return
        }
      }

      if (bypassCooldown || !throttledBurstRef.current) {
        cooldownStepRef.current = 0
      } else {
        cooldownStepRef.current = Math.min(cooldownStepRef.current + 1, REVALIDATE_COOLDOWN_STEPS_MS.length - 1)
      }
      throttledBurstRef.current = false

      deferredLibraryIdRef.current = null
      inFlightRef.current = true
      void revalidateLibraryLayoutAction(nextLibraryId)
        .catch((error) => {
          console.error('Failed to revalidate library layout', error)
        })
        .finally(() => {
          inFlightRef.current = false
          lastRevalidateFinishedAtRef.current = Date.now()
          if (!isMountedRef.current) return
          if (pendingLibraryIdRef.current && !timerRef.current) {
            scheduleTimerRef.current(getNextDelayMs())
          }
        })
    },
    [getCurrentCooldownMs, getNextDelayMs]
  )

  const flushPending = useCallback(
    (bypassCooldown = false) => {
      if (timerRef.current) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
      const pendingLibraryId = pendingLibraryIdRef.current
      pendingLibraryIdRef.current = null
      if (pendingLibraryId) requestRevalidate(pendingLibraryId, bypassCooldown)
    },
    [requestRevalidate]
  )

  const scheduleTimer = useCallback(
    (delayMs: number) => {
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => {
        timerRef.current = null
        flushPending()
      }, delayMs)
    },
    [flushPending]
  )
  scheduleTimerRef.current = scheduleTimer

  useEffect(() => {
    return subscribeHistoryTrapChange(() => {
      if (isHistoryTrapActive()) return
      const deferredLibraryId = deferredLibraryIdRef.current
      if (!deferredLibraryId) return
      deferredLibraryIdRef.current = null
      requestRevalidate(deferredLibraryId, true)
    })
  }, [requestRevalidate])

  const scheduleRevalidate = useCallback(
    (nextLibraryId: string) => {
      pendingLibraryIdRef.current = nextLibraryId
      if (inFlightRef.current || (lastRevalidateFinishedAtRef.current > 0 && Date.now() - lastRevalidateFinishedAtRef.current < getCurrentCooldownMs())) {
        throttledBurstRef.current = true
      }
      scheduleTimer(getNextDelayMs())
    },
    [getCurrentCooldownMs, getNextDelayMs, scheduleTimer]
  )

  useEffect(() => {
    if (pathnameRef.current === pathname) return
    pathnameRef.current = pathname
    flushPending(true)
  }, [pathname, flushPending])

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
      if (timerRef.current) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
      const pendingLibraryId = pendingLibraryIdRef.current
      pendingLibraryIdRef.current = null
      if (pendingLibraryId && !isHistoryTrapActive()) {
        void revalidateLibraryLayoutAction(pendingLibraryId)
      }
    }
  }, [])

  const onLibraryDataEvent = useCallback(
    (data: unknown) => {
      if (!isForOpenLibrary(libraryId, data)) return
      scheduleRevalidate(libraryId)
    },
    [libraryId, scheduleRevalidate]
  )

  useSocketEvent('item_added', onLibraryDataEvent)
  useSocketEvent('items_added', onLibraryDataEvent)
  useSocketEvent('item_updated', onLibraryDataEvent)
  useSocketEvent('items_updated', onLibraryDataEvent)
  useSocketEvent('item_removed', onLibraryDataEvent)
  useSocketEvent('episode_added', onLibraryDataEvent)
  useSocketEvent('episodes_removed', onLibraryDataEvent)
  useSocketEvent('episodes_updated', onLibraryDataEvent)
  useSocketEvent('author_added', onLibraryDataEvent)
  useSocketEvent('author_updated', onLibraryDataEvent)
  useSocketEvent('author_removed', onLibraryDataEvent)
  useSocketEvent('authors_num_books_updated', onLibraryDataEvent)
  useSocketEvent('series_added', onLibraryDataEvent)
  useSocketEvent('series_updated', onLibraryDataEvent)
  useSocketEvent('series_removed', onLibraryDataEvent)
  useSocketEvent('collection_added', onLibraryDataEvent)
  useSocketEvent('collection_updated', onLibraryDataEvent)
  useSocketEvent('collection_removed', onLibraryDataEvent)
  useSocketEvent('playlist_added', onLibraryDataEvent)
  useSocketEvent('playlist_updated', onLibraryDataEvent)
  useSocketEvent('playlist_removed', onLibraryDataEvent)
  useSocketEvent('share_open', onLibraryDataEvent)
  useSocketEvent('share_closed', onLibraryDataEvent)
  useSocketEvent('rss_feed_open', onLibraryDataEvent)
  useSocketEvent('rss_feed_closed', onLibraryDataEvent)

  return null
}
