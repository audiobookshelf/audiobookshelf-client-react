'use client'

import { isBookLibraryItem, isPodcastLibraryItem, type LibraryFilterData, type LibraryItem } from '@/types/api'

/**
 * Filter encoding utilities for library filter values.
 * Matches the Vue implementation's $encode and $decode functions.
 */

/**
 * Encode a string to base64, handling Unicode characters properly.
 */
function utf8ToBase64(text: string): string {
  if (typeof window !== 'undefined') {
    // Browser: Use TextEncoder to get UTF-8 bytes, then convert to base64
    const encoder = new TextEncoder()
    const bytes = encoder.encode(text)
    const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('')
    return btoa(binary)
  }
  return Buffer.from(text, 'utf-8').toString('base64')
}

/**
 * Decode a base64 string to UTF-8, handling Unicode characters properly.
 */
function base64ToUtf8(base64: string): string {
  if (typeof window !== 'undefined') {
    // Browser: Decode base64 to binary, then use TextDecoder for UTF-8
    const binary = atob(base64)
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
    const decoder = new TextDecoder()
    return decoder.decode(bytes)
  }
  return Buffer.from(base64, 'base64').toString('utf-8')
}

/**
 * Encode a filter value for use in API queries.
 * Converts text to base64 then URL-encodes it.
 */
export function filterEncode(text: string): string {
  const base64 = utf8ToBase64(text)
  return encodeURIComponent(base64)
}

/**
 * Decode a filter value from API format.
 * URL-decodes then converts from base64.
 */
export function filterDecode(text: string): string {
  const decoded = decodeURIComponent(text)
  return base64ToUtf8(decoded)
}

/**
 * Add unique strings to an array and sort alphabetically.
 * Returns the original array reference when no items were added.
 */
function addUniqueStrings(
  existing: string[],
  newItems: string[] | undefined,
  sortFn: (a: string, b: string) => number = (a, b) => a.localeCompare(b)
): string[] {
  if (!newItems?.length) return existing
  const itemsToAdd = newItems.filter((item) => !existing.includes(item))
  if (itemsToAdd.length === 0) return existing
  return [...existing, ...itemsToAdd].sort(sortFn)
}

/**
 * Add unique objects by id to an array and sort by name.
 * Returns the original array reference when no items were added.
 */
function addUniqueById<T extends { id: string; name: string }>(existing: T[], newItems: T[] | undefined): T[] {
  if (!newItems?.length) return existing
  const existingIds = new Set(existing.map((item) => item.id))
  const itemsToAdd = newItems.filter((item) => !existingIds.has(item.id))
  if (itemsToAdd.length === 0) return existing
  return [...existing, ...itemsToAdd].sort((a, b) => (a.name || '').localeCompare(b.name || ''))
}

/**
 * Merge any new filter metadata from a library item into `prev`.
 * Returns `prev` unchanged when nothing new was added so React skips re-renders.
 */
export function mergeItemIntoFilterData(prev: LibraryFilterData, libraryItem: LibraryItem): LibraryFilterData {
  let { authors, series, genres, tags, narrators, publishers, languages, publishedDecades } = prev

  if (isBookLibraryItem(libraryItem)) {
    const { metadata, tags: itemTags } = libraryItem.media

    authors = addUniqueById(authors, metadata.authors)
    if (Array.isArray(metadata.series)) {
      series = addUniqueById(series, metadata.series)
    }

    genres = addUniqueStrings(genres, metadata.genres)
    tags = addUniqueStrings(tags, itemTags)
    narrators = addUniqueStrings(narrators, metadata.narrators)
    publishers = addUniqueStrings(publishers, metadata.publisher ? [metadata.publisher] : undefined)
    languages = addUniqueStrings(languages, metadata.language ? [metadata.language] : undefined)

    if (metadata.publishedYear && !isNaN(parseInt(metadata.publishedYear, 10))) {
      const year = parseInt(metadata.publishedYear, 10)
      const decade = (Math.floor(year / 10) * 10).toString()
      publishedDecades = addUniqueStrings(publishedDecades, [decade], (a, b) => parseInt(a, 10) - parseInt(b, 10))
    }
  } else if (isPodcastLibraryItem(libraryItem)) {
    const { metadata, tags: itemTags } = libraryItem.media

    genres = addUniqueStrings(genres, metadata.genres)
    tags = addUniqueStrings(tags, itemTags)
    languages = addUniqueStrings(languages, metadata.language ? [metadata.language] : undefined)
  }

  if (
    authors === prev.authors &&
    series === prev.series &&
    genres === prev.genres &&
    tags === prev.tags &&
    narrators === prev.narrators &&
    publishers === prev.publishers &&
    languages === prev.languages &&
    publishedDecades === prev.publishedDecades
  ) {
    return prev
  }

  return {
    ...prev,
    authors,
    series,
    genres,
    tags,
    narrators,
    publishers,
    languages,
    publishedDecades
  }
}
