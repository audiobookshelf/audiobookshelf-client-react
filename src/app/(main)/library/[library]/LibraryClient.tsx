'use client'

import { fetchLibraryPersonalizedAction } from '@/app/actions/libraryActions'
import BookShelfRow from '@/components/widgets/BookShelfRow'
import ItemSlider from '@/components/widgets/ItemSlider'
import { AuthorCard } from '@/components/widgets/media-card/AuthorCard'
import SelectableShelfMediaCard from '@/components/widgets/media-card/SelectableShelfMediaCard'
import { SeriesCard } from '@/components/widgets/media-card/SeriesCard'
import { useCardSize } from '@/contexts/CardSizeContext'
import { useLibrary } from '@/contexts/LibraryContext'
import { useSocketEvent } from '@/contexts/SocketContext'
import { useUser } from '@/contexts/UserContext'
import { useLibraryItemUpdated } from '@/hooks/useLibraryItemUpdated'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { applyLibraryItemUpdateToShelves } from '@/lib/libraryItemUpdatedUtils'
import type { UserMediaProgress } from '@/lib/mediaProgress'
import {
  applyAuthorAddedToNewestAuthorsShelf,
  applyAuthorRemovalToShelves,
  applyAuthorUpdateToShelves,
  applyEpisodeRemovalFromShelves,
  applyLibraryItemRemovalToShelves,
  applyLibraryItemsAddedToRecentlyAddedShelf,
  prunePersonalizedShelves
} from '@/lib/personalizedShelfUtils'
import {
  Author,
  AuthorRemovedPayload,
  AuthorsNumBooksUpdatedPayload,
  BookMetadata,
  BookshelfView,
  EpisodeAddedPayload,
  LibraryItem,
  LibraryItemRemovedPayload,
  MediaItemShare,
  PersonalizedShelf,
  PersonalizedShelfType,
  RssFeed,
  Series,
  isPersonalizedSeriesRef
} from '@/types/api'
import type { TranslationKey } from '@/types/translations'
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { requestScanLibrary } from '../../settings/libraries/actions'
import LibraryEmptyState from './LibraryEmptyState'

interface LibraryClientProps {
  personalized: PersonalizedShelf[]
  libraryItemCount: number
}

const CONTINUE_SHELF_IDS = ['continue-listening', 'continue-reading']
/** Delay before running a shelf refetch so rapid socket bursts coalesce into one request. */
const REFETCH_QUIET_MS = 300
/** Minimum cooldown after a shelf refetch completes before another refetch runs. */
const REFETCH_COOLDOWN_MS = 3000

/**
 * On user updated socket event, update shelves for continue listening and continue series
 */
function applyUserUpdatedToShelves(
  shelves: PersonalizedShelf[],
  userMediaProgress: UserMediaProgress,
  seriesHideFromContinueListening: string[]
): PersonalizedShelf[] {
  let changed = false
  let nextShelves = shelves

  if (seriesHideFromContinueListening.length) {
    const seriesIds = seriesHideFromContinueListening
    nextShelves = nextShelves.map((shelf) => {
      if (shelf.type !== 'book' || shelf.id !== 'continue-series') return shelf

      const nextEntities = (shelf.entities as LibraryItem[]).filter((entity) => {
        if (entity.mediaType !== 'book') return true
        const { series } = entity.media.metadata as BookMetadata
        const seriesId = series && isPersonalizedSeriesRef(series) ? series.id : null
        return !seriesId || !seriesIds.includes(seriesId)
      })

      if (nextEntities.length === shelf.entities.length) return shelf
      changed = true
      return { ...shelf, entities: nextEntities }
    })
  }

  nextShelves = nextShelves.map((shelf) => {
    if (!CONTINUE_SHELF_IDS.includes(shelf.id)) return shelf

    if (shelf.type === 'book' || shelf.type === 'podcast') {
      const nextEntities = (shelf.entities as LibraryItem[]).filter((entity) => !userMediaProgress.getForLibraryItem(entity.id)?.hideFromContinueListening)
      if (nextEntities.length === shelf.entities.length) return shelf
      changed = true
      return { ...shelf, entities: nextEntities }
    }

    if (shelf.type === 'episode') {
      const nextEntities = (shelf.entities as LibraryItem[]).filter((entity) => {
        if (!entity.recentEpisode) return true
        return !userMediaProgress.getForLibraryItem(entity.id, entity.recentEpisode.id)?.hideFromContinueListening
      })
      if (nextEntities.length === shelf.entities.length) return shelf
      changed = true
      return { ...shelf, entities: nextEntities }
    }

    return shelf
  })

  return changed ? prunePersonalizedShelves(nextShelves) : shelves
}

export default function LibraryClient({ personalized, libraryItemCount: libraryItemCountProp }: LibraryClientProps) {
  const t = useTypeSafeTranslations()
  const [, startScanTransition] = useTransition()
  const { sizeMultiplier } = useCardSize()
  const { user, userMediaProgress, serverSettings, ereaderDevices, userIsAdminOrUp } = useUser()
  const { library, showSubtitles, updateSetting, setContextMenuItems, setContextMenuActionHandler, homeBookshelfView } = useLibrary()

  const [shelves, setShelves] = useState(personalized)
  const [libraryItemCount, setLibraryItemCount] = useState(libraryItemCountProp)

  const visibleShelves = useMemo(() => prunePersonalizedShelves(shelves), [shelves])

  useEffect(() => {
    setShelves(personalized)
  }, [personalized])

  useEffect(() => {
    setLibraryItemCount(libraryItemCountProp)
  }, [libraryItemCountProp])

  /**
   * Updates entities within shelves of matching types.
   * Only triggers a re-render if the updater returns a new reference for at least one entity.
   * @param shelfTypes - Shelf types to apply the update to.
   * @param updater - Called for each entity; must return the same reference if unchanged.
   */
  const updateShelfEntities = useCallback(
    (shelfTypes: PersonalizedShelfType[], updater: (entity: LibraryItem | Series | Author) => LibraryItem | Series | Author) => {
      setShelves((prev) => {
        let shelvesChanged = false
        const nextShelves = prev.map((shelf) => {
          if (!shelfTypes.includes(shelf.type)) return shelf

          let changed = false
          const nextEntities = (shelf.entities as (LibraryItem | Series | Author)[]).map((entity) => {
            const next = updater(entity)
            if (next !== entity) changed = true
            return next
          })

          if (!changed) return shelf
          shelvesChanged = true
          return { ...shelf, entities: nextEntities } as PersonalizedShelf
        })
        return shelvesChanged ? nextShelves : prev
      })
    },
    []
  )

  // Shares only apply to book libraries
  const handleShareOpen = useCallback(
    (mediaItemShare: MediaItemShare) => {
      if (library.mediaType !== 'book') return

      updateShelfEntities(['book'], (entity) => {
        const li = entity as LibraryItem
        if (li.media?.id !== mediaItemShare.mediaItemId) return entity
        return { ...li, mediaItemShare }
      })
    },
    [library.mediaType, updateShelfEntities]
  )

  const handleShareClosed = useCallback(
    (mediaItemShare: MediaItemShare) => {
      if (library.mediaType !== 'book') return

      updateShelfEntities(['book'], (entity) => {
        const li = entity as LibraryItem
        if (li.media?.id !== mediaItemShare.mediaItemId) return entity
        return { ...li, mediaItemShare: undefined }
      })
    },
    [library.mediaType, updateShelfEntities]
  )

  // RSS feeds on home shelves are relevant for books and series
  const handleRssFeedOpen = useCallback(
    (rssFeed: RssFeed) => {
      if (library.mediaType !== 'book') return

      const shelfTypes: PersonalizedShelfType[] = rssFeed.entityType === 'libraryItem' ? ['book'] : rssFeed.entityType === 'series' ? ['series'] : []

      updateShelfEntities(shelfTypes, (entity) => {
        if (entity.id !== rssFeed.entityId) return entity
        return { ...entity, rssFeed }
      })
    },
    [library.mediaType, updateShelfEntities]
  )

  const handleRssFeedClosed = useCallback(
    (rssFeed: RssFeed) => {
      if (library.mediaType !== 'book') return

      const shelfTypes: PersonalizedShelfType[] = rssFeed.entityType === 'libraryItem' ? ['book'] : rssFeed.entityType === 'series' ? ['series'] : []

      updateShelfEntities(shelfTypes, (entity) => {
        if (entity.id !== rssFeed.entityId) return entity
        return { ...entity, rssFeed: undefined }
      })
    },
    [library.mediaType, updateShelfEntities]
  )

  const handleItemUpdated = useCallback((updatedItem: LibraryItem) => {
    setShelves((prev) => applyLibraryItemUpdateToShelves(prev, updatedItem))
  }, [])

  const shelvesRef = useRef(shelves)
  shelvesRef.current = shelves

  const isMountedRef = useRef(true)
  const refetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const refetchInFlightRef = useRef(false)
  const refetchPendingRef = useRef(false)
  const lastRefetchFinishedAtRef = useRef(0)
  const refetchGenerationRef = useRef(0)

  const getNextRefetchDelayMs = useCallback(() => {
    if (lastRefetchFinishedAtRef.current === 0) return REFETCH_QUIET_MS
    const elapsed = Date.now() - lastRefetchFinishedAtRef.current
    const remainingCooldown = Math.max(0, REFETCH_COOLDOWN_MS - elapsed)
    return Math.max(REFETCH_QUIET_MS, remainingCooldown)
  }, [])

  const scheduleRefetchTimerRef = useRef<() => void>(() => {})

  const runRefetchPersonalizedShelves = useCallback(() => {
    if (refetchInFlightRef.current || !refetchPendingRef.current) return
    refetchPendingRef.current = false
    refetchInFlightRef.current = true
    const generation = refetchGenerationRef.current

    void fetchLibraryPersonalizedAction(library.id)
      .then((nextShelves) => {
        if (!isMountedRef.current || refetchGenerationRef.current !== generation) return
        setShelves(nextShelves)
      })
      .catch((error) => {
        if (!isMountedRef.current || refetchGenerationRef.current !== generation) return
        console.error('Failed to fetch personalized shelves', error)
      })
      .finally(() => {
        if (refetchGenerationRef.current !== generation) return
        refetchInFlightRef.current = false
        lastRefetchFinishedAtRef.current = Date.now()
        if (!isMountedRef.current) return
        if (refetchPendingRef.current && !refetchTimerRef.current) {
          scheduleRefetchTimerRef.current()
        }
      })
  }, [library.id])

  const scheduleRefetchTimer = useCallback(() => {
    if (refetchTimerRef.current) return
    refetchTimerRef.current = setTimeout(() => {
      refetchTimerRef.current = null
      runRefetchPersonalizedShelves()
    }, getNextRefetchDelayMs())
  }, [getNextRefetchDelayMs, runRefetchPersonalizedShelves])
  scheduleRefetchTimerRef.current = scheduleRefetchTimer

  const refetchPersonalizedShelves = useCallback(() => {
    refetchPendingRef.current = true
    if (refetchInFlightRef.current) return
    scheduleRefetchTimer()
  }, [scheduleRefetchTimer])

  useEffect(() => {
    isMountedRef.current = true
    lastRefetchFinishedAtRef.current = 0
    return () => {
      isMountedRef.current = false
      refetchGenerationRef.current += 1
      if (refetchTimerRef.current) {
        clearTimeout(refetchTimerRef.current)
        refetchTimerRef.current = null
      }
      refetchPendingRef.current = false
      refetchInFlightRef.current = false
    }
  }, [library.id])

  const handleItemRemoved = useCallback(
    (payload: LibraryItemRemovedPayload) => {
      if (payload.libraryId !== library.id) return
      setShelves((prev) => applyLibraryItemRemovalToShelves(prev, payload.id))
      setLibraryItemCount((prev) => Math.max(0, prev - 1))
    },
    [library.id]
  )

  const handleEpisodeDeleted = useCallback((libraryItemId: string, episodeId: string) => {
    setShelves((prev) => applyEpisodeRemovalFromShelves(prev, libraryItemId, episodeId))
  }, [])

  const handleItemAdded = useCallback(
    (libraryItem: LibraryItem) => {
      if (libraryItem.libraryId !== library.id) return
      setLibraryItemCount((prev) => prev + 1)
      refetchPersonalizedShelves()
    },
    [library.id, refetchPersonalizedShelves]
  )

  const handleItemsAdded = useCallback(
    (libraryItems: LibraryItem[]) => {
      const itemsInLibrary = libraryItems.filter((item) => item.libraryId === library.id)
      if (itemsInLibrary.length === 0) return

      setLibraryItemCount((prev) => prev + itemsInLibrary.length)

      // First items added to an empty library — refetch full personalized shelves
      if (prunePersonalizedShelves(shelvesRef.current).length === 0) {
        refetchPersonalizedShelves()
        return
      }

      setShelves((prev) => applyLibraryItemsAddedToRecentlyAddedShelf(prev, itemsInLibrary))
    },
    [library.id, refetchPersonalizedShelves]
  )

  const handleEpisodeAdded = useCallback(
    (payload: EpisodeAddedPayload) => {
      if (payload.libraryItem?.libraryId !== library.id) return
      refetchPersonalizedShelves()
    },
    [library.id, refetchPersonalizedShelves]
  )

  const handleAuthorUpdated = useCallback(
    (author: Author) => {
      if (author.libraryId !== undefined && author.libraryId !== library.id) return
      setShelves((prev) => applyAuthorUpdateToShelves(prev, author))
    },
    [library.id]
  )

  const handleAuthorsNumBooksUpdated = useCallback(
    (payload: AuthorsNumBooksUpdatedPayload) => {
      if (payload.libraryId !== library.id || payload.authors.length === 0) return
      setShelves((prev) => {
        let next = prev
        for (const author of payload.authors) {
          next = applyAuthorUpdateToShelves(next, author)
        }
        return next
      })
    },
    [library.id]
  )

  const handleAuthorAdded = useCallback(
    (author: Author) => {
      if (author.libraryId !== undefined && author.libraryId !== library.id) return
      setShelves((prev) => applyAuthorAddedToNewestAuthorsShelf(prev, author))
    },
    [library.id]
  )

  const handleAuthorRemoved = useCallback(
    (payload: AuthorRemovedPayload) => {
      if (payload.libraryId !== library.id) return
      setShelves((prev) => applyAuthorRemovalToShelves(prev, payload.id))
    },
    [library.id]
  )

  useLibraryItemUpdated(library.id, handleItemUpdated)

  useSocketEvent<LibraryItemRemovedPayload>('item_removed', handleItemRemoved)
  useSocketEvent<LibraryItem>('item_added', handleItemAdded)
  useSocketEvent<LibraryItem[]>('items_added', handleItemsAdded)
  useSocketEvent<EpisodeAddedPayload>('episode_added', handleEpisodeAdded)
  useSocketEvent<Author>('author_added', handleAuthorAdded)
  useSocketEvent<Author>('author_updated', handleAuthorUpdated)
  useSocketEvent<AuthorsNumBooksUpdatedPayload>('authors_num_books_updated', handleAuthorsNumBooksUpdated)
  useSocketEvent<AuthorRemovedPayload>('author_removed', handleAuthorRemoved)
  useSocketEvent<MediaItemShare>('share_open', handleShareOpen)
  useSocketEvent<MediaItemShare>('share_closed', handleShareClosed)
  useSocketEvent<RssFeed>('rss_feed_open', handleRssFeedOpen)
  useSocketEvent<RssFeed>('rss_feed_closed', handleRssFeedClosed)

  useEffect(() => {
    setShelves((prev) => applyUserUpdatedToShelves(prev, userMediaProgress, user.seriesHideFromContinueListening))
  }, [userMediaProgress, user.seriesHideFromContinueListening])

  const handleToolbarMenuAction = useCallback(
    (action: string) => {
      if (action === 'show-subtitles') {
        updateSetting('showSubtitles', true)
      } else if (action === 'hide-subtitles') {
        updateSetting('showSubtitles', false)
      } else if (action === 'scan') {
        startScanTransition(async () => {
          try {
            await requestScanLibrary(library.id)
          } catch (error) {
            console.error('Failed to start library scan', error)
          }
        })
      }
    },
    [library.id, startScanTransition, updateSetting]
  )

  useEffect(() => {
    const items: { text: string; action: string }[] = []

    if (library.mediaType === 'book') {
      items.push({
        text: t(showSubtitles ? 'LabelHideSubtitles' : 'LabelShowSubtitles'),
        action: showSubtitles ? 'hide-subtitles' : 'show-subtitles'
      })
    }

    if (userIsAdminOrUp) {
      items.push({
        text: t('ButtonScanLibrary'),
        action: 'scan'
      })
    }

    setContextMenuItems(items)

    return () => {
      setContextMenuItems([])
    }
  }, [library.mediaType, setContextMenuItems, showSubtitles, t, userIsAdminOrUp])

  useEffect(() => {
    setContextMenuActionHandler(handleToolbarMenuAction)
    return () => setContextMenuActionHandler(() => {})
  }, [handleToolbarMenuAction, setContextMenuActionHandler])

  return (
    <div className="pb-20" style={{ fontSize: sizeMultiplier + 'rem' }}>
      {/* empty state with scan button if user is admin or root */}
      {visibleShelves.length === 0 && (
        <div className="py-8">
          <LibraryEmptyState
            library={library}
            showScanButton={['admin', 'root'].includes(user.type)}
            variant={libraryItemCount === 0 ? 'library-empty' : 'no-home-shelves'}
          />
        </div>
      )}

      {/* bookshelf rows */}
      {visibleShelves.map((shelf) => {
        const Wrapper = homeBookshelfView === BookshelfView.STANDARD ? BookShelfRow : ItemSlider
        const continueListeningShelf = shelf.id === 'continue-listening' || shelf.id === 'continue-reading'
        const continueSeriesShelf = shelf.id === 'continue-series'

        return (
          <Wrapper key={shelf.id} title={shelf.labelStringKey ? t(shelf.labelStringKey as TranslationKey) : shelf.label}>
            {shelf.entities.map((entity, entityIndex) => {
              if (shelf.type === 'book' || shelf.type === 'podcast' || shelf.type === 'episode') {
                const libraryItem = entity as LibraryItem
                const mediaProgress =
                  shelf.type === 'episode' && libraryItem.recentEpisode
                    ? userMediaProgress.getByMediaItemId(libraryItem.recentEpisode.id)
                    : libraryItem.media?.id
                      ? userMediaProgress.getByMediaItemId(libraryItem.media.id)
                      : undefined

                if (shelf.type === 'episode' && !libraryItem.recentEpisode) {
                  return null
                }

                let key = shelf.type === 'episode' && libraryItem.recentEpisode ? `${libraryItem.recentEpisode.id}-${shelf.id}` : `${entity.id}-${shelf.id}`

                if (continueSeriesShelf && shelf.type === 'book') {
                  const { series } = libraryItem.media.metadata as BookMetadata
                  key += '-' + (series && isPersonalizedSeriesRef(series) ? series.id : '')
                }

                return (
                  <div key={key} className="mx-2e shrink-0">
                    <SelectableShelfMediaCard
                      scopeId={shelf.id}
                      libraryItem={libraryItem}
                      cardType={shelf.type}
                      bookshelfView={homeBookshelfView}
                      dateFormat={serverSettings?.dateFormat ?? 'MM/dd/yyyy'}
                      timeFormat={serverSettings?.timeFormat ?? 'HH:mm'}
                      userPermissions={user.permissions}
                      ereaderDevices={ereaderDevices}
                      showSubtitles={showSubtitles}
                      mediaProgress={mediaProgress}
                      shelfEntities={shelf.entities}
                      entityIndex={entityIndex}
                      continueListeningShelf={continueListeningShelf}
                      continueSeriesShelf={shelf.type === 'book' && continueSeriesShelf}
                      onDeleteSuccess={
                        shelf.type === 'episode' && libraryItem.recentEpisode
                          ? () => handleEpisodeDeleted(libraryItem.id, libraryItem.recentEpisode!.id)
                          : undefined
                      }
                    />
                  </div>
                )
              } else if (shelf.type === 'series') {
                const series = entity as Series
                return (
                  <div key={entity.id + '-' + shelf.id} className="mx-2e shrink-0">
                    <SeriesCard
                      series={series}
                      libraryId={library.id}
                      bookshelfView={homeBookshelfView}
                      dateFormat={serverSettings?.dateFormat ?? 'MM/dd/yyyy'}
                    />
                  </div>
                )
              } else if (shelf.type === 'authors') {
                const author = entity as Author
                return (
                  <div key={author.id + '-' + shelf.id} className="mx-2e shrink-0">
                    <AuthorCard author={author} />
                  </div>
                )
              }
            })}
          </Wrapper>
        )
      })}
    </div>
  )
}
