import { getShelfEntityEpisode, getShelfEntityLibraryItem, getShelfEntityNavigationId, type ShelfNavigationEntity } from '@/lib/shelfNavigationEntity'
import { isPodcastLibraryItem, type PodcastEpisode, type PodcastLibraryItem } from '@/types/api'

export type EpisodeNavigationSlot = {
  episodeId: string
  libraryItemId: string
  /** The episode as the caller already has it; when set (with `libraryItem`), the modal shows it without fetching. */
  episode?: PodcastEpisode
  /** The podcast as the caller already has it (minified or expanded); the modal needs only its id and metadata. */
  libraryItem?: PodcastLibraryItem
}

export type EpisodeNavigationContext = {
  slots: EpisodeNavigationSlot[]
  initialIndex: number
}

function getShelfEntityEpisodeSlot(entity: ShelfNavigationEntity, episode: PodcastEpisode): EpisodeNavigationSlot {
  const libraryItem = getShelfEntityLibraryItem(entity)
  return {
    episodeId: episode.id,
    libraryItemId: getShelfEntityNavigationId(entity),
    episode,
    libraryItem: libraryItem && isPodcastLibraryItem(libraryItem) ? libraryItem : undefined
  }
}

/**
 * Prev/next episode scope for one shelf slot: contiguous non-null run around `entityIndex`,
 * filtered to episode-only entities within that run.
 */
function getShelfEpisodeNavigationContext(entities: (ShelfNavigationEntity | null)[], entityIndex: number): EpisodeNavigationContext | null {
  if (entityIndex < 0 || entityIndex >= entities.length) return null

  const at = entities[entityIndex]
  if (at === null) return null

  const atEpisode = getShelfEntityEpisode(at)
  if (!atEpisode?.id) return null

  let start = entityIndex
  while (start > 0 && entities[start - 1] !== null) {
    start--
  }

  let end = entityIndex
  while (end < entities.length - 1 && entities[end + 1] !== null) {
    end++
  }

  const slots: EpisodeNavigationSlot[] = []
  let initialIndex = -1

  for (let j = start; j <= end; j++) {
    const entity = entities[j]
    if (entity === null) continue
    const episode = getShelfEntityEpisode(entity)
    if (!episode?.id) continue
    if (j === entityIndex) {
      initialIndex = slots.length
    }
    slots.push(getShelfEntityEpisodeSlot(entity, episode))
  }

  if (initialIndex < 0 || slots.length === 0) return null

  return { slots, initialIndex }
}

export function getMediaCardEpisodeEditNavigationContext(
  episode: PodcastEpisode,
  libraryItem: PodcastLibraryItem,
  shelfEntities?: (ShelfNavigationEntity | null)[],
  entityIndex?: number
): EpisodeNavigationContext {
  if (shelfEntities !== undefined && entityIndex !== undefined) {
    const computed = getShelfEpisodeNavigationContext(shelfEntities, entityIndex)
    if (computed) return computed
  }
  return {
    slots: [{ episodeId: episode.id, libraryItemId: libraryItem.id, episode, libraryItem }],
    initialIndex: 0
  }
}

export function getPodcastEpisodeNavigationContext(
  libraryItem: PodcastLibraryItem,
  episodes: PodcastEpisode[],
  episodeId: string
): EpisodeNavigationContext | null {
  const slots = episodes.map((episode) => ({ episodeId: episode.id, libraryItemId: libraryItem.id, episode, libraryItem }))
  const initialIndex = slots.findIndex((slot) => slot.episodeId === episodeId)
  if (initialIndex < 0) return null
  return { slots, initialIndex }
}
