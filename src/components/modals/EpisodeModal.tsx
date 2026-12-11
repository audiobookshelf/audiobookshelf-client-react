'use client'

import { getLibraryItemAction, getPodcastEpisodeAction } from '@/app/actions/mediaActions'
import type { ModalProps } from '@/components/modals/Modal'
import Modal from '@/components/modals/Modal'
import ModalOuterContent from '@/components/modals/ModalOuterContent'
import ModalSideNavigation from '@/components/modals/ModalSideNavigation'
import { useGlobalToast } from '@/contexts/ToastContext'
import { useEpisodeNavigationContext } from '@/hooks/useEpisodeNavigationContext'
import { useLibraryItemUpdated } from '@/hooks/useLibraryItemUpdated'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import type { EpisodeNavigationContext } from '@/lib/episodeEditNavigation'
import { isPodcastLibraryItem, type PodcastEpisode, type PodcastLibraryItem } from '@/types/api'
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
  // Latest known podcasts and episodes by id (fetched, saved here or from socket updates). They take precedence
  // over the slot data, which is the caller's snapshot from when the modal opened.
  const podcastCacheRef = useRef(new Map<string, PodcastLibraryItem>())
  const episodeCacheRef = useRef(new Map<string, PodcastEpisode>())

  const { currentSlot, canGoPrev, canGoNext, goPrev, goNext } = useEpisodeNavigationContext(navCtx, isOpen)

  const currentLibraryItemId = currentSlot?.libraryItemId ?? null
  const currentEpisodeId = currentSlot?.episodeId ?? null

  // Effect event so a new `t` / `showToast` / `onClose` identity (e.g. after a server action revalidates) does not refetch the episode.
  const handleFetchError = useEffectEvent(() => {
    showToast(t('ToastFailedToLoadData'), { type: 'error' })
    onClose?.()
  })

  // Effect event so new slot objects with the same ids (e.g. the caller re-renders) do not re-resolve the slot.
  const getCurrentSlot = useEffectEvent(() => currentSlot)

  useLayoutEffect(() => {
    if (!isOpen || !navCtxMode) return
    const slot = getCurrentSlot()
    if (!slot) {
      setFetchedEpisode(null)
      setFetchedLibraryItem(null)
      return
    }

    const { libraryItemId, episodeId } = slot
    const gen = ++fetchGenRef.current
    const knownEpisode = episodeCacheRef.current.get(episodeId) ?? slot.episode
    const knownLibraryItem = podcastCacheRef.current.get(libraryItemId) ?? slot.libraryItem

    if (knownLibraryItem) {
      setFetchedLibraryItem(knownLibraryItem)
    }
    if (knownEpisode && knownLibraryItem) {
      setFetchedEpisode(knownEpisode)
      setNavFetchPending(false)
      return
    }

    setNavFetchPending(true)
    setFetchedEpisode(null)

    startNavTransition(async () => {
      try {
        // Server actions run one at a time, so these requests are sequential; the podcast is fetched at most once per podcast.
        const episode = knownEpisode ?? (await getPodcastEpisodeAction(libraryItemId, episodeId))
        if (fetchGenRef.current !== gen) return
        episodeCacheRef.current.set(episode.id, episode)

        let libraryItem = knownLibraryItem ?? podcastCacheRef.current.get(libraryItemId)
        if (!libraryItem) {
          const item = await getLibraryItemAction(libraryItemId)
          if (!isPodcastLibraryItem(item)) throw new Error(`Library item ${libraryItemId} is not a podcast`)
          podcastCacheRef.current.set(item.id, item)
          // The podcast comes with all its episodes, so other slots in it need no episode fetch.
          // Episodes already cached (saved here, or from a socket update during the fetch) are kept.
          for (const ep of item.media.episodes ?? []) {
            if (!episodeCacheRef.current.has(ep.id)) episodeCacheRef.current.set(ep.id, ep)
          }
          if (fetchGenRef.current !== gen) return
          libraryItem = item
        }

        setFetchedEpisode(episode)
        setFetchedLibraryItem(libraryItem)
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
      episodeCacheRef.current.set(episode.id, episode)
      setFetchedEpisode(episode)
      if (libraryItem) {
        podcastCacheRef.current.set(libraryItem.id, libraryItem)
        setFetchedLibraryItem(libraryItem)
      }
    },
    [navCtxMode]
  )

  useLibraryItemUpdated(
    libraryId,
    useCallback(
      (libraryItem) => {
        if (!libraryId || !navCtxMode || !isOpen || !isPodcastLibraryItem(libraryItem)) return
        const episodes = libraryItem.media.episodes ?? []
        podcastCacheRef.current.set(libraryItem.id, libraryItem)
        for (const episode of episodes) {
          episodeCacheRef.current.set(episode.id, episode)
        }
        if (libraryItem.id !== resolvedLibraryItem?.id) return
        setFetchedLibraryItem(libraryItem)
        const episode = resolvedEpisode ? episodes.find((ep) => ep.id === resolvedEpisode.id) : undefined
        if (episode) {
          setFetchedEpisode(episode)
        }
      },
      [isOpen, libraryId, navCtxMode, resolvedEpisode, resolvedLibraryItem?.id]
    )
  )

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
