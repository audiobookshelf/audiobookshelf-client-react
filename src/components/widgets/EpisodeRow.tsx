import Checkbox from '@/components/ui/Checkbox'
import ContextMenuDropdown, { ContextMenuDropdownItem } from '@/components/ui/ContextMenuDropdown'
import IconBtn from '@/components/ui/IconBtn'
import BonusIndicator from '@/components/widgets/BonusIndicator'
import ConfirmDialog from '@/components/widgets/ConfirmDialog'
import PodcastEpisodeListenActions from '@/components/widgets/episode/PodcastEpisodeListenActions'
import TrailerIndicator from '@/components/widgets/TrailerIndicator'
import { useLibrary } from '@/contexts/LibraryContext'
import { useUser } from '@/contexts/UserContext'
import { useEpisodeListenActions } from '@/hooks/usetEpisodeListenActions'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { openHardDeleteConfirm } from '@/lib/confirmDialogs'
import { formatJsDate } from '@/lib/datefns'
import { sanitizeEpisodeDescriptionHtml } from '@/lib/episode'
import { buildEpisodeQueueItem, buildPodcastEpisodesQueueFromIndex } from '@/lib/playerQueue'
import { PodcastEpisode, PodcastLibraryItem } from '@/types/api'
import { useCallback, useMemo } from 'react'

/** Fixed height of a single episode row (px). Used by EpisodeTable virtualizer and minHeight. */
export const EPISODE_ROW_HEIGHT_PX = 176

export interface EpisodeRowProps {
  episode: PodcastEpisode
  libraryItem: PodcastLibraryItem
  episodesInOrder: PodcastEpisode[]
  episodeIndex: number
  sortKey: string
  isSelected: boolean
  isSelectionMode: boolean
  dateFormat: string
  onView: (episode: PodcastEpisode) => void
  onSelect: (episode: PodcastEpisode, isSelected: boolean, shiftKey?: boolean, rowIndex?: number) => void
  onEdit?: (episode: PodcastEpisode) => void
  onMatch?: (episode: PodcastEpisode) => void
  onRemove?: (episode: PodcastEpisode, hardDelete: boolean) => void
  onDownloadFile?: (episode: PodcastEpisode) => void
  onShowMoreInfo?: (episode: PodcastEpisode) => void
  rowIndex: number
}

export default function EpisodeRow({
  episode,
  libraryItem,
  episodesInOrder,
  episodeIndex,
  sortKey,
  isSelected,
  isSelectionMode,
  dateFormat,
  onView,
  onSelect,
  onEdit,
  onMatch,
  onRemove,
  onDownloadFile,
  onShowMoreInfo,
  rowIndex
}: EpisodeRowProps) {
  const t = useTypeSafeTranslations()
  const { setBoundModal } = useLibrary()
  const { userMediaProgress, userCanUpdate, userCanDelete, userCanDownload, userIsAdminOrUp } = useUser()
  const clearBoundModal = useCallback(() => setBoundModal(null), [setBoundModal])

  const libraryItemId = libraryItem.id
  const podcastTitle = libraryItem.media.metadata?.title ?? ''
  const coverPath = libraryItem.media.coverPath ?? null

  const captionForEpisode = useCallback(
    (ep: PodcastEpisode) =>
      ep.publishedAt ? t('LabelPublishedDate', { 0: formatJsDate(new Date(ep.publishedAt), dateFormat) }) : t('LabelUnknownPublishDate'),
    [dateFormat, t]
  )

  const getQueueItems = useCallback(
    () => buildPodcastEpisodesQueueFromIndex(episodesInOrder, libraryItem, userMediaProgress, episodeIndex, captionForEpisode),
    [captionForEpisode, episodeIndex, episodesInOrder, libraryItem, userMediaProgress]
  )

  const buildQueueItem = useCallback(
    () =>
      buildEpisodeQueueItem({
        libraryItem,
        episode,
        podcastTitle,
        coverPath,
        caption: captionForEpisode(episode)
      }),
    [captionForEpisode, coverPath, episode, libraryItem, podcastTitle]
  )

  const {
    userIsFinished,
    userProgressPercent,
    episodeIsPlaying,
    episodeIsLoading,
    isQueued,
    showQueueButton,
    playButtonLabel,
    isProcessingFinished,
    handlePlay,
    handleQueueToggle,
    handleToggleFinished,
    handleOpenPlaylist
  } = useEpisodeListenActions({
    libraryItemId,
    episode,
    itemTitle: episode.title,
    getQueueItems,
    buildQueueItem
  })

  const contextMenuItems = useMemo(() => {
    const items: ContextMenuDropdownItem[] = []
    if (userCanUpdate && onMatch) items.push({ text: t('HeaderMatch'), action: 'match' })
    if (userCanDownload && !libraryItem.isMissing && !libraryItem.isInvalid) items.push({ text: t('LabelDownload'), action: 'download' })
    if (userIsAdminOrUp && episode.audioFile) items.push({ text: t('LabelMoreInfo'), action: 'more' })
    return items
  }, [userCanDownload, userCanUpdate, userIsAdminOrUp, episode.audioFile, libraryItem.isInvalid, libraryItem.isMissing, onMatch, t])

  const handleDeleteClick = (e: React.MouseEvent) => {
    e.stopPropagation()
    openHardDeleteConfirm({
      message: t('MessageConfirmDeleteEpisode', { 0: episode.title }),
      t,
      setConfirmState: (state) => {
        if (!state) {
          clearBoundModal()
          return
        }
        setBoundModal(
          <ConfirmDialog
            key={`delete-episode-${episode.id}`}
            isOpen={state.isOpen}
            message={state.message}
            checkboxLabel={state.checkboxLabel}
            yesButtonText={state.yesButtonText}
            yesButtonClassName={state.yesButtonClassName}
            onClose={clearBoundModal}
            onConfirm={(value) => {
              clearBoundModal()
              state.onConfirm(value)
            }}
          />
        )
      },
      onDelete: (hardDelete) => onRemove?.(episode, hardDelete)
    })
  }

  const publishedDate = episode.publishedAt ? formatJsDate(new Date(episode.publishedAt), dateFormat) : ''

  const descriptionHtml = useMemo(() => sanitizeEpisodeDescriptionHtml(episode.subtitle || episode.description || ''), [episode.subtitle, episode.description])

  const chapterCount = episode.numChapters ?? episode.chapters?.length ?? 0

  const handleRowClick = () => {
    onView(episode)
  }

  return (
    <div
      className="group border-foreground/10 hover:bg-foreground/5 relative h-44 w-full overflow-hidden border-b px-2 py-2 transition-colors"
      // Reveal the checkbox with CSS hover rather than mouseenter state: on iPadOS 17, a tap whose synthesized
      // mouseenter changes visible content is treated as a hover, so the first tap never clicks.
      // Tailwind's hover variants only apply on hover-capable devices, and touch devices always show the checkbox.
    >
      <div className="flex h-full flex-col rounded-sm" onClick={handleRowClick}>
        <div className="flex min-h-0 w-full flex-1">
          <div className="flex min-w-0 grow flex-col justify-start">
            <div dir="auto" className="relative flex h-10 w-full shrink-0 items-center pe-2 wrap-break-word whitespace-normal">
              <button
                id={`btn-episode-${episode.id}`}
                type="button"
                className={`focus-visible:outline-foreground-muted line-clamp-2 min-w-0 cursor-pointer rounded-sm text-start text-sm leading-tight font-semibold focus-visible:outline-1 focus-visible:outline-offset-4 ${userIsFinished ? 'text-foreground-muted' : ''}`}
                onClick={(e) => {
                  e.stopPropagation()
                  handleRowClick()
                }}
              >
                {episode.title}
              </button>
              {episode.episodeType === 'bonus' && <BonusIndicator className="ms-1 shrink-0" />}
              {episode.episodeType === 'trailer' && <TrailerIndicator className="ms-1 shrink-0" />}
            </div>

            <div className="relative mt-1.5 mb-0.5 flex h-10 min-h-0 items-start overflow-hidden pe-12">
              <div
                dir="auto"
                className="text-foreground-muted line-clamp-2 w-full text-sm leading-snug wrap-break-word whitespace-normal"
                dangerouslySetInnerHTML={{ __html: descriptionHtml }}
                onClick={(e) => {
                  if ((e.target as HTMLElement).tagName.toLowerCase() === 'a') {
                    e.stopPropagation()
                  }
                }}
              />
            </div>

            <div className="flex h-7 w-full shrink-0 items-center">
              {sortKey === 'audioFile.metadata.filename' ? (
                <p className="text-foreground-muted truncate text-sm font-light">
                  <strong className="font-bold">{t('LabelFilename')}</strong>: {episode.audioFile?.metadata?.filename}
                </p>
              ) : (
                <div className="flex w-full max-w-xl min-w-0 items-center gap-x-3 overflow-hidden pr-12">
                  {episode.season && <p className="text-foreground-muted shrink-0 text-sm">{t('LabelSeasonNumber', { 0: episode.season })}</p>}
                  {episode.episode && <p className="text-foreground-muted shrink-0 text-sm">{t('LabelEpisodeNumber', { 0: episode.episode })}</p>}
                  {chapterCount > 0 && <p className="text-foreground-muted shrink-0 text-sm">{t('LabelChapterCount', { 0: chapterCount })}</p>}
                  {publishedDate && (
                    <p className="text-foreground-muted shrink-0 text-sm">
                      <span className="sm:hidden">{publishedDate}</span>
                      <span className="hidden sm:inline">{t('LabelPublishedDate', { 0: publishedDate })}</span>
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>

          <div
            className={`absolute top-1/2 right-2 z-10 flex shrink-0 -translate-y-1/2 items-center justify-center transition-opacity ${isSelected || isSelectionMode ? 'opacity-100' : 'coarse-pointer:opacity-100 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:has-[:focus-visible]:opacity-100'}`}
            onKeyDown={(e) => {
              if (e.key === ' ') {
                e.stopPropagation()
              }
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <Checkbox value={isSelected} onChange={(checked, shiftKey) => onSelect(episode, checked, shiftKey, rowIndex)} />
          </div>
        </div>

        <div className="@container mt-auto flex w-full items-center justify-between gap-1">
          <div className="flex w-full items-center gap-1" onClick={(e) => e.stopPropagation()}>
            <PodcastEpisodeListenActions
              playButtonLabel={playButtonLabel}
              isPlaying={episodeIsPlaying}
              isFinished={userIsFinished}
              isLoading={episodeIsLoading}
              isProcessingFinished={isProcessingFinished}
              showQueueButton={showQueueButton}
              isQueued={isQueued}
              onPlay={handlePlay}
              onQueueToggle={handleQueueToggle}
              onToggleFinished={handleToggleFinished}
              onAddToPlaylist={handleOpenPlaylist}
            />

            {userCanUpdate && (
              <IconBtn
                borderless
                className="shrink-0"
                ariaLabel={t('ButtonEdit')}
                onClick={(e) => {
                  e.stopPropagation()
                  onEdit?.(episode)
                }}
              >
                edit
              </IconBtn>
            )}

            {userCanDelete && (
              <IconBtn borderless className="shrink-0" ariaLabel={t('ButtonDelete')} onClick={handleDeleteClick}>
                delete
              </IconBtn>
            )}

            {contextMenuItems.length > 0 && (
              <div onClick={(e) => e.stopPropagation()} className="shrink-0">
                <ContextMenuDropdown
                  items={contextMenuItems}
                  autoWidth
                  borderless
                  onAction={({ action }) => {
                    if (action === 'match') onMatch?.(episode)
                    else if (action === 'download') onDownloadFile?.(episode)
                    else if (action === 'more') onShowMoreInfo?.(episode)
                  }}
                  usePortal
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {!userIsFinished && userProgressPercent > 0 && (
        <div className="bg-warning absolute bottom-0 left-0 h-0.5" style={{ width: `${userProgressPercent * 100}%` }} />
      )}
    </div>
  )
}
