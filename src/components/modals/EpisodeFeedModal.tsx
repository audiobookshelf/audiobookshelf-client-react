import { downloadPodcastEpisodesAction } from '@/app/actions/mediaActions'
import Modal from '@/components/modals/Modal'
import ModalFooter from '@/components/modals/ModalFooter'
import ModalOuterContent from '@/components/modals/ModalOuterContent'
import Btn from '@/components/ui/Btn'
import Checkbox from '@/components/ui/Checkbox'
import TextInput from '@/components/ui/TextInput'
import { useGlobalToast } from '@/contexts/ToastContext'
import { useListVirtualizer, type VirtualListItem } from '@/hooks/useListVirtualizer'
import { useShiftClickTextSelectionGuard } from '@/hooks/useShiftClickTextSelectionGuard'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { formatDuration } from '@/lib/formatDuration'
import { mergeClasses } from '@/lib/merge-classes'
import { applyShiftClickSelection } from '@/lib/shiftClickSelection'
import { bytesPretty } from '@/lib/string'
import { PodcastEpisodeDownload, PodcastLibraryItem, RssPodcastEpisode } from '@/types/api'
import { useFormatter } from 'next-intl'
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react'

export interface EpisodeFeedModalProps {
  isOpen: boolean
  onClose: () => void
  libraryItem: PodcastLibraryItem
  episodes: RssPodcastEpisode[]
  downloadQueue: PodcastEpisodeDownload[]
  episodesDownloading: PodcastEpisodeDownload[]
}

const ESTIMATED_FEED_EPISODE_ROW_HEIGHT = 110

const getCleanEpisodeUrl = (url: string) => {
  if (!url) return ''
  try {
    const parsed = new URL(url)
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (key !== 'id') parsed.searchParams.delete(key)
    }
    return parsed.toString()
  } catch {
    // Fallback for malformed URLs
    const splitUrl = url.split('?')
    if (!splitUrl[1]) return url
    const searchParams = new URLSearchParams(splitUrl[1])
    for (const p of Array.from(searchParams.keys())) {
      if (p !== 'id') searchParams.delete(p)
    }
    if (!searchParams.toString()) return splitUrl[0]
    return `${splitUrl[0]}?${searchParams.toString()}`
  }
}

type FeedEpisodeRowData = RssPodcastEpisode & {
  cleanUrl: string
  isDownloading: boolean
  isDownloaded: boolean
}

interface VirtualFeedEpisodeRowProps {
  virtualItem: VirtualListItem
  episode: FeedEpisodeRowData
  totalCount: number
  isSelected: boolean
  suppressTextSelection: boolean
  now: Date
  onMouseDown?: (event: React.MouseEvent) => void
  onSelect: (episode: FeedEpisodeRowData, isSelected: boolean, shiftKey?: boolean, rowIndex?: number) => void
  measureElement: (index: number, node: HTMLElement | null) => void
}

function VirtualFeedEpisodeRow({
  virtualItem,
  episode,
  totalCount,
  isSelected,
  suppressTextSelection,
  now,
  onMouseDown,
  onSelect,
  measureElement
}: VirtualFeedEpisodeRowProps) {
  const t = useTypeSafeTranslations()
  const format = useFormatter()
  const { index, start } = virtualItem
  const setRowRef = useCallback((node: HTMLDivElement | null) => measureElement(index, node), [index, measureElement])

  let bgClass = mergeClasses(index % 2 === 1 && 'bg-table-row-bg-even', 'hover:bg-table-row-bg-hover')
  let textClass = 'text-foreground'
  let subTextClass = 'text-foreground-muted'

  if (episode.isDownloaded || episode.isDownloading) {
    bgClass = 'bg-primary/40'
    textClass = 'text-disabled'
    subTextClass = 'text-disabled/70'
  } else if (isSelected) {
    bgClass = 'bg-success/10'
  }

  const publishedLabel = episode.publishedAt
    ? t('LabelPublished', { 0: format.relativeTime(new Date(episode.publishedAt), { now }) })
    : t('LabelUnknownPublishDate')

  return (
    <div
      ref={setRowRef}
      cy-id="episode-feed-row"
      className={mergeClasses(
        'border-border absolute top-0 left-0 flex w-full cursor-pointer items-center',
        index < totalCount - 1 && 'border-b',
        bgClass,
        suppressTextSelection && 'select-none'
      )}
      style={{ transform: `translateY(${start}px)` }}
      onMouseDown={(e) => {
        if (episode.isDownloaded || episode.isDownloading) return
        onMouseDown?.(e)
      }}
      onClick={(e) => {
        if (episode.isDownloaded || episode.isDownloading) return
        onSelect(episode, !isSelected, e.shiftKey, index)
      }}
    >
      <div className="flex w-12 flex-none items-center justify-center p-3 sm:w-16">
        {episode.isDownloaded ? (
          <span className="material-symbols text-success text-xl">download_done</span>
        ) : episode.isDownloading ? (
          <span className="material-symbols text-warning text-xl">download</span>
        ) : (
          <div onClick={(e) => e.stopPropagation()} className="flex items-center justify-center">
            <Checkbox value={isSelected} size="small" onChange={(checked, shiftKey) => onSelect(episode, checked, shiftKey, index)} />
          </div>
        )}
      </div>
      <div className="grow py-2 pr-4 sm:pr-8">
        <div className={`flex items-center gap-1 font-semibold ${textClass}`}>
          {(episode.season || episode.episode) && <div>#</div>}
          {episode.season && <div>{episode.season}x</div>}
          {episode.episode && <div>{episode.episode}</div>}
        </div>
        <div className={`mb-1 flex items-center gap-2 ${textClass}`}>
          <div className="wrap-break-word">{episode.title}</div>
          {episode.episodeType &&
            (episode.episodeType.toLowerCase() === 'trailer' || episode.episodeType.toLowerCase() === 'bonus' ? (
              <span className="bg-info rounded-full px-2 py-0.5 text-xs text-white capitalize">{episode.episodeType}</span>
            ) : null)}
        </div>
        {episode.subtitle && <p className={`mb-1 line-clamp-2 text-sm ${subTextClass}`}>{episode.subtitle}</p>}

        <div className={`mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 ${subTextClass}`}>
          <p className="w-40 text-xs">{publishedLabel}</p>
          {episode.durationSeconds != null && episode.durationSeconds > 0 && (
            <p className="min-w-28 text-xs">{t('LabelDurationWithValue', { 0: formatDuration(episode.durationSeconds, t) })}</p>
          )}
          {episode.enclosure?.length && !isNaN(Number(episode.enclosure.length)) && Number(episode.enclosure.length) > 0 && (
            <p className="text-xs">{t('LabelSizeWithValue', { 0: bytesPretty(Number(episode.enclosure.length)) })}</p>
          )}
        </div>
      </div>
    </div>
  )
}

export default function EpisodeFeedModal({ isOpen, onClose, libraryItem, episodes, downloadQueue, episodesDownloading }: EpisodeFeedModalProps) {
  const t = useTypeSafeTranslations()
  const { showToast } = useGlobalToast()
  const [isPending, startTransition] = useTransition()
  const relativeTimeNow = useMemo(() => new Date(), [])

  const [search, setSearch] = useState('')
  const [sortDescending, setSortDescending] = useState(true)
  const [selectedEpisodes, setSelectedEpisodes] = useState<Set<string>>(new Set())
  const [selectAll, setSelectAll] = useState(false)
  const lastSelectedEpisodeUrlRef = useRef<string | null>(null)
  const { onMouseDown: episodeRowMouseDown, suppressTextSelection } = useShiftClickTextSelectionGuard({
    enabled: true,
    selectionActive: selectedEpisodes.size > 0
  })

  const itemEpisodes = useMemo(() => libraryItem.media.episodes || [], [libraryItem.media.episodes])

  const { downloadedGuids, downloadedUrls } = useMemo(() => {
    const guids = new Set<string>()
    const urls = new Set<string>()

    itemEpisodes.forEach((episode) => {
      // Prefer guid match; fall back to URL (from enclosure or audioFile path)
      if (episode.guid) guids.add(episode.guid)
      if (episode.enclosure?.url) urls.add(getCleanEpisodeUrl(episode.enclosure.url))
      if (episode.audioFile?.metadata?.path) urls.add(getCleanEpisodeUrl(episode.audioFile.metadata.path))
    })
    return { downloadedGuids: guids, downloadedUrls: urls }
  }, [itemEpisodes])

  const { downloadingGuids, downloadingUrls } = useMemo(() => {
    const guids = new Set<string>()
    const urls = new Set<string>()

    for (const download of episodesDownloading) {
      if (download.guid) guids.add(download.guid)
      if (download.url) urls.add(getCleanEpisodeUrl(download.url))
    }
    for (const download of downloadQueue) {
      if (download.guid) guids.add(download.guid)
      if (download.url) urls.add(getCleanEpisodeUrl(download.url))
    }
    return { downloadingGuids: guids, downloadingUrls: urls }
  }, [episodesDownloading, downloadQueue])

  const baseEpisodes = useMemo(() => {
    return episodes
      .filter((ep) => ep.enclosure.url)
      .map((ep) => ({
        ...ep,
        cleanUrl: getCleanEpisodeUrl(ep.enclosure.url)
      }))
      .sort((a, b) => {
        const publishedAtA = a.publishedAt || 0
        const publishedAtB = b.publishedAt || 0
        if (sortDescending) {
          return publishedAtA < publishedAtB ? 1 : -1
        }
        return publishedAtA > publishedAtB ? 1 : -1
      })
  }, [episodes, sortDescending])

  const episodesCleaned = useMemo(() => {
    return baseEpisodes.map((ep) => ({
      ...ep,
      isDownloading: ep.guid ? downloadingGuids.has(ep.guid) : downloadingUrls.has(ep.cleanUrl),
      isDownloaded: (ep.guid ? downloadedGuids.has(ep.guid) : false) || downloadedUrls.has(ep.cleanUrl)
    }))
  }, [baseEpisodes, downloadingGuids, downloadingUrls, downloadedGuids, downloadedUrls])

  const episodesList = useMemo(() => {
    const s = search.toLowerCase().trim()
    if (!s) return episodesCleaned
    return episodesCleaned.filter((episode) => {
      return episode.title?.toLowerCase().includes(s) || episode.subtitle?.toLowerCase().includes(s)
    })
  }, [episodesCleaned, search])

  const episodeListKeys = useMemo(() => episodesList.map((episode) => episode.cleanUrl), [episodesList])

  const selectableEpisodeUrlSet = useMemo(() => {
    const set = new Set<string>()
    for (const episode of episodesList) {
      if (!episode.isDownloaded && !episode.isDownloading) {
        set.add(episode.cleanUrl)
      }
    }
    return set
  }, [episodesList])

  // Anchor is only meaningful while the episode is still visible in the filtered list.
  useEffect(() => {
    if (lastSelectedEpisodeUrlRef.current && !episodeListKeys.includes(lastSelectedEpisodeUrlRef.current)) {
      lastSelectedEpisodeUrlRef.current = null
    }
  }, [episodeListKeys])

  const allDownloaded = useMemo(() => {
    if (episodesCleaned.length === 0) return false
    return !episodesCleaned.some((episode) => !episode.isDownloaded)
  }, [episodesCleaned])

  const bytesToDownload = useMemo(() => {
    if (selectedEpisodes.size > 1) {
      return episodesCleaned.reduce((sum, ep) => (
        sum + (selectedEpisodes.has(ep.cleanUrl) ? Number(ep.enclosure.length) : 0)
      ), 0)
    } else {
      return 0
    }
  }, [selectedEpisodes])

  // Reset state when modal closes
  useEffect(() => {
    if (!isOpen) {
      setSearch('')
      setSortDescending(true)
      setSelectedEpisodes(new Set())
      setSelectAll(false)
      lastSelectedEpisodeUrlRef.current = null
    }
  }, [isOpen])

  // Sync selectAll checkbox with current selection state
  useEffect(() => {
    if (episodesList.length === 0) {
      setSelectAll(false)
      return
    }
    let allSelected = true
    for (const episode of episodesList) {
      if (!episode.isDownloaded && !episode.isDownloading && !selectedEpisodes.has(episode.cleanUrl)) {
        allSelected = false
        break
      }
    }
    setSelectAll(allSelected)
  }, [episodesList, selectedEpisodes])

  const toggleSelectAll = useCallback(
    (checked: boolean) => {
      setSelectAll(checked)
      lastSelectedEpisodeUrlRef.current = null
      setSelectedEpisodes((prev) => {
        const next = new Set(prev)
        for (const episode of episodesList) {
          if (!episode.isDownloaded && !episode.isDownloading) {
            if (checked) {
              next.add(episode.cleanUrl)
            } else {
              next.delete(episode.cleanUrl)
            }
          }
        }
        return next
      })
    },
    [episodesList]
  )

  const selectEpisode = useCallback(
    (episode: (typeof episodesList)[number], isSelected: boolean, shiftKey = false, rowIndex?: number) => {
      if (episode.isDownloaded || episode.isDownloading) return

      const index = rowIndex ?? episodesList.findIndex((e) => e.cleanUrl === episode.cleanUrl)
      if (index < 0) return

      let anchorUpdate: string | null = lastSelectedEpisodeUrlRef.current
      setSelectedEpisodes((prev) => {
        const { nextSelected, anchorKey } = applyShiftClickSelection({
          prevSelected: prev,
          clickedKey: episode.cleanUrl,
          clickedIndex: index,
          shiftKey,
          anchorKey: lastSelectedEpisodeUrlRef.current,
          orderedKeys: episodeListKeys,
          selectClicked: isSelected,
          isKeySelectable: (key) => selectableEpisodeUrlSet.has(key)
        })
        anchorUpdate = anchorKey
        return nextSelected
      })
      lastSelectedEpisodeUrlRef.current = anchorUpdate
    },
    [episodesList, episodeListKeys, selectableEpisodeUrlSet]
  )

  const handleSubmit = useCallback(
    (e?: React.FormEvent) => {
      e?.preventDefault()

      if (selectedEpisodes.size === 0) return

      const episodesToDownload = episodesCleaned.filter((ep) => selectedEpisodes.has(ep.cleanUrl))
      // Use TextEncoder for accurate byte count (handles non-ASCII characters)
      const payloadBytes = new TextEncoder().encode(JSON.stringify(episodesToDownload)).length
      const sizeInMb = payloadBytes / 1024 / 1024

      if (sizeInMb > 9.99) {
        showToast(t('ToastRequestTooLarge', { 0: sizeInMb.toFixed(2) }), { type: 'error' })
        return
      }

      startTransition(async () => {
        try {
          await downloadPodcastEpisodesAction(libraryItem.id, episodesToDownload)
          showToast(t('ToastStartedDownloadingEpisodes'), { type: 'success' })
          onClose()
        } catch (error: Error | unknown) {
          console.error('Failed to download episodes', error)
          const errorMessage = error instanceof Error ? error.message : ''
          showToast(errorMessage || t('ToastFailedToDownloadEpisodes'), { type: 'error' })
          setSelectedEpisodes(new Set())
          setSelectAll(false)
          lastSelectedEpisodeUrlRef.current = null
        }
      })
    },
    [selectedEpisodes, episodesCleaned, libraryItem.id, showToast, onClose, t]
  )

  const selectAllLabel = useMemo(() => {
    if (episodesList.length === episodesCleaned.length) {
      return t('LabelSelectAllEpisodes')
    }
    const episodesNotDownloaded = episodesList.filter((ep) => !ep.isDownloaded).length
    return t('LabelSelectEpisodesShowing', { 0: episodesNotDownloaded })
  }, [episodesList, episodesCleaned, t])

  const buttonText = useMemo(() => {
    if (selectedEpisodes.size === 0) return t('LabelNoEpisodesSelected')
    return t('LabelDownloadNEpisodes', { count: selectedEpisodes.size })
  }, [selectedEpisodes.size, t])

  const { virtualItems, totalHeight, listContainerRef, measureElement } = useListVirtualizer(episodesList.length, ESTIMATED_FEED_EPISODE_ROW_HEIGHT)

  if (!isOpen) return null

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      outerContent={<ModalOuterContent title={libraryItem.media.metadata.title}>{libraryItem.media.metadata.title}</ModalOuterContent>}
      style={{ maxWidth: 1200 }}
    >
      <div className="flex h-[80vh] min-h-[400px] flex-col px-4 sm:px-6">
        {episodesCleaned.length > 0 && (
          <div className="flex w-full shrink-0 gap-2 py-4">
            <form onSubmit={handleSubmit} className="flex grow">
              <TextInput
                value={search}
                onChange={setSearch}
                type="search"
                placeholder={t('PlaceholderSearchEpisode')}
                className="mr-2 grow text-sm md:text-base"
              />
            </form>
            <Btn className="px-4" onClick={() => setSortDescending(!sortDescending)}>
              <span className="pr-4">{t('LabelSortPubDate')}</span>
              <span className="absolute inset-y-0 right-0 flex items-center pr-2 text-yellow-400">
                <span className="material-symbols text-xl" aria-label={sortDescending ? t('LabelSortDescending') : t('LabelSortAscending')}>
                  {sortDescending ? 'expand_more' : 'expand_less'}
                </span>
              </span>
            </Btn>
          </div>
        )}

        <div className="w-full grow overflow-x-hidden overflow-y-auto">
          <div ref={listContainerRef} className="relative w-full" style={{ height: `${totalHeight}px` }}>
            {virtualItems.map((virtualItem) => {
              const episode = episodesList[virtualItem.index]
              return (
                <VirtualFeedEpisodeRow
                  key={episode.guid || episode.cleanUrl}
                  virtualItem={virtualItem}
                  episode={episode}
                  totalCount={episodesList.length}
                  isSelected={selectedEpisodes.has(episode.cleanUrl)}
                  suppressTextSelection={suppressTextSelection}
                  now={relativeTimeNow}
                  onMouseDown={episodeRowMouseDown}
                  onSelect={selectEpisode}
                  measureElement={measureElement}
                />
              )
            })}
          </div>
        </div>


        {allDownloaded ? (
          <ModalFooter start={<p className="text-success text-base">{t('LabelAllEpisodesDownloaded')}</p>} />
        ) : (
          <ModalFooter
            start={(
              <>
                {bytesToDownload ? (
                  <p style={ {flexGrow: 1} }>{t('LabelSizeToFetch', { 0: bytesPretty(bytesToDownload) })}</p>
                ) : null}
                <Checkbox value={selectAll} onChange={toggleSelectAll} label={selectAllLabel} labelClass="whitespace-nowrap" />
              </>
            )}
            primary={{
              label: buttonText,
              onClick: handleSubmit,
              disabled: selectedEpisodes.size === 0 || isPending,
              className: 'shrink-0 whitespace-nowrap'
            }}
          />
        )}
      </div>
    </Modal>
  )
}
