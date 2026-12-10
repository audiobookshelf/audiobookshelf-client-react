'use client'

import { getExpandedLibraryItemAction } from '@/app/actions/mediaActions'
import type { ModalProps } from '@/components/modals/Modal'
import Modal from '@/components/modals/Modal'
import ModalOuterContent from '@/components/modals/ModalOuterContent'
import ModalSideNavigation from '@/components/modals/ModalSideNavigation'
import { useLibrary } from '@/contexts/LibraryContext'
import { useGlobalToast } from '@/contexts/ToastContext'
import { useEntityNavigationContext } from '@/hooks/useEntityNavigationContext'
import { useLibraryItemUpdated } from '@/hooks/useLibraryItemUpdated'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import type { EntityNavigationContext } from '@/lib/bookshelfNavigationContext'
import { mergeLibraryItemUpdate } from '@/lib/libraryItemUpdatedUtils'
import type { BookLibraryItem, LibraryItem, PodcastLibraryItem } from '@/types/api'
import { createContext, useCallback, useContext, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useTransition, type ReactNode } from 'react'

export type LibraryItemModalContextValue = {
  resolvedItem: BookLibraryItem | PodcastLibraryItem | null
  /** True while the expanded library item is loading in `navCtx` mode; always false when using `libraryItem`. */
  fetchPending: boolean
  /**
   * In `navCtx` mode, the entity id currently being fetched while `resolvedItem` is still null.
   * Use to build placeholder edit shells; null when not applicable.
   */
  pendingEntityId: string | null
  /** Updates the fetched item in nav mode (e.g. after save). No-op in `directLibraryItem` mode. */
  syncResolvedItem: (item: BookLibraryItem | PodcastLibraryItem) => void
}

const LibraryItemModalContext = createContext<LibraryItemModalContextValue | null>(null)

export function useLibraryItemModal(): LibraryItemModalContextValue {
  const ctx = useContext(LibraryItemModalContext)
  if (!ctx) {
    throw new Error('useLibraryItemModal must be used within LibraryItemModal')
  }
  return ctx
}

/** Confirm unsaved edits, then run `onAllow` (e.g. switch section or close). */
export type UnsavedChangesLeaveHandle = {
  requestLeave: (onAllow: () => void) => void
}

/** Either `navCtx` (fetch + prev/next) or `libraryItem` (no fetch); object literals cannot include both. */
export type LibraryItemModalItemSource = { navCtx: EntityNavigationContext } | { libraryItem: BookLibraryItem | PodcastLibraryItem }

export type LibraryItemModalProps = Omit<ModalProps, 'outerContent' | 'sideNavigation' | 'processing' | 'children'> &
  LibraryItemModalItemSource & {
    additionalProcessing?: boolean
    children: ReactNode
    /** If set, prev/next wait for `proceed()` (e.g. confirm unsaved chapter edits). */
    onBeforeNavigate?: (proceed: () => void) => void
  }

/**
 * `Modal` shell for library-item flows: `navCtx` (fetch + prev/next) or `directLibraryItem` (no fetch),
 * title chrome, side rails, and optional `additionalProcessing` overlay on `Modal`.
 * Descendants read `resolvedItem` / `fetchPending` / `pendingEntityId` / `syncResolvedItem` via {@link useLibraryItemModal}.
 */
export default function LibraryItemModal(props: LibraryItemModalProps) {
  const { additionalProcessing = false, children, isOpen, onClose, persistent, zIndexClass, bgOpacityClass, className, style, onBeforeNavigate } = props

  const navCtxMode = 'navCtx' in props
  const navCtx = navCtxMode ? props.navCtx : undefined
  const libraryItem = 'libraryItem' in props ? props.libraryItem : undefined

  const entityIds = navCtx?.entityIds ?? []

  const t = useTypeSafeTranslations()
  const { showToast } = useGlobalToast()
  const { library } = useLibrary()
  const [fetchedItem, setFetchedItem] = useState<BookLibraryItem | PodcastLibraryItem | null>(null)
  const [isNavPending, startNavTransition] = useTransition()
  const [navFetchPending, setNavFetchPending] = useState(false)
  const fetchGenRef = useRef(0)

  const { currentEntityId, canGoPrev, canGoNext, goPrev, goNext } = useEntityNavigationContext(navCtx, isOpen)

  // Effect event so a new `t` / `showToast` / `onClose` identity (e.g. after a server action revalidates) does not refetch the item.
  const handleFetchError = useEffectEvent(() => {
    showToast(t('ToastFailedToLoadData'), { type: 'error' })
    onClose?.()
  })

  useLayoutEffect(() => {
    if (!isOpen || !navCtxMode) return
    if (!currentEntityId) {
      setFetchedItem(null)
      return
    }

    const gen = ++fetchGenRef.current
    setNavFetchPending(true)
    setFetchedItem(null)

    startNavTransition(async () => {
      try {
        const full = await getExpandedLibraryItemAction(currentEntityId)
        if (fetchGenRef.current !== gen) return
        setFetchedItem(full as BookLibraryItem | PodcastLibraryItem)
      } catch (error) {
        console.error('Failed to load expanded library item', error)
        if (fetchGenRef.current === gen) {
          handleFetchError()
        }
      } finally {
        if (fetchGenRef.current === gen) {
          setNavFetchPending(false)
        }
      }
    })
  }, [isOpen, navCtxMode, navCtx, currentEntityId, startNavTransition])

  const resolvedItem = navCtxMode ? fetchedItem : (libraryItem ?? null)

  const syncResolvedItem = useCallback(
    (item: BookLibraryItem | PodcastLibraryItem) => {
      if (navCtxMode) setFetchedItem(item)
    },
    [navCtxMode]
  )

  useLibraryItemUpdated(
    library.id,
    useCallback(
      (item: LibraryItem) => {
        if (!navCtxMode || !isOpen) return
        if (item.id !== currentEntityId) return
        // Merge so the expanded item keeps its episodes and libraryFiles (e.g. local cover images) when an update is minified
        setFetchedItem((prev) => (prev ? mergeLibraryItemUpdate(prev, item) : item) as BookLibraryItem | PodcastLibraryItem)
      },
      [navCtxMode, isOpen, currentEntityId]
    )
  )

  const blurActiveElement = useCallback(() => {
    const el = document.activeElement
    if (el instanceof HTMLElement) el.blur()
  }, [])

  const handleGoPrev = useCallback(() => {
    blurActiveElement()
    const proceed = () => goPrev()
    if (onBeforeNavigate) onBeforeNavigate(proceed)
    else proceed()
  }, [blurActiveElement, goPrev, onBeforeNavigate])

  const handleGoNext = useCallback(() => {
    blurActiveElement()
    const proceed = () => goNext()
    if (onBeforeNavigate) onBeforeNavigate(proceed)
    else proceed()
  }, [blurActiveElement, goNext, onBeforeNavigate])

  const mediaTitle = resolvedItem?.media.metadata.title ?? ''
  const outerContent = useMemo(() => {
    if (!mediaTitle) return undefined
    return <ModalOuterContent title={mediaTitle}>{mediaTitle}</ModalOuterContent>
  }, [mediaTitle])

  const showRails = navCtxMode && entityIds.length > 1
  const fetchPending = navCtxMode && (navFetchPending || isNavPending)
  const pendingEntityId = navCtxMode && fetchPending && !resolvedItem ? (currentEntityId ?? null) : null
  const modalProcessing = additionalProcessing

  const sideNavigation = useMemo(() => {
    if (!showRails || !isOpen) return undefined
    return <ModalSideNavigation canGoPrev={canGoPrev} canGoNext={canGoNext} onPrevAction={handleGoPrev} onNextAction={handleGoNext} />
  }, [showRails, isOpen, canGoPrev, canGoNext, handleGoPrev, handleGoNext])

  const modalItemCtx = useMemo(
    () => ({
      resolvedItem,
      fetchPending,
      pendingEntityId,
      syncResolvedItem
    }),
    [resolvedItem, fetchPending, pendingEntityId, syncResolvedItem]
  )

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      persistent={persistent}
      zIndexClass={zIndexClass}
      bgOpacityClass={bgOpacityClass}
      className={className}
      style={style}
      outerContent={outerContent}
      sideNavigation={sideNavigation}
      processing={modalProcessing}
    >
      <LibraryItemModalContext.Provider value={modalItemCtx}>{children}</LibraryItemModalContext.Provider>
    </Modal>
  )
}
