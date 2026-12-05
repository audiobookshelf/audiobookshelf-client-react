// Imported only from client modules — omitting "use client" avoids Next TS 71007 on hook option types (not suppressible via eslint-disable).

import { useSocketEvent } from '@/contexts/SocketContext'
import { getVisibleBookshelfPageRange, type VisibleBookshelfPageRangeInput } from '@/hooks/useBookshelfVirtualizer'
import {
  Author,
  AuthorsNumBooksUpdatedPayload,
  AuthorRemovedPayload,
  BookshelfEntity,
  Collection,
  EntityType,
  LibraryItem,
  LibraryItemRemovedPayload,
  Playlist
} from '@/types/api'
import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef } from 'react'

/** Delay before reconciling bookshelf pages so rapid socket bursts coalesce into one fetch. */
const RECONCILE_QUIET_MS = 300
/** Minimum cooldown after a bookshelf reconcile completes before another reconcile runs. */
const RECONCILE_COOLDOWN_MS = 3000

/** Like refs from `useRef` with a writable `current` (avoids deprecated `MutableRefObject` in newer `@types/react`). */
type RefBox<T> = { current: T }

type BookshelfReconcileLayout = VisibleBookshelfPageRangeInput & {
  items: (BookshelfEntity | null)[]
  shelfHeight: number
  containerHeight: number
}

function getPagesForReconcile(layout: BookshelfReconcileLayout, entityIds?: Iterable<string>): number[] {
  const { itemsPerPage, items } = layout
  const { startPage, endPage } = getVisibleBookshelfPageRange(layout)
  const pages = new Set<number>()
  for (let p = startPage; p <= endPage; p++) pages.add(p)
  for (const entityId of entityIds ?? []) {
    const indexInSparseList = items.findIndex((entity) => entity?.id === entityId)
    if (indexInSparseList >= 0) {
      pages.add(Math.floor(indexInSparseList / itemsPerPage))
    }
  }
  return [...pages].sort((a, b) => a - b)
}

type BookshelfUpdaterRuntime = {
  libraryId: string
  userId: string
  entityType: EntityType
  bookshelfLayoutReady: boolean
  /** Random sort refetches change the shelf order; skip socket-driven reconcile until server-side stable ordering exists. */
  isRandomSort: boolean
  reconcilePagesAfterUpdate: (pageIndices: number[], changedIds?: Set<string>) => Promise<{ total: number } | null>
  containerRef: RefObject<HTMLDivElement | null>
  layoutForReconcileRef: RefBox<BookshelfReconcileLayout>
  runScrollClampAfterReconcile: (reconcileResult: { total: number } | null, layoutWhenStarted: BookshelfReconcileLayout) => void
}

function isEntityOnBookshelf(layout: BookshelfReconcileLayout, entityId: string): boolean {
  return layout.items.some((entity) => entity?.id === entityId)
}

export type UseBookshelfUpdaterParams = {
  entityType: EntityType
  libraryId: string
  userId: string
  containerRef: RefObject<HTMLDivElement | null>
  visibleShelfStart: number
  visibleShelfEnd: number
  columns: number
  itemsPerPage: number
  bookshelfLayoutReady: boolean
  fetchedTotal: number
  items: (BookshelfEntity | null)[]
  shelfHeight: number
  containerHeight: number
  reconcilePagesAfterUpdate: (pageIndices: number[], changedIds?: Set<string>) => Promise<{ total: number } | null>
  handleScroll: (scrollTop: number) => void
  /** When true, socket events do not refetch pages (random order is non-deterministic per request). */
  isRandomSort: boolean
}

/**
 * Socket-driven bookshelf refresh: reconcile visible pages on list membership changes; visible + touched
 * pages on metadata updates.
 */
export function useBookshelfUpdater({
  entityType,
  libraryId,
  userId,
  containerRef,
  visibleShelfStart,
  visibleShelfEnd,
  columns,
  itemsPerPage,
  bookshelfLayoutReady,
  fetchedTotal,
  items,
  shelfHeight,
  containerHeight,
  reconcilePagesAfterUpdate,
  handleScroll,
  isRandomSort
}: UseBookshelfUpdaterParams): void {
  const layoutForReconcileRef = useRef<BookshelfReconcileLayout>({
    visibleShelfStart: 0,
    visibleShelfEnd: 0,
    columns: 0,
    itemsPerPage: 0,
    totalEntities: 0,
    items: [],
    shelfHeight: 0,
    containerHeight: 0
  })

  // Layout before socket listeners (useEffect) so the ref is never stale on the first event tick.
  useLayoutEffect(() => {
    layoutForReconcileRef.current = {
      visibleShelfStart,
      visibleShelfEnd,
      columns,
      itemsPerPage,
      totalEntities: fetchedTotal,
      items,
      shelfHeight,
      containerHeight
    }
  }, [visibleShelfStart, visibleShelfEnd, columns, itemsPerPage, fetchedTotal, items, shelfHeight, containerHeight])

  const runScrollClampAfterReconcile = useCallback(
    (reconcileResult: { total: number } | null, layoutWhenStarted: BookshelfReconcileLayout) => {
      if (!reconcileResult) return
      const scrollEl = containerRef.current
      if (!scrollEl || layoutWhenStarted.columns <= 0 || layoutWhenStarted.shelfHeight <= 0) return
      const totalShelvesAfter = Math.ceil(reconcileResult.total / layoutWhenStarted.columns)
      const maxScrollTop = Math.max(0, totalShelvesAfter * layoutWhenStarted.shelfHeight - layoutWhenStarted.containerHeight)
      if (scrollEl.scrollTop > maxScrollTop) {
        scrollEl.scrollTop = maxScrollTop
        handleScroll(maxScrollTop)
      }
    },
    [containerRef, handleScroll]
  )

  const runtimeRef = useRef<BookshelfUpdaterRuntime>({} as BookshelfUpdaterRuntime)
  runtimeRef.current = {
    libraryId,
    userId,
    entityType,
    bookshelfLayoutReady,
    isRandomSort,
    reconcilePagesAfterUpdate,
    containerRef,
    layoutForReconcileRef,
    runScrollClampAfterReconcile
  }

  const isMountedRef = useRef(true)
  const reconcileTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const reconcileInFlightRef = useRef(false)
  const reconcilePendingRef = useRef(false)
  const pendingChangedIdsRef = useRef<Set<string>>(new Set())
  const lastReconcileFinishedAtRef = useRef(0)
  const reconcileGenerationRef = useRef(0)

  const getNextReconcileDelayMs = useCallback(() => {
    if (lastReconcileFinishedAtRef.current === 0) return RECONCILE_QUIET_MS
    const elapsed = Date.now() - lastReconcileFinishedAtRef.current
    const remainingCooldown = Math.max(0, RECONCILE_COOLDOWN_MS - elapsed)
    return Math.max(RECONCILE_QUIET_MS, remainingCooldown)
  }, [])

  const scheduleReconcileTimerRef = useRef<() => void>(() => {})

  const runPendingReconcile = useCallback(() => {
    if (reconcileInFlightRef.current || !reconcilePendingRef.current) return
    reconcilePendingRef.current = false

    const pendingEntityIds = pendingChangedIdsRef.current
    pendingChangedIdsRef.current = new Set()

    const rt = runtimeRef.current
    if (!rt.bookshelfLayoutReady || rt.isRandomSort) return

    const layout = rt.layoutForReconcileRef.current
    const onShelfChangedIds = new Set<string>()
    for (const id of pendingEntityIds) {
      if (isEntityOnBookshelf(layout, id)) onShelfChangedIds.add(id)
    }
    const changedIds = onShelfChangedIds.size > 0 ? onShelfChangedIds : undefined
    const pages = getPagesForReconcile(layout, changedIds)
    if (pages.length === 0) return

    const layoutWhenStarted = { ...layout }
    reconcileInFlightRef.current = true
    const generation = reconcileGenerationRef.current

    void rt
      .reconcilePagesAfterUpdate(pages, changedIds)
      .then((reconcileResult) => {
        if (!isMountedRef.current || reconcileGenerationRef.current !== generation) return
        runtimeRef.current.runScrollClampAfterReconcile(reconcileResult, layoutWhenStarted)
      })
      .catch((err) => {
        if (!isMountedRef.current || reconcileGenerationRef.current !== generation) return
        const error = err instanceof Error ? err : new Error(String(err))
        console.error('useBookshelfUpdater: reconcile after update', error)
      })
      .finally(() => {
        if (reconcileGenerationRef.current !== generation) return
        reconcileInFlightRef.current = false
        lastReconcileFinishedAtRef.current = Date.now()
        if (!isMountedRef.current) return
        if (reconcilePendingRef.current && !reconcileTimerRef.current) {
          scheduleReconcileTimerRef.current()
        }
      })
  }, [])

  const scheduleReconcileTimer = useCallback(() => {
    if (reconcileTimerRef.current) return
    reconcileTimerRef.current = setTimeout(() => {
      reconcileTimerRef.current = null
      runPendingReconcile()
    }, getNextReconcileDelayMs())
  }, [getNextReconcileDelayMs, runPendingReconcile])
  scheduleReconcileTimerRef.current = scheduleReconcileTimer

  /**
   * Coalesces rapid socket events into throttled page reconciliations.
   * Pass updated entities so any on-shelf cells receive fresh refs; omit for add/remove.
   */
  const scheduleReconcile = useCallback(
    (entities?: { id: string }[]) => {
      const rt = runtimeRef.current
      if (!rt.bookshelfLayoutReady || rt.isRandomSort) return
      if (entities) {
        for (const entity of entities) {
          pendingChangedIdsRef.current.add(entity.id)
        }
      }
      reconcilePendingRef.current = true
      if (reconcileInFlightRef.current) return
      scheduleReconcileTimer()
    },
    [scheduleReconcileTimer]
  )

  useEffect(() => {
    isMountedRef.current = true
    lastReconcileFinishedAtRef.current = 0
    return () => {
      isMountedRef.current = false
      reconcileGenerationRef.current += 1
      if (reconcileTimerRef.current) {
        clearTimeout(reconcileTimerRef.current)
        reconcileTimerRef.current = null
      }
      reconcilePendingRef.current = false
      pendingChangedIdsRef.current.clear()
      reconcileInFlightRef.current = false
    }
  }, [libraryId, entityType])

  const onLibraryItemUpdated = useCallback(
    (libraryItem: LibraryItem) => {
      const rt = runtimeRef.current
      if (libraryItem.libraryId !== rt.libraryId || rt.entityType !== 'items') return
      scheduleReconcile([libraryItem])
    },
    [scheduleReconcile]
  )

  const onLibraryItemsUpdated = useCallback(
    (libraryItems: LibraryItem[]) => {
      const rt = runtimeRef.current
      const inLibrary = libraryItems.filter((li) => li.libraryId === rt.libraryId)
      if (inLibrary.length === 0 || rt.entityType !== 'items') return
      scheduleReconcile(inLibrary)
    },
    [scheduleReconcile]
  )

  const onLibraryItemAdded = useCallback(
    (libraryItem: LibraryItem) => {
      const rt = runtimeRef.current
      if (libraryItem.libraryId !== rt.libraryId || rt.entityType !== 'items') return
      scheduleReconcile()
    },
    [scheduleReconcile]
  )

  const onLibraryItemsAdded = useCallback(
    (libraryItems: LibraryItem[]) => {
      const rt = runtimeRef.current
      if (!libraryItems.some((li) => li.libraryId === rt.libraryId) || rt.entityType !== 'items') return
      scheduleReconcile()
    },
    [scheduleReconcile]
  )

  const onLibraryItemRemoved = useCallback(
    (payload: LibraryItemRemovedPayload) => {
      const rt = runtimeRef.current
      if (payload.libraryId !== rt.libraryId || rt.entityType !== 'items') return
      scheduleReconcile()
    },
    [scheduleReconcile]
  )

  const onAuthorUpdated = useCallback(
    (author: Author) => {
      const rt = runtimeRef.current
      if ((author.libraryId !== undefined && author.libraryId !== rt.libraryId) || rt.entityType !== 'authors') return
      scheduleReconcile([author])
    },
    [scheduleReconcile]
  )

  const onAuthorsNumBooksUpdated = useCallback(
    (payload: AuthorsNumBooksUpdatedPayload) => {
      const rt = runtimeRef.current
      if (payload.libraryId !== rt.libraryId || rt.entityType !== 'authors' || payload.authors.length === 0) return
      scheduleReconcile(payload.authors)
    },
    [scheduleReconcile]
  )

  const onAuthorAdded = useCallback(
    (author: Author) => {
      const rt = runtimeRef.current
      if ((author.libraryId !== undefined && author.libraryId !== rt.libraryId) || rt.entityType !== 'authors') return
      scheduleReconcile()
    },
    [scheduleReconcile]
  )

  const onAuthorRemoved = useCallback(
    (payload: AuthorRemovedPayload) => {
      const rt = runtimeRef.current
      if (payload.libraryId !== rt.libraryId || rt.entityType !== 'authors') return
      scheduleReconcile()
    },
    [scheduleReconcile]
  )

  const onCollectionUpdated = useCallback(
    (collection: Collection) => {
      const rt = runtimeRef.current
      if (collection.libraryId !== rt.libraryId || rt.entityType !== 'collections') return
      scheduleReconcile([collection])
    },
    [scheduleReconcile]
  )

  const onCollectionAdded = useCallback(
    (collection: Collection) => {
      const rt = runtimeRef.current
      if (collection.libraryId !== rt.libraryId || rt.entityType !== 'collections') return
      scheduleReconcile()
    },
    [scheduleReconcile]
  )

  const onCollectionRemoved = useCallback(
    (collection: Collection) => {
      const rt = runtimeRef.current
      if (collection.libraryId !== rt.libraryId || rt.entityType !== 'collections') return
      scheduleReconcile()
    },
    [scheduleReconcile]
  )

  const onPlaylistUpdated = useCallback(
    (playlist: Playlist) => {
      const rt = runtimeRef.current
      if (playlist.libraryId !== rt.libraryId || playlist.userId !== rt.userId || rt.entityType !== 'playlists') return
      scheduleReconcile([playlist])
    },
    [scheduleReconcile]
  )

  const onPlaylistAdded = useCallback(
    (playlist: Playlist) => {
      const rt = runtimeRef.current
      if (playlist.libraryId !== rt.libraryId || playlist.userId !== rt.userId || rt.entityType !== 'playlists') return
      scheduleReconcile()
    },
    [scheduleReconcile]
  )

  const onPlaylistRemoved = useCallback(
    (playlist: Playlist) => {
      const rt = runtimeRef.current
      if (playlist.libraryId !== rt.libraryId || playlist.userId !== rt.userId || rt.entityType !== 'playlists') return
      scheduleReconcile()
    },
    [scheduleReconcile]
  )

  useSocketEvent<LibraryItem>('item_updated', onLibraryItemUpdated, [onLibraryItemUpdated])
  useSocketEvent<LibraryItem[]>('items_updated', onLibraryItemsUpdated, [onLibraryItemsUpdated])
  useSocketEvent<LibraryItem>('item_added', onLibraryItemAdded, [onLibraryItemAdded])
  useSocketEvent<LibraryItem[]>('items_added', onLibraryItemsAdded, [onLibraryItemsAdded])
  useSocketEvent<LibraryItemRemovedPayload>('item_removed', onLibraryItemRemoved, [onLibraryItemRemoved])
  useSocketEvent<Author>('author_added', onAuthorAdded, [onAuthorAdded])
  useSocketEvent<Author>('author_updated', onAuthorUpdated, [onAuthorUpdated])
  useSocketEvent<AuthorsNumBooksUpdatedPayload>('authors_num_books_updated', onAuthorsNumBooksUpdated, [onAuthorsNumBooksUpdated])
  useSocketEvent<AuthorRemovedPayload>('author_removed', onAuthorRemoved, [onAuthorRemoved])
  useSocketEvent<Collection>('collection_added', onCollectionAdded, [onCollectionAdded])
  useSocketEvent<Collection>('collection_updated', onCollectionUpdated, [onCollectionUpdated])
  useSocketEvent<Collection>('collection_removed', onCollectionRemoved, [onCollectionRemoved])
  useSocketEvent<Playlist>('playlist_added', onPlaylistAdded, [onPlaylistAdded])
  useSocketEvent<Playlist>('playlist_updated', onPlaylistUpdated, [onPlaylistUpdated])
  useSocketEvent<Playlist>('playlist_removed', onPlaylistRemoved, [onPlaylistRemoved])
}
