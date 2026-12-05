import type { SelectedMediaItem, SelectionKind } from '@/lib/selectedMediaItem'
import type { BookLibraryItem, BookMetadata, LibraryItem, PodcastLibraryItem, PodcastMetadata } from '@/types/api'

const BATCH_EDIT_SESSION_KEY = 'abs_batch_edit_session'

/** Upper bound on items opened in `/library/[library]/batch` (unvirtualized forms + book `batch/get` payload). */
export const MAX_BATCH_EDIT_ITEMS = 200

export interface BatchEditSession {
  libraryId: string
  selectionKind: SelectionKind
  items: readonly SelectedMediaItem[]
  returnPath: string
}

export function writeBatchEditSession(session: BatchEditSession): boolean {
  if (typeof window === 'undefined') return false
  if (session.items.length === 0 || session.items.length > MAX_BATCH_EDIT_ITEMS) return false
  try {
    sessionStorage.setItem(BATCH_EDIT_SESSION_KEY, JSON.stringify(session))
    return true
  } catch (error) {
    console.error('Failed to persist batch edit session', error)
    return false
  }
}

export function readBatchEditSession(): BatchEditSession | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = sessionStorage.getItem(BATCH_EDIT_SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as BatchEditSession
    if (!parsed.libraryId || !parsed.selectionKind || !Array.isArray(parsed.items) || parsed.items.length === 0 || parsed.items.length > MAX_BATCH_EDIT_ITEMS) {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

export function clearBatchEditSession(): void {
  if (typeof window === 'undefined') return
  try {
    sessionStorage.removeItem(BATCH_EDIT_SESSION_KEY)
  } catch {
    // Ignore storage access errors
  }
}

/** Deep-clone a library item so batch edit forms are isolated from fetched data. */
export function cloneLibraryItemForBatchEdit(libraryItem: LibraryItem): LibraryItem {
  const copy = { ...libraryItem } as BookLibraryItem | PodcastLibraryItem
  copy.media = { ...libraryItem.media }
  if (copy.media.tags) {
    copy.media.tags = [...copy.media.tags]
  }
  copy.media.metadata = { ...copy.media.metadata }

  if (libraryItem.mediaType === 'book') {
    const metadata = copy.media.metadata as BookMetadata
    if (Array.isArray(metadata.authors)) {
      metadata.authors = metadata.authors.map((au) => ({ ...au }))
    }
    if (Array.isArray(metadata.series)) {
      metadata.series = metadata.series.map((se) => ({ ...se }))
    }
    if (Array.isArray(metadata.narrators)) {
      metadata.narrators = [...metadata.narrators]
    }
    if (Array.isArray(metadata.genres)) {
      metadata.genres = [...metadata.genres]
    }
  } else {
    const metadata = copy.media.metadata as PodcastMetadata
    if (Array.isArray(metadata.genres)) {
      metadata.genres = [...metadata.genres]
    }
  }

  if (libraryItem.mediaType === 'podcast' && 'episodes' in copy.media && Array.isArray(copy.media.episodes)) {
    copy.media.episodes = copy.media.episodes.map((ep) => ({ ...ep }))
  }

  return copy
}
