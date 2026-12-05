import { batchGetLibraryItemsAction, getExpandedLibraryItemAction, getPodcastEpisodeAction } from '@/app/actions/mediaActions'
import type { PlayerQueueItem } from '@/contexts/MediaContext'
import { buildBookQueueItem, buildEpisodeQueueItem } from '@/lib/playerQueue'
import type { SelectedMediaItem } from '@/lib/selectedMediaItem'
import type { LibraryItem, PodcastEpisode } from '@/types/api'
import { isPodcastMedia } from '@/types/api'

/** Upper bound on items queued via Play Selected (book `batch/get` payload + unvirtualized `QueueItemsModal`). */
export const MAX_BATCH_PLAY_ITEMS = 200

export interface SelectionPlayPayload {
  libraryItem: LibraryItem
  episodeId: string | null
  queueItems: PlayerQueueItem[]
}

export async function buildSelectedBooksPlayPayload(
  selectedItems: readonly SelectedMediaItem[],
  uniqueLibraryItemIds: string[]
): Promise<SelectionPlayPayload> {
  const response = await batchGetLibraryItemsAction(uniqueLibraryItemIds)
  const itemMap = new Map(response.libraryItems.map((item) => [item.id, item]))
  const queueItems: PlayerQueueItem[] = []

  for (const selected of selectedItems) {
    const libraryItem = itemMap.get(selected.libraryItemId)
    if (!libraryItem) continue
    const queueItem = buildBookQueueItem(libraryItem)
    if (queueItem) queueItems.push(queueItem)
  }

  if (!queueItems.length) {
    throw new Error('No playable books in selection')
  }

  const firstLibraryItem = itemMap.get(queueItems[0].libraryItemId)
  if (!firstLibraryItem) {
    throw new Error('No playable books in selection')
  }

  return {
    libraryItem: firstLibraryItem,
    episodeId: null,
    queueItems
  }
}

export async function buildSelectedEpisodesPlayPayload(selectedItems: readonly SelectedMediaItem[]): Promise<SelectionPlayPayload> {
  const podcastCache = new Map<string, { libraryItem: LibraryItem; episodesById: Map<string, PodcastEpisode> }>()
  const queueItems: PlayerQueueItem[] = []

  for (const selected of selectedItems) {
    if (!selected.episodeId) continue

    let cached = podcastCache.get(selected.libraryItemId)
    if (!cached) {
      const libraryItem = await getExpandedLibraryItemAction(selected.libraryItemId)
      const episodes = isPodcastMedia(libraryItem.media) ? (libraryItem.media.episodes ?? []) : []
      cached = {
        libraryItem,
        episodesById: new Map(episodes.map((ep) => [ep.id, ep]))
      }
      podcastCache.set(selected.libraryItemId, cached)
    }

    const { libraryItem, episodesById } = cached
    const episode = episodesById.get(selected.episodeId) ?? (await getPodcastEpisodeAction(selected.libraryItemId, selected.episodeId))
    const podcastMedia = isPodcastMedia(libraryItem.media) ? libraryItem.media : null
    const queueItem = buildEpisodeQueueItem({
      libraryItem,
      episode,
      podcastTitle: podcastMedia?.metadata?.title ?? '',
      coverPath: podcastMedia?.coverPath ?? null
    })
    if (queueItem) queueItems.push(queueItem)
  }

  const firstQueueItem = queueItems[0]
  const firstCached = firstQueueItem ? podcastCache.get(firstQueueItem.libraryItemId) : undefined
  if (!firstQueueItem?.episodeId || !firstCached) {
    throw new Error('No playable episodes in selection')
  }

  return {
    libraryItem: firstCached.libraryItem,
    episodeId: firstQueueItem.episodeId,
    queueItems
  }
}
