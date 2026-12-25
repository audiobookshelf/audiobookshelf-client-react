import type { PlayerQueueItem } from '@/contexts/MediaContext'
import { formatBookAuthorNames, getBookDuration, isPlayableBook } from '@/lib/book'
import { getEpisodeDuration, isPlayableEpisode } from '@/lib/episode'
import type { EpisodeNavigationContext, EpisodeNavigationSlot } from '@/lib/episodeEditNavigation'
import type { UserMediaProgress } from '@/lib/mediaProgress'
import type { LibraryItem, PodcastEpisode, PodcastLibraryItem, RecentPodcastEpisode } from '@/types/api'
import { isBookMedia, isBookMetadata, isPodcastLibraryItem } from '@/types/api'

/** Max items put in the player queue when playing from a list. */
export const MAX_PLAYER_QUEUE_ITEMS = 100

function pushQueueItem(queueItems: PlayerQueueItem[], item: PlayerQueueItem | null): boolean {
  if (!item) return false
  queueItems.push(item)
  return queueItems.length >= MAX_PLAYER_QUEUE_ITEMS
}

export function buildBookQueueItem(libraryItem: LibraryItem): PlayerQueueItem | null {
  if (!isPlayableBook(libraryItem)) return null

  const media = libraryItem.media
  if (!isBookMedia(media) || !isBookMetadata(media.metadata)) return null

  return {
    libraryItemId: libraryItem.id,
    libraryId: libraryItem.libraryId,
    episodeId: null,
    title: media.metadata.title ?? '',
    subtitle: formatBookAuthorNames(media),
    caption: '',
    duration: getBookDuration(media) || null,
    coverPath: media.coverPath ?? null
  }
}

export function buildEpisodeQueueItem(params: {
  libraryItem: Pick<LibraryItem, 'id' | 'libraryId' | 'isMissing' | 'isInvalid'>
  episode: PodcastEpisode
  podcastTitle: string
  coverPath?: string | null
  caption?: string
}): PlayerQueueItem | null {
  const { libraryItem, episode, podcastTitle, coverPath, caption = '' } = params

  if (!isPlayableEpisode(libraryItem, episode)) return null

  return {
    libraryItemId: libraryItem.id,
    libraryId: libraryItem.libraryId,
    episodeId: episode.id,
    episodeImageUrl: episode.episodeImageUrl,
    title: episode.title,
    subtitle: podcastTitle,
    caption,
    duration: getEpisodeDuration(episode) || null,
    coverPath: coverPath ?? null
  }
}

/**
 * Episode prev/next scope for the player queue modal, in queue order.
 * Slots in `streamLibraryItem` (the podcast playing now) carry the podcast, so the modal need not fetch it, and the episode when the
 * player has it (it keeps only the episode playing).
 */
export function getPlayerQueueEpisodeNavigationContext(
  queueItems: PlayerQueueItem[],
  item: PlayerQueueItem,
  streamLibraryItem?: LibraryItem | null
): EpisodeNavigationContext {
  const streamPodcast = streamLibraryItem && isPodcastLibraryItem(streamLibraryItem) ? streamLibraryItem : null
  const streamEpisodesById = new Map((streamPodcast?.media.episodes ?? []).map((episode) => [episode.id, episode]))

  const toSlot = (episodeId: string, libraryItemId: string): EpisodeNavigationSlot => {
    if (!streamPodcast || libraryItemId !== streamPodcast.id) return { episodeId, libraryItemId }
    return { episodeId, libraryItemId, episode: streamEpisodesById.get(episodeId), libraryItem: streamPodcast }
  }

  const slots = queueItems.filter((queueItem) => queueItem.episodeId).map((queueItem) => toSlot(queueItem.episodeId!, queueItem.libraryItemId))

  const initialIndex = slots.findIndex((slot) => slot.episodeId === item.episodeId && slot.libraryItemId === item.libraryItemId)
  if (initialIndex < 0) {
    return {
      slots: [toSlot(item.episodeId!, item.libraryItemId)],
      initialIndex: 0
    }
  }

  return { slots, initialIndex }
}

export function getQueueItemPlaybackStartTime(item: PlayerQueueItem, userMediaProgress: UserMediaProgress): number | undefined {
  const progress = userMediaProgress.getForLibraryItem(item.libraryItemId, item.episodeId ?? undefined)

  if (!progress || progress.isFinished) return undefined
  return progress.currentTime
}

/** Queue from clicked episode through the list, skipping finished except the clicked episode. */
export function buildPodcastEpisodesQueueFromIndex(
  episodes: PodcastEpisode[],
  libraryItem: PodcastLibraryItem,
  userMediaProgress: UserMediaProgress,
  startIndex: number,
  captionForEpisode?: (episode: PodcastEpisode) => string
): PlayerQueueItem[] {
  const queueItems: PlayerQueueItem[] = []
  const podcastTitle = libraryItem.media.metadata?.title ?? ''
  const coverPath = libraryItem.media.coverPath ?? null
  const clickedEpisodeId = episodes[startIndex]?.id

  for (let i = startIndex; i < episodes.length; i++) {
    const episode = episodes[i]
    const progress = userMediaProgress.getForLibraryItem(libraryItem.id, episode.id)
    if (progress?.isFinished && episode.id !== clickedEpisodeId) continue

    const queueItem = buildEpisodeQueueItem({
      libraryItem,
      episode,
      podcastTitle,
      coverPath,
      caption: captionForEpisode?.(episode) ?? ''
    })
    if (pushQueueItem(queueItems, queueItem)) break
  }

  return queueItems
}

/** Queue from clicked episode through newer items (lower indices), skipping finished. */
export function buildRecentEpisodesQueueFromIndex(
  episodes: RecentPodcastEpisode[],
  userMediaProgress: UserMediaProgress,
  startIndex: number,
  captionForEpisode?: (episode: RecentPodcastEpisode) => string
): PlayerQueueItem[] {
  const queueItems: PlayerQueueItem[] = []

  for (let i = startIndex; i >= 0; i--) {
    const episode = episodes[i]
    const progress = userMediaProgress.getForLibraryItem(episode.libraryItemId, episode.id)
    if (progress?.isFinished) continue

    const queueItem = buildEpisodeQueueItem({
      libraryItem: {
        id: episode.libraryItemId,
        libraryId: episode.libraryId,
        isMissing: false,
        isInvalid: false
      },
      episode,
      podcastTitle: episode.podcast.metadata?.title ?? '',
      coverPath: episode.podcast.coverPath ?? null,
      caption: captionForEpisode?.(episode) ?? ''
    })
    if (pushQueueItem(queueItems, queueItem)) break
  }

  return queueItems
}

/** Item-page Play: first unplayed episode in table order, with forward queue. */
export function getPodcastItemPagePlaybackParams(
  episodesInOrder: PodcastEpisode[],
  libraryItem: PodcastLibraryItem,
  userMediaProgress: UserMediaProgress,
  captionForEpisode?: (episode: PodcastEpisode) => string
): { episodeId: string; queueItems: PlayerQueueItem[] } | null {
  if (episodesInOrder.length === 0) return null

  let episodeIndex = episodesInOrder.findIndex((episode) => {
    const progress = userMediaProgress.getForLibraryItem(libraryItem.id, episode.id)
    return !progress || !progress.isFinished
  })
  if (episodeIndex < 0) episodeIndex = 0

  const episodeId = episodesInOrder[episodeIndex]?.id
  if (!episodeId) return null

  const queueItems = buildPodcastEpisodesQueueFromIndex(episodesInOrder, libraryItem, userMediaProgress, episodeIndex, captionForEpisode)

  return { episodeId, queueItems }
}
