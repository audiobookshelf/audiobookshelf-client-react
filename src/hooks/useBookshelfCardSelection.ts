'use client'

import { useBookshelfSelection } from '@/contexts/BookshelfSelectionContext'
import { getSelectionKey, orderedSelectionKeysFromSources, type SelectionKeySource } from '@/lib/selectedMediaItem'
import { isPlaylistItem, type ShelfNavigationEntity } from '@/lib/shelfNavigationEntity'
import type { LibraryItem, PodcastEpisode } from '@/types/api'
import { useCallback, useRef, type MouseEvent } from 'react'

export interface UseBookshelfCardSelectionOptions {
  scopeId: string
  enabled?: boolean
  isSelectable?: boolean
  /** When true, shelf entities use episode keys (homepage episode shelves). */
  selectEpisodes?: boolean
  /** Explicit ordered keys; overrides selectEpisodes / library-item default when set. */
  orderedSelectionKeys?: readonly string[]
}

function shelfEntitiesToSelectionSources(entities: readonly (ShelfNavigationEntity | null)[] | undefined, selectEpisodes: boolean): SelectionKeySource[] {
  if (!entities) return []
  const sources: SelectionKeySource[] = []
  for (const entity of entities) {
    if (!entity) continue
    if (isPlaylistItem(entity)) {
      if (entity.episode) {
        sources.push({ libraryItem: entity.libraryItem, episode: entity.episode })
      } else {
        sources.push({ libraryItem: entity.libraryItem })
      }
      continue
    }
    if ('mediaType' in entity) {
      const libraryItem = entity as LibraryItem
      if (libraryItem.collapsedSeries) continue
      if (selectEpisodes && libraryItem.recentEpisode) {
        sources.push({ libraryItem, episode: libraryItem.recentEpisode })
      } else if (!selectEpisodes) {
        sources.push({ libraryItem })
      }
    }
  }
  return sources
}

export function useBookshelfCardSelection(
  libraryItem: LibraryItem,
  shelfEntities: readonly (ShelfNavigationEntity | null)[] | undefined,
  episode: PodcastEpisode | undefined,
  options: UseBookshelfCardSelectionOptions
) {
  const { scopeId, enabled = true, isSelectable = true, selectEpisodes = false, orderedSelectionKeys } = options
  const { isSelectionMode, isSelected, isScopeActive, selectItem } = useBookshelfSelection()

  const shelfEntitiesRef = useRef(shelfEntities)
  const orderedSelectionKeysRef = useRef(orderedSelectionKeys)
  shelfEntitiesRef.current = shelfEntities
  orderedSelectionKeysRef.current = orderedSelectionKeys

  const selectionKey = getSelectionKey({ libraryItemId: libraryItem.id, episodeId: episode?.id })

  const scopeActive = isScopeActive(scopeId)
  const effectiveSelectionMode = isSelectionMode && scopeActive
  const selected = isSelected(selectionKey)

  const onSelect = useCallback(
    (event: MouseEvent) => {
      if (!enabled || !isSelectable) return

      if (!event.shiftKey) {
        selectItem(scopeId, {
          shiftKey: false,
          index: 0,
          orderedKeys: [selectionKey],
          orderedSources: [{ libraryItem, episode }],
          selectionKey,
          libraryItem,
          episode
        })
        return
      }

      const selectionSources = shelfEntitiesToSelectionSources(shelfEntitiesRef.current, selectEpisodes)
      const orderedKeys = orderedSelectionKeysRef.current ?? orderedSelectionKeysFromSources(selectionSources)
      const index = orderedKeys.indexOf(selectionKey)
      if (index < 0) return

      selectItem(scopeId, {
        shiftKey: true,
        index,
        orderedKeys,
        orderedSources: selectionSources,
        selectionKey,
        libraryItem,
        episode
      })
    },
    [enabled, isSelectable, selectEpisodes, selectionKey, selectItem, scopeId, libraryItem, episode]
  )

  if (!enabled || !isSelectable) {
    return {
      isSelectionMode: false,
      selected: false,
      onSelect: undefined,
      selectionKey
    }
  }

  return {
    isSelectionMode: effectiveSelectionMode,
    selected,
    onSelect,
    selectionKey
  }
}
