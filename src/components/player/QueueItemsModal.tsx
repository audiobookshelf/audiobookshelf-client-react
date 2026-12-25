'use client'

import Modal from '@/components/modals/Modal'
import ModalOuterContent from '@/components/modals/ModalOuterContent'
import ViewEpisodeModal from '@/components/modals/ViewEpisodeModal'
import { PLAYER_OVERLAY_NESTED_Z_CLASS } from '@/components/player/playerShellClasses'
import Checkbox from '@/components/ui/Checkbox'
import IconBtn from '@/components/ui/IconBtn'
import TruncatingTooltipText from '@/components/ui/TruncatingTooltipText'
import MediaCardCover from '@/components/widgets/media-card/MediaCardCover'
import { useLibraries } from '@/contexts/LibrariesContext'
import type { PlayerQueueItem } from '@/contexts/MediaContext'
import { useMediaContext } from '@/contexts/MediaContext'
import { usePrimaryInputCanHover } from '@/hooks/useMediaQuery'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { getEpisodeCoverUrl, getLibraryItemCoverUrl, getPlaceholderCoverUrl } from '@/lib/coverUtils'
import type { EpisodeNavigationContext } from '@/lib/episodeEditNavigation'
import { formatDuration } from '@/lib/formatDuration'
import { skipNextReleasePop } from '@/lib/historyTrap'
import { mergeClasses } from '@/lib/merge-classes'
import { getPlayerQueueEpisodeNavigationContext } from '@/lib/playerQueue'
import Link from 'next/link'
import { useCallback, useEffect, useMemo, useState } from 'react'

interface QueueItemsModalProps {
  isOpen: boolean
  zIndexClass?: string
  onClose: () => void
}

const QUEUE_COVER_HEIGHT = 48

function QueueItemCover({
  libraryId,
  coverSrc,
  placeholderUrl,
  hasCover,
  title
}: {
  libraryId: string
  coverSrc: string
  placeholderUrl: string
  hasCover: boolean
  title: string
}) {
  const { getCoverAspectRatio } = useLibraries()
  const coverAspect = getCoverAspectRatio(libraryId)
  const coverWidth = QUEUE_COVER_HEIGHT / coverAspect

  return (
    <div
      className="bg-primary relative overflow-hidden rounded-xs"
      style={{ width: coverWidth, height: QUEUE_COVER_HEIGHT, minWidth: coverWidth, maxWidth: coverWidth }}
    >
      <MediaCardCover
        coverSrc={coverSrc}
        coverAspect={coverAspect}
        placeholderUrl={placeholderUrl}
        hasCover={hasCover}
        title={title}
        author=""
        userProgressPercent={0}
        itemIsFinished={false}
        showProgressBar={false}
        showPlaceholderText={false}
      />
    </div>
  )
}

export default function QueueItemsModal({ isOpen, zIndexClass, onClose }: QueueItemsModalProps) {
  const t = useTypeSafeTranslations()
  const {
    playerQueueItems,
    playerQueueAutoPlay,
    setPlayerQueueAutoPlay,
    isStreaming,
    isPlaying,
    playQueueItemAtIndex,
    removeItemFromQueue,
    playerControls,
    streamLibraryItem
  } = useMediaContext()
  const [viewEpisodeNavCtx, setViewEpisodeNavCtx] = useState<EpisodeNavigationContext | null>(null)
  const primaryInputCanHover = usePrimaryInputCanHover()

  const placeholderUrl = useMemo(() => getPlaceholderCoverUrl(), [])

  const queueCountLabel = useMemo(() => {
    const count = playerQueueItems.length
    if (count === 0) {
      return t('LabelItemsPlural', { count })
    }

    const hasEpisodes = playerQueueItems.some((item) => item.episodeId)
    const hasBooks = playerQueueItems.some((item) => !item.episodeId)

    if (hasEpisodes && !hasBooks) {
      return t('LabelXEpisodes', { count })
    }

    if (hasBooks && !hasEpisodes) {
      return t('LabelXBooks', { count })
    }

    return t('LabelItemsPlural', { count })
  }, [playerQueueItems, t])

  const handleOpenEpisode = useCallback(
    (item: PlayerQueueItem) => {
      if (!item.episodeId) return
      setViewEpisodeNavCtx(getPlayerQueueEpisodeNavigationContext(playerQueueItems, item, streamLibraryItem))
    },
    [playerQueueItems, streamLibraryItem]
  )

  const handleCloseViewEpisodeModal = useCallback(() => {
    setViewEpisodeNavCtx(null)
  }, [])

  useEffect(() => {
    if (!isOpen) {
      setViewEpisodeNavCtx(null)
    }
  }, [isOpen])

  const handlePlay = useCallback(
    (index: number) => {
      void playQueueItemAtIndex(index).then(() => {
        onClose()
      })
    },
    [onClose, playQueueItemAtIndex]
  )

  const handleRemove = useCallback(
    (item: PlayerQueueItem) => {
      removeItemFromQueue({ libraryItemId: item.libraryItemId, episodeId: item.episodeId })
    },
    [removeItemFromQueue]
  )

  const handlePause = useCallback(() => {
    playerControls.playPause()
  }, [playerControls])

  const renderQueueItemText = useCallback(
    (item: PlayerQueueItem) => {
      const title = item.title || ''
      const titleClassName = 'text-foreground link-underline text-sm'
      const titleFocusClassName = 'rounded-sm focus-visible:outline-1 focus-visible:outline-foreground-muted focus-visible:outline-offset-2'
      const titleWrapperClassName = mergeClasses('block w-fit max-w-full min-w-0 px-0.5 text-start', titleFocusClassName)

      const titleContent = primaryInputCanHover ? (
        <TruncatingTooltipText lazy text={title} className={titleClassName} position="top" />
      ) : (
        <span className={mergeClasses('block truncate', titleClassName)}>{title}</span>
      )

      return (
        <div className="min-w-0 py-1">
          {item.episodeId ? (
            <button
              type="button"
              className={titleWrapperClassName}
              onClick={(e) => {
                e.stopPropagation()
                handleOpenEpisode(item)
              }}
            >
              {titleContent}
            </button>
          ) : (
            <Link
              href={`/library/${item.libraryId}/item/${item.libraryItemId}`}
              className={titleWrapperClassName}
              onClick={(e) => {
                e.stopPropagation()
                skipNextReleasePop()
                onClose()
              }}
            >
              {titleContent}
            </Link>
          )}
          {item.subtitle ? <TruncatingTooltipText lazy text={item.subtitle} className="text-foreground-muted text-sm" position="top" /> : null}
          {item.caption ? <TruncatingTooltipText lazy text={item.caption} className="text-foreground-subdued text-xs" position="top" /> : null}
        </div>
      )
    },
    [handleOpenEpisode, onClose, primaryInputCanHover]
  )

  const renderQueueItemActions = useCallback(
    (item: PlayerQueueItem, index: number) => {
      const isCurrentlyPlaying = isStreaming(item.libraryItemId, item.episodeId)
      const isItemPlaying = isPlaying(item.libraryItemId, item.episodeId)

      const actionButtons = (
        <>
          <IconBtn
            borderless
            outlined={false}
            size="large"
            className={mergeClasses('w-auto shrink-0', isCurrentlyPlaying && isItemPlaying ? '' : 'text-success')}
            ariaLabel={isCurrentlyPlaying && isItemPlaying ? t('ButtonPause') : t('ButtonPlay')}
            onClick={isCurrentlyPlaying ? handlePause : () => handlePlay(index)}
          >
            {isCurrentlyPlaying && isItemPlaying ? 'pause' : 'play_arrow'}
          </IconBtn>
          <IconBtn borderless size="large" className="text-error w-auto shrink-0" ariaLabel={t('ButtonQueueRemoveItem')} onClick={() => handleRemove(item)}>
            close
          </IconBtn>
        </>
      )

      const durationLabel = item.duration ? formatDuration(item.duration, t) : 'N/A'
      const statusLabel = isCurrentlyPlaying ? t('ButtonPlaying') : durationLabel

      if (!primaryInputCanHover) {
        return (
          <div className="flex flex-col items-end gap-0.5">
            <div className="flex items-center justify-end gap-1">{actionButtons}</div>
            <p className="text-foreground-subdued text-xs whitespace-nowrap">{statusLabel}</p>
          </div>
        )
      }

      if (isCurrentlyPlaying) {
        return <div className="flex items-center justify-end gap-1">{actionButtons}</div>
      }

      return (
        <div className="relative flex h-9 items-center justify-end">
          <p className="text-foreground-subdued text-sm whitespace-nowrap transition-opacity group-focus-within:opacity-0 group-hover:opacity-0">
            {durationLabel}
          </p>
          <div className="absolute inset-y-0 inset-e-0 flex items-center justify-end gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
            {actionButtons}
          </div>
        </div>
      )
    },
    [handlePause, handlePlay, handleRemove, isPlaying, isStreaming, primaryInputCanHover, t]
  )

  const getRowClassName = useCallback(
    (item: PlayerQueueItem, index: number) => {
      const isCurrentlyPlaying = isStreaming(item.libraryItemId, item.episodeId)

      if (isCurrentlyPlaying) {
        return 'border-0 bg-warning/10'
      }

      const stripeBg = index % 2 === 0 ? 'bg-white/5' : 'bg-bg'
      return mergeClasses('border-0 hover:bg-white/10 focus-within:bg-white/10', stripeBg)
    },
    [isStreaming]
  )

  const outerContent = <ModalOuterContent>{t('HeaderPlayerQueue')}</ModalOuterContent>

  return (
    <Modal isOpen={isOpen} onClose={onClose} zIndexClass={zIndexClass} outerContent={outerContent} className="sm:max-w-200 md:max-w-200 lg:max-w-200">
      <div className="max-h-[80vh] w-full min-w-0 overflow-x-hidden overflow-y-auto py-4">
        <div className="flex items-center px-4 pb-4">
          <p className="text-foreground-muted shrink-0 text-base">{queueCountLabel}</p>
          <div className="grow" />
          <Checkbox value={playerQueueAutoPlay} label={t('LabelAutoPlay')} onChange={setPlayerQueueAutoPlay} labelClass="mb-px ps-2" className="shrink-0" />
        </div>

        <ul className="grid w-full min-w-0 list-none grid-cols-[auto_1fr_auto]" aria-label={t('HeaderPlayerQueue')}>
          {playerQueueItems.map((item, index) => {
            const episodeCover = getEpisodeCoverUrl(item.episodeImageUrl)
            const coverSrc = episodeCover ?? (item.coverPath ? getLibraryItemCoverUrl(item.libraryItemId) : placeholderUrl)
            const hasCover = !!episodeCover || !!item.coverPath

            return (
              <li
                key={`${item.libraryItemId}:${item.episodeId ?? ''}`}
                className={mergeClasses('group col-span-full grid grid-cols-subgrid items-center px-4 py-2', getRowClassName(item, index))}
              >
                <div className="pe-2">
                  <QueueItemCover libraryId={item.libraryId} coverSrc={coverSrc} placeholderUrl={placeholderUrl} hasCover={hasCover} title={item.title || ''} />
                </div>
                <div className="min-w-0 px-2">{renderQueueItemText(item)}</div>
                <div className="justify-self-end ps-1">{renderQueueItemActions(item, index)}</div>
              </li>
            )
          })}
        </ul>
      </div>

      {viewEpisodeNavCtx && <ViewEpisodeModal isOpen navCtx={viewEpisodeNavCtx} zIndexClass={PLAYER_OVERLAY_NESTED_Z_CLASS} onClose={handleCloseViewEpisodeModal} />}
    </Modal>
  )
}
