'use client'

import { getExpandedLibraryItemAction, getPodcastEpisodeAction } from '@/app/actions/mediaActions'
import type { ModalProps } from '@/components/modals/Modal'
import Modal from '@/components/modals/Modal'
import ModalOuterContent from '@/components/modals/ModalOuterContent'
import ModalSideNavigation from '@/components/modals/ModalSideNavigation'
import { useSocketEvent } from '@/contexts/SocketContext'
import { useGlobalToast } from '@/contexts/ToastContext'
import { useEpisodeNavigationContext } from '@/hooks/useEpisodeNavigationContext'
import { useLibraryItemUpdated } from '@/hooks/useLibraryItemUpdated'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import type { EpisodeNavigationContext } from '@/lib/episodeEditNavigation'
import { applyEpisodesUpdatedToLibraryItem } from '@/lib/libraryItemUpdatedUtils'
import type { EpisodesUpdatedPayload, PodcastEpisode, PodcastLibraryItem } from '@/types/api'
import { createContext, useCallback, useContext, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useTransition, type ReactNode } from 'react'

export type EpisodeModalContextValue = {
  resolvedEpisode: PodcastEpisode | null
  resolvedLibraryItem: PodcastLibraryItem | null
  fetchPending: boolean
  pendingEpisodeId: string | null
  syncResolvedEpisode: (episode: PodcastEpisode, libraryItem?: PodcastLibraryItem) => void
}

const EpisodeModalContext = createContext<EpisodeModalContextValue | null>(null)

export function useEpisodeModal(): EpisodeModalContextValue {
  const ctx = useContext(EpisodeModalContext)
  if (!ctx) {
    throw new Error('useEpisodeModal must be used within EpisodeModal')
  }
  return ctx
}

export type EpisodeModalItemSource = { navCtx: EpisodeNavigationContext } | { libraryItem: PodcastLibraryItem; episode: PodcastEpisode }

export type EpisodeModalProps = Omit<ModalProps, 'outerContent' | 'sideNavigation' | 'processing' | 'children'> &
  EpisodeModalItemSource & {
    additionalProcessing?: boolean
    children: ReactNode
  }

export default function EpisodeModal(props: EpisodeModalProps) {
  const { additionalProcessing = false, children, isOpen, onClose, persistent, zIndexClass, bgOpacityClass, className, style } = props

  const navCtxMode = 'navCtx' in props
  const navCtx = navCtxMode ? props.navCtx : undefined
  const directLibraryItem = 'libraryItem' in props ? props.libraryItem : undefined
  const directEpisode = 'episode' in props ? props.episode : undefined

  const slots = navCtx?.slots ?? []

  const t = useTypeSafeTranslations()
  const { showToast } = useGlobalToast()
  const [fetchedEpisode, setFetchedEpisode] = useState<PodcastEpisode | null>(null)
  const [fetchedLibraryItem, setFetchedLibraryItem] = useState<PodcastLibraryItem | null>(null)
  const [isNavPending, startNavTransition] = useTransition()
  const [navFetchPending, setNavFetchPending] = useState(false)
  const fetchGenRef = useRef(0)

  const { currentSlot, canGoPrev, canGoNext, goPrev, goNext } = useEpisodeNavigationContext(navCtx, isOpen)

  const currentLibraryItemId = currentSlot?.libraryItemId ?? null
  const currentEpisodeId = currentSlot?.episodeId ?? null

  // Effect event so a new `t` / `showToast` / `onClose` identity (e.g. after a server action revalidates) does not refetch the episode.
  const handleFetchError = useEffectEvent(() => {
    showToast(t('ToastFailedToLoadData'), { type: 'error' })
    onClose?.()
  })

  useLayoutEffect(() => {
    if (!isOpen || !navCtxMode) return
    if (!currentLibraryItemId || !currentEpisodeId) {
      setFetchedEpisode(null)
      setFetchedLibraryItem(null)
      return
    }

    const libraryItemId = currentLibraryItemId
    const episodeId = currentEpisodeId
    const gen = ++fetchGenRef.current
    setNavFetchPending(true)
    setFetchedEpisode(null)

    startNavTransition(async () => {
      try {
        const [episode, libraryItem] = await Promise.all([getPodcastEpisodeAction(libraryItemId, episodeId), getExpandedLibraryItemAction(libraryItemId)])
        if (fetchGenRef.current !== gen) return
        setFetchedEpisode(episode)
        setFetchedLibraryItem(libraryItem as PodcastLibraryItem)
      } catch (error) {
        console.error('Failed to load podcast episode', error)
        if (fetchGenRef.current === gen) {
          handleFetchError()
        }
      } finally {
        if (fetchGenRef.current === gen) {
          setNavFetchPending(false)
        }
      }
    })
  }, [isOpen, navCtxMode, currentLibraryItemId, currentEpisodeId, startNavTransition])

  const resolvedEpisode = navCtxMode ? fetchedEpisode : (directEpisode ?? null)
  const resolvedLibraryItem = navCtxMode ? fetchedLibraryItem : (directLibraryItem ?? null)
  const libraryId = resolvedLibraryItem?.libraryId ?? ''

  const syncResolvedEpisode = useCallback(
    (episode: PodcastEpisode, libraryItem?: PodcastLibraryItem) => {
      if (!navCtxMode) return
      setFetchedEpisode(episode)
      if (libraryItem) {
        setFetchedLibraryItem(libraryItem)
      } else if (fetchedLibraryItem) {
        const episodes = fetchedLibraryItem.media.episodes ?? []
        const updatedEpisodes = episodes.map((ep) => (ep.id === episode.id ? { ...ep, ...episode } : ep))
        setFetchedLibraryItem({
          ...fetchedLibraryItem,
          media: {
            ...fetchedLibraryItem.media,
            episodes: updatedEpisodes
          }
        })
      }
    },
    [navCtxMode, fetchedLibraryItem]
  )

  useLibraryItemUpdated(
    libraryId,
    useCallback(
      (libraryItem) => {
        if (!libraryId || !navCtxMode || !isOpen || !resolvedEpisode) return
        if (libraryItem.id !== resolvedLibraryItem?.id) return
        const episode = (libraryItem as PodcastLibraryItem).media.episodes?.find((ep) => ep.id === resolvedEpisode.id)
        if (episode) {
          setFetchedEpisode(episode)
          setFetchedLibraryItem(libraryItem as PodcastLibraryItem)
        }
      },
      [isOpen, libraryId, navCtxMode, resolvedEpisode, resolvedLibraryItem?.id]
    )
  )

  // v3 sockets send episode edits as `episodes_updated` instead of an expanded `item_updated`
  const handleEpisodesUpdated = useCallback(
    (payload: EpisodesUpdatedPayload) => {
      if (!navCtxMode || !isOpen || !resolvedEpisode) return
      if (payload.libraryItemId !== resolvedLibraryItem?.id) return
      const episode = payload.episodes.find((ep) => ep.id === resolvedEpisode.id)
      if (episode) setFetchedEpisode(episode)
      setFetchedLibraryItem((prev) => (prev ? (applyEpisodesUpdatedToLibraryItem(prev, payload) as PodcastLibraryItem) : prev))
    },
    [isOpen, navCtxMode, resolvedEpisode, resolvedLibraryItem?.id]
  )
  useSocketEvent<EpisodesUpdatedPayload>('episodes_updated', handleEpisodesUpdated, [handleEpisodesUpdated])

  const blurActiveElement = useCallback(() => {
    const el = document.activeElement
    if (el instanceof HTMLElement) el.blur()
  }, [])

  const handleGoPrev = useCallback(() => {
    blurActiveElement()
    goPrev()
  }, [blurActiveElement, goPrev])

  const handleGoNext = useCallback(() => {
    blurActiveElement()
    goNext()
  }, [blurActiveElement, goNext])

  const mediaTitle = resolvedLibraryItem?.media.metadata.title ?? ''
  const outerContent = useMemo(() => {
    if (!mediaTitle) return undefined
    return <ModalOuterContent title={mediaTitle}>{mediaTitle}</ModalOuterContent>
  }, [mediaTitle])

  const showRails = navCtxMode && slots.length > 1
  const fetchPending = navCtxMode && (navFetchPending || isNavPending)
  const pendingEpisodeId = navCtxMode && fetchPending && !resolvedEpisode ? (currentSlot?.episodeId ?? null) : null

  const sideNavigation = useMemo(() => {
    if (!showRails || !isOpen) return undefined
    return <ModalSideNavigation canGoPrev={canGoPrev} canGoNext={canGoNext} onPrevAction={handleGoPrev} onNextAction={handleGoNext} />
  }, [showRails, isOpen, canGoPrev, canGoNext, handleGoPrev, handleGoNext])

  const modalCtx = useMemo(
    () => ({
      resolvedEpisode,
      resolvedLibraryItem,
      fetchPending,
      pendingEpisodeId,
      syncResolvedEpisode
    }),
    [resolvedEpisode, resolvedLibraryItem, fetchPending, pendingEpisodeId, syncResolvedEpisode]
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
      processing={additionalProcessing}
    >
      <EpisodeModalContext.Provider value={modalCtx}>{children}</EpisodeModalContext.Provider>
    </Modal>
  )
}
