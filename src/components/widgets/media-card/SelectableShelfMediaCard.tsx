'use client'

import BookMediaCard from '@/components/widgets/media-card/BookMediaCard'
import PodcastEpisodeCard from '@/components/widgets/media-card/PodcastEpisodeCard'
import PodcastMediaCard from '@/components/widgets/media-card/PodcastMediaCard'
import { useUser } from '@/contexts/UserContext'
import { useBookshelfCardSelection } from '@/hooks/useBookshelfCardSelection'
import type { ShelfNavigationEntity } from '@/lib/shelfNavigationEntity'
import type { EReaderDevice, LibraryItem } from '@/types/api'
import { BookshelfView } from '@/types/api'

type SelectableShelfMediaCardType = 'book' | 'podcast' | 'episode'

interface SelectableShelfMediaCardProps {
  scopeId: string
  libraryItem: LibraryItem
  cardType: SelectableShelfMediaCardType
  bookshelfView: BookshelfView
  dateFormat: string
  timeFormat: string
  ereaderDevices: EReaderDevice[]
  showSubtitles: boolean
  shelfEntities: (ShelfNavigationEntity | null)[]
  entityIndex: number
  continueListeningShelf?: boolean
  continueSeriesShelf?: boolean
  selectionEnabled?: boolean
  onDeleteSuccess?: () => void
}

export default function SelectableShelfMediaCard({
  scopeId,
  libraryItem,
  cardType,
  bookshelfView,
  dateFormat,
  timeFormat,
  ereaderDevices,
  showSubtitles,
  shelfEntities,
  entityIndex,
  continueListeningShelf,
  continueSeriesShelf,
  selectionEnabled = true,
  onDeleteSuccess
}: SelectableShelfMediaCardProps) {
  const episode = cardType === 'episode' ? libraryItem.recentEpisode : undefined
  const { userMediaProgress } = useUser()
  const mediaProgress = episode
    ? userMediaProgress.getByMediaItemId(episode.id)
    : libraryItem.media?.id
      ? userMediaProgress.getByMediaItemId(libraryItem.media.id)
      : undefined
  const { isSelectionMode, selected, onSelect, selectionKey } = useBookshelfCardSelection(libraryItem, shelfEntities, episode, {
    scopeId,
    enabled: selectionEnabled,
    selectEpisodes: cardType === 'episode'
  })

  const sharedProps = {
    libraryItem,
    bookshelfView,
    dateFormat,
    timeFormat,
    ereaderDevices,
    showSubtitles,
    mediaProgress,
    shelfEntities,
    entityIndex,
    continueListeningShelf,
    isSelectionMode,
    selected,
    onSelect,
    selectionAnchorKey: selectionKey,
    onDeleteSuccess
  }

  if (cardType === 'episode') {
    return <PodcastEpisodeCard {...sharedProps} />
  }

  if (cardType === 'podcast') {
    return <PodcastMediaCard {...sharedProps} />
  }

  return <BookMediaCard {...sharedProps} continueSeriesShelf={continueSeriesShelf} />
}
