'use client'

import {
  batchUpdateMediaFinishedAction,
  deleteLibraryItemMediaEpisodeAction,
  fetchPodcastFeedAction,
  getPodcastEpisodeAction,
  quickMatchPodcastEpisodesAction
} from '@/app/actions/mediaActions'
import AudioFileDataModal from '@/components/modals/AudioFileDataModal'
import EpisodeEditModal from '@/components/modals/EpisodeEditModal'
import EpisodeFeedModal from '@/components/modals/EpisodeFeedModal'
import EpisodeMatchModal from '@/components/modals/EpisodeMatchModal'
import ViewEpisodeModal from '@/components/modals/ViewEpisodeModal'
import ConfirmDialog, { type ConfirmState } from '@/components/widgets/ConfirmDialog'
import EpisodeRow, { EPISODE_ROW_HEIGHT_PX } from '@/components/widgets/EpisodeRow'
import EpisodeTableHeaderActions from '@/components/widgets/EpisodeTableHeaderActions'
import EpisodeTableToolbar from '@/components/widgets/EpisodeTableToolbar'
import LoadingSpinner from '@/components/widgets/LoadingSpinner'
import { useGlobalToast } from '@/contexts/ToastContext'
import { useUser } from '@/contexts/UserContext'
import { useEpisodeFilterAndSort } from '@/hooks/useEpisodeFilterAndSort'
import { useLibraryFileActions } from '@/hooks/useLibraryFileActions'
import { useListVirtualizer } from '@/hooks/useListVirtualizer'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { getPodcastEpisodeNavigationContext } from '@/lib/episodeEditNavigation'
import { isFullAudioFile } from '@/lib/episode'
import { mergeClasses } from '@/lib/merge-classes'
import { applyShiftClickSelection } from '@/lib/shiftClickSelection'
import { PodcastEpisode, PodcastEpisodeDownload, PodcastLibraryItem, RssPodcastEpisode } from '@/types/api'
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react'

interface EpisodeTableProps {
  libraryItem: PodcastLibraryItem
  /** Date format from server settings */
  dateFormat?: string
  episodesDownloading?: PodcastEpisodeDownload[]
  episodeDownloadsQueued?: PodcastEpisodeDownload[]
  /** Current filtered/sorted episode list (for item-page Play parity with Vue). */
  onEpisodesInOrderChange?: (episodes: PodcastEpisode[]) => void
}

/**
 * Table for podcast episodes with advanced filtering, sorting, and management controls.
 */
export default function EpisodeTable({
  libraryItem,
  dateFormat = 'MM/dd/yyyy',
  episodesDownloading = [],
  episodeDownloadsQueued = [],
  onEpisodesInOrderChange
}: EpisodeTableProps) {
  const t = useTypeSafeTranslations()
  const { showToast } = useGlobalToast()
  const { userMediaProgress, userIsAdminOrUp } = useUser()
  const [, startTransition] = useTransition()

  const [isEpisodeFeedModalOpen, setIsEpisodeFeedModalOpen] = useState(false)
  const [batchMarkConfirmState, setBatchMarkConfirmState] = useState<ConfirmState | null>(null)
  const [podcastFeedEpisodes, setPodcastFeedEpisodes] = useState<RssPodcastEpisode[]>([])
  const [fetchingRSSFeed, startFetchingRSSTransition] = useTransition()

  // O(1) lookup for episode progress from UserMediaProgress
  const getMediaItemProgress = useCallback(
    (mediaItemId: string) => {
      return userMediaProgress.getForLibraryItem(libraryItem.id, mediaItemId)
    },
    [userMediaProgress, libraryItem.id]
  )

  const [selectedEpisodes, setSelectedEpisodes] = useState<Set<string>>(new Set())
  const lastSelectedEpisodeIdRef = useRef<string | null>(null)
  const [viewedEpisode, setViewedEpisode] = useState<PodcastEpisode | null>(null)
  const [editedEpisode, setEditedEpisode] = useState<PodcastEpisode | null>(null)
  const [matchedEpisode, setMatchedEpisode] = useState<PodcastEpisode | null>(null)

  const { downloadFile, showMoreInfo, audioFileToShow, closeMoreInfo } = useLibraryFileActions(libraryItem.id)

  const episodes = useMemo(() => libraryItem.media.episodes || [], [libraryItem.media.episodes])

  const { filterKey, setFilterKey, sortKey, setSortKey, sortDesc, setSortDesc, search, setSearch, isSearching, filteredEpisodes, hasMounted } =
    useEpisodeFilterAndSort({ libraryItemId: libraryItem.id, episodes, getMediaItemProgress })

  const filteredEpisodeIds = useMemo(() => filteredEpisodes.map((episode) => episode.id), [filteredEpisodes])

  useEffect(() => {
    onEpisodesInOrderChange?.(filteredEpisodes)
  }, [filteredEpisodes, onEpisodesInOrderChange])

  // Anchor is only meaningful while the episode is still visible in the filtered list.
  useEffect(() => {
    if (lastSelectedEpisodeIdRef.current && !filteredEpisodeIds.includes(lastSelectedEpisodeIdRef.current)) {
      lastSelectedEpisodeIdRef.current = null
    }
  }, [filteredEpisodeIds])

  const handleCloseViewModal = useCallback(() => {
    if (viewedEpisode) {
      const targetId = `btn-episode-${viewedEpisode.id}`
      // Need a slight delay to allow the modal to unmount before restoring focus
      setTimeout(() => {
        document.getElementById(targetId)?.focus()
      }, 50)
    }
    setViewedEpisode(null)
  }, [viewedEpisode])

  // Virtualizer — lazy render only visible rows. Rows are a fixed height, so `measureElement` stays unwired.
  const { virtualItems, totalHeight, listContainerRef } = useListVirtualizer(filteredEpisodes.length, EPISODE_ROW_HEIGHT_PX)

  // Selection mode
  const isSelectionMode = selectedEpisodes.size > 0

  const allEpisodesFinished = useMemo(() => {
    return !filteredEpisodes.some((episode) => {
      const itemProgress = getMediaItemProgress?.(episode.id)
      return !itemProgress?.isFinished
    })
  }, [filteredEpisodes, getMediaItemProgress])

  const handleSelectEpisode = useCallback(
    (episode: PodcastEpisode, isSelected: boolean, shiftKey = false, rowIndex?: number) => {
      const index = rowIndex ?? filteredEpisodes.findIndex((e) => e.id === episode.id)
      if (index < 0) return

      let anchorUpdate: string | null = lastSelectedEpisodeIdRef.current
      setSelectedEpisodes((prev) => {
        const { nextSelected, anchorKey } = applyShiftClickSelection({
          prevSelected: prev,
          clickedKey: episode.id,
          clickedIndex: index,
          shiftKey,
          anchorKey: lastSelectedEpisodeIdRef.current,
          orderedKeys: filteredEpisodeIds,
          selectClicked: isSelected
        })
        anchorUpdate = anchorKey
        return nextSelected
      })
      lastSelectedEpisodeIdRef.current = anchorUpdate
    },
    [filteredEpisodes, filteredEpisodeIds]
  )

  const handleClearSelection = useCallback(() => {
    setSelectedEpisodes(new Set())
    lastSelectedEpisodeIdRef.current = null
  }, [])

  const handleViewEpisode = useCallback((episode: PodcastEpisode) => {
    setViewedEpisode(episode)
  }, [])

  const handleEditEpisode = useCallback((episode: PodcastEpisode) => {
    setEditedEpisode(episode)
  }, [])

  const handleCloseEditModal = useCallback(() => {
    setEditedEpisode(null)
  }, [])

  const handleMatchEpisode = useCallback((episode: PodcastEpisode) => {
    setMatchedEpisode(episode)
  }, [])

  const handleCloseMatchModal = useCallback(() => {
    setMatchedEpisode(null)
  }, [])

  const editedEpisodeNavCtx = useMemo(
    () => (editedEpisode ? getPodcastEpisodeNavigationContext(libraryItem.id, filteredEpisodes, editedEpisode.id) : null),
    [editedEpisode, filteredEpisodes, libraryItem.id]
  )

  const matchedEpisodeNavCtx = useMemo(
    () => (matchedEpisode ? getPodcastEpisodeNavigationContext(libraryItem.id, filteredEpisodes, matchedEpisode.id) : null),
    [matchedEpisode, filteredEpisodes, libraryItem.id]
  )

  const viewedEpisodeNavCtx = useMemo(
    () => (viewedEpisode ? getPodcastEpisodeNavigationContext(libraryItem.id, filteredEpisodes, viewedEpisode.id) : null),
    [viewedEpisode, filteredEpisodes, libraryItem.id]
  )

  const handleFindEpisodes = useCallback(() => {
    const feedUrl = libraryItem.media.metadata.feedUrl
    if (!feedUrl) {
      showToast(t('ToastNoRSSFeed'), { type: 'error' })
      return
    }

    startFetchingRSSTransition(async () => {
      try {
        const payload = await fetchPodcastFeedAction(feedUrl)
        if (!payload || !payload.podcast?.episodes?.length) {
          showToast(t('ToastPodcastNoEpisodesInFeed'), { type: 'info' })
          return
        }
        setPodcastFeedEpisodes(payload.podcast.episodes)
        setIsEpisodeFeedModalOpen(true)
      } catch (error) {
        console.error('Failed to get feed', error)
        showToast(t('ToastPodcastGetFeedFailed'), { type: 'error' })
      }
    })
  }, [libraryItem.media.metadata.feedUrl, t, showToast])

  const handleDownloadFile = useCallback(
    (episode: PodcastEpisode) => {
      if (episode.audioFile) {
        downloadFile(episode.audioFile.ino, episode.audioFile.metadata.filename)
      }
    },
    [downloadFile]
  )

  const handleShowMoreInfo = useCallback(
    (episode: PodcastEpisode) => {
      if (!episode.audioFile) return
      if (isFullAudioFile(episode.audioFile)) {
        showMoreInfo(episode.audioFile)
        return
      }
      startTransition(async () => {
        try {
          const fullEpisode = await getPodcastEpisodeAction(libraryItem.id, episode.id)
          if (fullEpisode?.audioFile) {
            showMoreInfo(fullEpisode.audioFile)
          }
        } catch (error) {
          console.error('Failed to load episode audio file details', error)
          showToast(t('ToastFailedToLoadData'), { type: 'error' })
        }
      })
    },
    [libraryItem.id, showMoreInfo, showToast, t]
  )

  const handleRemoveEpisode = useCallback(
    (episode: PodcastEpisode, hardDelete: boolean) => {
      startTransition(async () => {
        try {
          await deleteLibraryItemMediaEpisodeAction(libraryItem.id, episode.id, hardDelete)
        } catch (err: unknown) {
          console.error('Failed to remove episode', err)
          showToast(t('ToastItemDeletedFailed'), { type: 'error' })
        }
      })
    },
    [libraryItem.id, t, showToast]
  )

  const contextMenuItems = useMemo(() => {
    const items = []
    if (userIsAdminOrUp) {
      items.push({ text: t('MessageQuickMatchAllEpisodes'), action: 'quick-match-episodes' })
    }
    items.push({
      text: allEpisodesFinished ? t('MessageMarkAllEpisodesNotFinished') : t('MessageMarkAllEpisodesFinished'),
      action: 'batch-mark-as-finished'
    })
    return items
  }, [userIsAdminOrUp, allEpisodesFinished, t])

  const handleContextMenuAction = useCallback(
    (action: string) => {
      if (action === 'quick-match-episodes') {
        if (!libraryItem.media.metadata.feedUrl) {
          showToast(t('MessagePodcastHasNoRSSFeedForMatching'), { type: 'error' })
          return
        }

        setBatchMarkConfirmState({
          isOpen: true,
          message: t('MessageConfirmQuickMatchEpisodes'),
          onConfirm: () => {
            setBatchMarkConfirmState(null)
            startTransition(async () => {
              try {
                const { numEpisodesUpdated } = await quickMatchPodcastEpisodesAction(libraryItem.id)
                if (numEpisodesUpdated) {
                  showToast(t('ToastEpisodeUpdateSuccess', { 0: numEpisodesUpdated }), { type: 'success' })
                } else {
                  showToast(t('ToastNoUpdatesNecessary'), { type: 'info' })
                }
              } catch (error) {
                console.error('Failed to request match episodes', error)
                showToast(t('ToastFailedToMatch'), { type: 'error' })
              }
            })
          }
        })
      } else if (action === 'batch-mark-as-finished') {
        const markState = !allEpisodesFinished

        setBatchMarkConfirmState({
          isOpen: true,
          message: markState ? t('MessageConfirmMarkAllEpisodesFinished') : t('MessageConfirmMarkAllEpisodesNotFinished'),
          onConfirm: () => {
            setBatchMarkConfirmState(null)
            startTransition(async () => {
              try {
                await batchUpdateMediaFinishedAction(
                  episodes.map((episode) => ({
                    libraryItemId: libraryItem.id,
                    episodeId: episode.id,
                    isFinished: markState
                  }))
                )
                showToast(t('ToastBatchUpdateSuccess'), { type: 'success' })
              } catch (error) {
                console.error('Failed to batch mark episodes finished state', error)
                showToast(t('ToastBatchUpdateFailed'), { type: 'error' })
              }
            })
          }
        })
      }
    },
    [allEpisodesFinished, episodes, libraryItem.id, libraryItem.media.metadata.feedUrl, showToast, t]
  )

  const allSelectedEpisodesFinished = useMemo(() => {
    if (selectedEpisodes.size === 0) return false
    return Array.from(selectedEpisodes).every((episodeId) => {
      const itemProgress = getMediaItemProgress?.(episodeId)
      return itemProgress?.isFinished
    })
  }, [selectedEpisodes, getMediaItemProgress])

  const headerActions = useMemo(
    () => (
      <EpisodeTableHeaderActions
        isSelectionMode={isSelectionMode}
        selectedEpisodes={selectedEpisodes}
        allSelectedEpisodesFinished={allSelectedEpisodesFinished}
        libraryItemId={libraryItem.id}
        onClearSelection={handleClearSelection}
        onFindEpisodes={userIsAdminOrUp ? handleFindEpisodes : undefined}
        isFetchingRSSFeed={fetchingRSSFeed}
      />
    ),
    [isSelectionMode, selectedEpisodes, allSelectedEpisodesFinished, libraryItem.id, handleClearSelection, handleFindEpisodes, fetchingRSSFeed, userIsAdminOrUp]
  )

  const isFiltered = hasMounted && filteredEpisodes.length !== episodes.length
  const episodeCountLabel = hasMounted
    ? isFiltered
      ? `${filteredEpisodes.length} / ${episodes.length}`
      : episodes.length > 0
        ? String(episodes.length)
        : ''
    : ''
  const useCompactEpisodeCount = episodeCountLabel.length >= 8

  const headerNode = (
    <div className="mb-4 flex w-full items-center px-1 pt-1">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <p className="text-xl font-medium">{t('HeaderEpisodes')}</p>
        {episodeCountLabel && (
          <div
            className={mergeClasses(
              'bg-foreground/10 flex shrink-0 items-center justify-center rounded-full font-mono whitespace-nowrap',
              useCompactEpisodeCount ? 'h-5 px-2 text-xs' : isFiltered ? 'h-6 px-3 text-sm' : 'h-7 min-w-7 px-2 text-sm'
            )}
          >
            {episodeCountLabel}
          </div>
        )}
      </div>
      {headerActions && <div className="flex shrink-0 items-center gap-2">{headerActions}</div>}
    </div>
  )

  if (!hasMounted) {
    return (
      <div className="w-full">
        {headerNode}
        <div className="flex items-center justify-center py-8">
          <LoadingSpinner size="la-lg" />
        </div>
      </div>
    )
  }

  return (
    <div className="w-full">
      {headerNode}

      <div className="w-full">
        {/* Toolbar: Filter, Sort, Actions */}
        {episodes.length > 0 && (
          <EpisodeTableToolbar
            isSelectionMode={isSelectionMode}
            search={search}
            onSearchChange={setSearch}
            filterKey={filterKey}
            onFilterChange={setFilterKey}
            sortKey={sortKey}
            sortDesc={sortDesc}
            onSortChange={(key, desc) => {
              setSortKey(key)
              setSortDesc(desc)
            }}
            contextMenuItems={contextMenuItems}
            onContextMenuAction={handleContextMenuAction}
          />
        )}

        {/* Episodes list */}
        <div
          ref={listContainerRef}
          className="relative block"
          style={{ minHeight: filteredEpisodes.length === 0 ? `${EPISODE_ROW_HEIGHT_PX}px` : `${Math.max(totalHeight, EPISODE_ROW_HEIGHT_PX)}px` }}
        >
          {isSearching && (
            <div className="pointer-events-none absolute inset-0 z-50 bg-black/30">
              <div className="absolute top-0 flex h-44 w-full items-center justify-center">
                <LoadingSpinner size="la-lg" />
              </div>
            </div>
          )}

          {filteredEpisodes.length === 0 && !isSearching ? (
            <p className="text-foreground py-8 text-center text-lg">{t('MessageNoEpisodes')}</p>
          ) : (
            virtualItems.map(({ index: rowIndex, start }) => {
              const episode = filteredEpisodes[rowIndex]
              return (
                <div key={episode.id} className="absolute w-full" style={{ top: start }}>
                  <EpisodeRow
                    episode={episode}
                    libraryItem={libraryItem}
                    episodesInOrder={filteredEpisodes}
                    episodeIndex={rowIndex}
                    sortKey={sortKey}
                    isSelected={selectedEpisodes.has(episode.id)}
                    isSelectionMode={isSelectionMode}
                    dateFormat={dateFormat}
                    onView={handleViewEpisode}
                    onSelect={handleSelectEpisode}
                    onEdit={handleEditEpisode}
                    onMatch={handleMatchEpisode}
                    onRemove={handleRemoveEpisode}
                    onDownloadFile={handleDownloadFile}
                    onShowMoreInfo={handleShowMoreInfo}
                    rowIndex={rowIndex}
                  />
                </div>
              )
            })
          )}
        </div>
      </div>

      {viewedEpisode && viewedEpisodeNavCtx && <ViewEpisodeModal isOpen navCtx={viewedEpisodeNavCtx} onClose={handleCloseViewModal} />}
      {editedEpisode && editedEpisodeNavCtx && <EpisodeEditModal isOpen navCtx={editedEpisodeNavCtx} onClose={handleCloseEditModal} />}
      {matchedEpisode && matchedEpisodeNavCtx && <EpisodeMatchModal isOpen navCtx={matchedEpisodeNavCtx} onClose={handleCloseMatchModal} />}
      <AudioFileDataModal isOpen={!!audioFileToShow} audioFile={audioFileToShow} libraryItemId={libraryItem.id} onClose={closeMoreInfo} />
      {isEpisodeFeedModalOpen && (
        <EpisodeFeedModal
          isOpen
          onClose={() => {
            setIsEpisodeFeedModalOpen(false)
            setPodcastFeedEpisodes([])
          }}
          libraryItem={libraryItem}
          episodes={podcastFeedEpisodes}
          downloadQueue={episodeDownloadsQueued}
          episodesDownloading={episodesDownloading}
        />
      )}
      {batchMarkConfirmState && (
        <ConfirmDialog
          isOpen={batchMarkConfirmState.isOpen}
          message={batchMarkConfirmState.message}
          onClose={() => setBatchMarkConfirmState(null)}
          onConfirm={() => batchMarkConfirmState.onConfirm()}
        />
      )}
    </div>
  )
}
