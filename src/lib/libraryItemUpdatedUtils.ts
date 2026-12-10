import { prunePersonalizedShelves } from '@/lib/personalizedShelfUtils'
import type { EpisodeAddedPayload, EpisodesRemovedPayload, EpisodesUpdatedPayload, LibraryItem, PersonalizedShelf, PlaylistItem, Series } from '@/types/api'
import { isBookLibraryItem, isPersonalizedSeriesRef, isPodcastMedia } from '@/types/api'

function resolveRecentEpisodeAfterUpdate(existing: LibraryItem, updated: LibraryItem) {
  const recentEpisode = existing.recentEpisode
  if (!recentEpisode) return undefined

  if (!isPodcastMedia(updated.media)) return recentEpisode

  const episodes = updated.media.episodes
  // Minified updates omit `episodes`; keep the existing episode card instead of treating it as deleted.
  if (episodes === undefined) return recentEpisode
  // Ignore updates generated before this episode was added (e.g. lagging socket events during bulk downloads).
  if (recentEpisode.addedAt && updated.updatedAt < recentEpisode.addedAt) return recentEpisode
  if (!episodes.some((episode) => episode.id === recentEpisode.id)) return undefined

  return recentEpisode
}

function preserveShelfSeriesRef(existing: LibraryItem, updated: LibraryItem): LibraryItem {
  if (!isBookLibraryItem(existing) || !isBookLibraryItem(updated)) return updated
  const existingSeries = existing.media.metadata.series
  if (!existingSeries || !isPersonalizedSeriesRef(existingSeries)) return updated

  return {
    ...updated,
    media: {
      ...updated.media,
      metadata: {
        ...updated.media.metadata,
        series: existingSeries
      }
    }
  }
}

function mergePodcastMediaUpdate(existing: LibraryItem, updated: LibraryItem): LibraryItem {
  if (!isPodcastMedia(existing.media) || !isPodcastMedia(updated.media)) return updated

  if (existing.media.episodes !== undefined) {
    // Expanded podcast items (e.g. the item page) keep their episodes when a minified update omits them.
    // v3 sockets send minified `item_updated` payloads for episode downloads; `episode_added` / `episodes_removed` / `episodes_updated` update the episodes.
    if (updated.media.episodes !== undefined) return updated
    return { ...updated, media: { ...updated.media, episodes: existing.media.episodes } }
  }

  // Minified podcast items (e.g. Home/Search shelves) carry `numEpisodes` without `episodes`.
  // Keep them minified when merging an expanded socket `item_updated` payload so cards keep
  // their episode count badge and do not retain the full episodes array.
  const { episodes, ...restMedia } = updated.media
  return {
    ...updated,
    media: {
      ...restMedia,
      numEpisodes: updated.media.numEpisodes ?? episodes?.length ?? existing.media.numEpisodes
    }
  }
}

function mergeLibraryFilesUpdate(existing: LibraryItem, updated: LibraryItem): LibraryItem {
  if (existing.libraryFiles !== undefined) {
    // Expanded items keep their libraryFiles when a minified update omits them (see mergePodcastMediaUpdate)
    if (updated.libraryFiles !== undefined) return updated
    return { ...updated, libraryFiles: existing.libraryFiles }
  }

  // Minified items stay minified when merging an expanded update
  if (updated.libraryFiles === undefined) return updated
  const { libraryFiles, ...rest } = updated
  return {
    ...rest,
    numFiles: updated.numFiles ?? libraryFiles.length
  }
}

/** Preserve client-only fields when merging a socket `item_updated` payload. */
export function mergeLibraryItemUpdate(existing: LibraryItem, updated: LibraryItem): LibraryItem {
  if (updated.updatedAt < existing.updatedAt) return existing

  let merged: LibraryItem = {
    ...updated,
    rssFeed: existing.rssFeed,
    mediaItemShare: existing.mediaItemShare,
    numEpisodesIncomplete: updated.numEpisodesIncomplete ?? existing.numEpisodesIncomplete,
    recentEpisode: resolveRecentEpisodeAfterUpdate(existing, updated)
  }
  merged = mergeLibraryFilesUpdate(existing, merged)
  merged = mergePodcastMediaUpdate(existing, merged)
  return preserveShelfSeriesRef(existing, merged)
}

/**
 * Adds the episode and its library file from a v3 `episode_added` payload to an expanded podcast item.
 * Minified items (no `episodes` / `libraryFiles`) and episodes or files already present are left unchanged.
 */
export function applyEpisodeAddedToLibraryItem(item: LibraryItem, payload: EpisodeAddedPayload): LibraryItem {
  if (item.id !== payload.libraryItemId || !isPodcastMedia(item.media)) return item
  // Strip the socket-only fields so the stored episode has the same shape as the others
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { libraryId, libraryFile, ...episode } = payload

  let next = item
  const episodes = item.media.episodes
  if (episodes && !episodes.some((e) => e.id === episode.id)) {
    next = { ...next, media: { ...item.media, episodes: [...episodes, episode] } }
  }
  const libraryFiles = item.libraryFiles
  if (libraryFiles && !libraryFiles.some((lf) => lf.ino === libraryFile.ino)) {
    next = { ...next, libraryFiles: [...libraryFiles, libraryFile] }
  }
  return next
}

/**
 * Removes the episodes and their library files named by a v3 `episodes_removed` payload from an expanded podcast item.
 * Minified items and items without those episodes or files are left unchanged.
 */
export function applyEpisodesRemovedToLibraryItem(item: LibraryItem, payload: EpisodesRemovedPayload): LibraryItem {
  if (item.id !== payload.libraryItemId || !isPodcastMedia(item.media)) return item
  const removedEpisodeIds = new Set(payload.episodes.map((e) => e.id))
  const removedInos = new Set(payload.episodes.flatMap((e) => (e.libraryFileIno ? [e.libraryFileIno] : [])))

  let next = item
  const episodes = item.media.episodes
  if (episodes?.some((e) => removedEpisodeIds.has(e.id))) {
    next = { ...next, media: { ...item.media, episodes: episodes.filter((e) => !removedEpisodeIds.has(e.id)) } }
  }
  const libraryFiles = item.libraryFiles
  if (libraryFiles?.some((lf) => removedInos.has(lf.ino))) {
    next = { ...next, libraryFiles: libraryFiles.filter((lf) => !removedInos.has(lf.ino)) }
  }
  return next
}

/**
 * Replaces the episodes named by a v3 `episodes_updated` payload in an expanded podcast item.
 * Minified items and items without those episodes are left unchanged.
 */
export function applyEpisodesUpdatedToLibraryItem(item: LibraryItem, payload: EpisodesUpdatedPayload): LibraryItem {
  if (item.id !== payload.libraryItemId || !isPodcastMedia(item.media)) return item
  const episodes = item.media.episodes
  if (!episodes) return item
  const updatedById = new Map(payload.episodes.map((e) => [e.id, e]))
  if (!episodes.some((e) => updatedById.has(e.id))) return item

  return { ...item, media: { ...item.media, episodes: episodes.map((e) => updatedById.get(e.id) ?? e) } }
}

export function applyLibraryItemUpdateToList(items: LibraryItem[], updatedItem: LibraryItem): LibraryItem[] {
  let changed = false
  const nextItems = items.map((item) => {
    if (item.id !== updatedItem.id) return item
    const merged = mergeLibraryItemUpdate(item, updatedItem)
    if (merged === item) return item
    changed = true
    return merged
  })
  return changed ? nextItems : items
}

export function applyLibraryItemUpdateToPlaylistItems(items: PlaylistItem[], updatedItem: LibraryItem): PlaylistItem[] {
  let changed = false
  const nextItems = items.map((item) => {
    if (item.libraryItemId !== updatedItem.id) return item
    const merged = mergeLibraryItemUpdate(item.libraryItem, updatedItem)
    if (merged === item.libraryItem) return item
    changed = true
    return {
      ...item,
      libraryItem: merged
    }
  })
  return changed ? nextItems : items
}

export function applyLibraryItemUpdateToShelves(shelves: PersonalizedShelf[], updatedItem: LibraryItem): PersonalizedShelf[] {
  let changed = false
  const nextShelves = shelves.map((shelf) => {
    if (shelf.type === 'book' || shelf.type === 'podcast' || shelf.type === 'episode') {
      let entityChanged = false
      const nextEntities = (shelf.entities as LibraryItem[]).flatMap((entity) => {
        if (entity.id !== updatedItem.id) return [entity]
        const merged = mergeLibraryItemUpdate(entity, updatedItem)
        if (merged === entity) return [entity]
        entityChanged = true
        if (shelf.type === 'episode' && !merged.recentEpisode) return []
        return [merged]
      })
      if (!entityChanged) return shelf
      changed = true
      return { ...shelf, entities: nextEntities }
    }

    if (shelf.type === 'series') {
      let entityChanged = false
      const nextEntities = (shelf.entities as Series[]).map((series) => {
        const books = series.books
        if (!books?.some((book) => book.id === updatedItem.id)) return series

        let bookChanged = false
        const nextBooks = books.map((book) => {
          if (book.id !== updatedItem.id) return book
          const merged = mergeLibraryItemUpdate(book, updatedItem)
          if (merged === book) return book
          bookChanged = true
          return merged
        })
        if (!bookChanged) return series
        entityChanged = true
        return { ...series, books: nextBooks }
      })
      if (!entityChanged) return shelf
      changed = true
      return { ...shelf, entities: nextEntities }
    }

    return shelf
  })

  return changed ? prunePersonalizedShelves(nextShelves) : shelves
}
