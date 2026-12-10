import {
  applyEpisodeAddedToLibraryItem,
  applyEpisodesRemovedToLibraryItem,
  applyEpisodesUpdatedToLibraryItem,
  applyLibraryItemUpdateToShelves,
  mergeLibraryItemUpdate
} from '@/lib/libraryItemUpdatedUtils'
import type {
  BookLibraryItem,
  EpisodeAddedPayload,
  EpisodesRemovedPayload,
  EpisodesUpdatedPayload,
  LibraryFile,
  MediaItemShare,
  PersonalizedShelf,
  PodcastEpisode,
  PodcastLibraryItem,
  RssFeed
} from '@/types/api'

function makeMinifiedPodcast(overrides: Partial<PodcastLibraryItem> = {}): PodcastLibraryItem {
  return {
    id: 'pod-1',
    ino: 'ino-1',
    libraryId: 'lib-1',
    folderId: 'fol-1',
    path: '/podcasts/show',
    relPath: 'show',
    isFile: false,
    mtimeMs: 1000,
    ctimeMs: 1000,
    birthtimeMs: 1000,
    addedAt: 1000,
    updatedAt: 1000,
    isMissing: false,
    isInvalid: false,
    mediaType: 'podcast',
    numFiles: 2,
    media: {
      id: 'media-1',
      libraryItemId: 'pod-1',
      metadata: {
        title: 'Test Podcast',
        genres: ['News'],
        language: 'English',
        explicit: false
      },
      tags: ['Daily'],
      autoDownloadEpisodes: false,
      numEpisodes: 2
    },
    ...overrides
  }
}

function makeExpandedPodcast(episodeIds: string[]): PodcastLibraryItem {
  const episodes = episodeIds.map((id) => ({ id }) as PodcastEpisode)
  const libraryFiles = episodeIds.map((id) => ({ ino: `ino-${id}` }) as LibraryFile)
  return {
    ...makeMinifiedPodcast(),
    updatedAt: 2000,
    numFiles: undefined,
    libraryFiles,
    media: {
      ...makeMinifiedPodcast().media,
      numEpisodes: undefined,
      episodes
    }
  }
}

function makeEpisodeAddedPayload(episodeId: string, libraryItemId = 'pod-1'): EpisodeAddedPayload {
  return {
    id: episodeId,
    libraryItemId,
    title: `Episode ${episodeId}`,
    libraryId: 'lib-1',
    libraryFile: { ino: `ino-${episodeId}` } as LibraryFile
  } as EpisodeAddedPayload
}

function makeEpisodesRemovedPayload(episodeIds: string[], libraryItemId = 'pod-1'): EpisodesRemovedPayload {
  return { libraryItemId, libraryId: 'lib-1', episodes: episodeIds.map((id) => ({ id, libraryFileIno: `ino-${id}` })) }
}

describe('applyEpisodeAddedToLibraryItem', () => {
  it('appends the episode and its library file to an expanded podcast item', () => {
    const existing = makeExpandedPodcast(['ep-1'])

    const next = applyEpisodeAddedToLibraryItem(existing, makeEpisodeAddedPayload('ep-2')) as PodcastLibraryItem

    expect(next.media.episodes?.map((e) => e.id)).to.deep.equal(['ep-1', 'ep-2'])
    expect(next.libraryFiles?.map((lf) => lf.ino)).to.deep.equal(['ino-ep-1', 'ino-ep-2'])
    expect(existing.media.episodes).to.have.length(1)
  })

  it('stores the episode without the socket-only libraryId and libraryFile fields', () => {
    const next = applyEpisodeAddedToLibraryItem(makeExpandedPodcast([]), makeEpisodeAddedPayload('ep-2')) as PodcastLibraryItem

    const episode = next.media.episodes?.[0]
    expect(episode).to.deep.equal({ id: 'ep-2', libraryItemId: 'pod-1', title: 'Episode ep-2' })
  })

  it('returns the same item when the episode and file are already present', () => {
    const existing = makeExpandedPodcast(['ep-1'])

    expect(applyEpisodeAddedToLibraryItem(existing, makeEpisodeAddedPayload('ep-1'))).to.equal(existing)
  })

  it('returns the same item for another item or a minified item', () => {
    const expanded = makeExpandedPodcast(['ep-1'])
    const minified = makeMinifiedPodcast()

    expect(applyEpisodeAddedToLibraryItem(expanded, makeEpisodeAddedPayload('ep-2', 'pod-2'))).to.equal(expanded)
    expect(applyEpisodeAddedToLibraryItem(minified, makeEpisodeAddedPayload('ep-2'))).to.equal(minified)
  })
})

describe('applyEpisodesRemovedToLibraryItem', () => {
  it('removes the episodes and their library files from an expanded podcast item', () => {
    const existing = makeExpandedPodcast(['ep-1', 'ep-2', 'ep-3'])

    const next = applyEpisodesRemovedToLibraryItem(existing, makeEpisodesRemovedPayload(['ep-1', 'ep-3'])) as PodcastLibraryItem

    expect(next.media.episodes?.map((e) => e.id)).to.deep.equal(['ep-2'])
    expect(next.libraryFiles?.map((lf) => lf.ino)).to.deep.equal(['ino-ep-2'])
  })

  it('removes an episode without a library file and keeps the other files', () => {
    const existing = makeExpandedPodcast(['ep-1', 'ep-2'])
    const payload: EpisodesRemovedPayload = { libraryItemId: 'pod-1', libraryId: 'lib-1', episodes: [{ id: 'ep-1', libraryFileIno: null }] }

    const next = applyEpisodesRemovedToLibraryItem(existing, payload) as PodcastLibraryItem

    expect(next.media.episodes?.map((e) => e.id)).to.deep.equal(['ep-2'])
    expect(next.libraryFiles).to.equal(existing.libraryFiles)
  })

  it('returns the same item when the episodes are not present, for another item, or for a minified item', () => {
    const expanded = makeExpandedPodcast(['ep-1'])
    const minified = makeMinifiedPodcast()

    expect(applyEpisodesRemovedToLibraryItem(expanded, makeEpisodesRemovedPayload(['ep-9']))).to.equal(expanded)
    expect(applyEpisodesRemovedToLibraryItem(expanded, makeEpisodesRemovedPayload(['ep-1'], 'pod-2'))).to.equal(expanded)
    expect(applyEpisodesRemovedToLibraryItem(minified, makeEpisodesRemovedPayload(['ep-1']))).to.equal(minified)
  })
})

describe('applyEpisodesUpdatedToLibraryItem', () => {
  function makeEpisodesUpdatedPayload(episodeIds: string[], libraryItemId = 'pod-1'): EpisodesUpdatedPayload {
    return {
      libraryItemId,
      libraryId: 'lib-1',
      episodes: episodeIds.map((id) => ({ id, libraryItemId, title: `Updated ${id}` }) as PodcastEpisode)
    }
  }

  it('replaces the updated episodes and keeps the others and their order', () => {
    const existing = makeExpandedPodcast(['ep-1', 'ep-2', 'ep-3'])

    const next = applyEpisodesUpdatedToLibraryItem(existing, makeEpisodesUpdatedPayload(['ep-3', 'ep-1'])) as PodcastLibraryItem

    expect(next.media.episodes?.map((e) => e.id)).to.deep.equal(['ep-1', 'ep-2', 'ep-3'])
    expect(next.media.episodes?.map((e) => e.title)).to.deep.equal(['Updated ep-1', existing.media.episodes?.[1].title, 'Updated ep-3'])
    expect(next.media.episodes?.[1]).to.equal(existing.media.episodes?.[1])
    expect(next.libraryFiles).to.equal(existing.libraryFiles)
  })

  it('returns the same item when the episodes are not present, for another item, or for a minified item', () => {
    const expanded = makeExpandedPodcast(['ep-1'])
    const minified = makeMinifiedPodcast()

    expect(applyEpisodesUpdatedToLibraryItem(expanded, makeEpisodesUpdatedPayload(['ep-9']))).to.equal(expanded)
    expect(applyEpisodesUpdatedToLibraryItem(expanded, makeEpisodesUpdatedPayload(['ep-1'], 'pod-2'))).to.equal(expanded)
    expect(applyEpisodesUpdatedToLibraryItem(minified, makeEpisodesUpdatedPayload(['ep-1']))).to.equal(minified)
  })
})

describe('mergeLibraryItemUpdate', () => {
  it('keeps minified podcast items minified and derives numEpisodes and numFiles from expanded updates', () => {
    const existing = makeMinifiedPodcast({ numEpisodesIncomplete: 1 })
    const updated = makeExpandedPodcast(['ep-1', 'ep-2', 'ep-3'])

    const merged = mergeLibraryItemUpdate(existing, updated) as PodcastLibraryItem

    expect(merged.media.numEpisodes).to.equal(3)
    expect(merged.media.episodes).to.equal(undefined)
    expect(merged.numFiles).to.equal(3)
    expect(merged.libraryFiles).to.equal(undefined)
    expect(merged.numEpisodesIncomplete).to.equal(1)
  })

  it('preserves full episodes and libraryFiles when merging into an already-expanded podcast item', () => {
    const existing = makeExpandedPodcast(['ep-1'])
    const updated = makeExpandedPodcast(['ep-1', 'ep-2'])

    const merged = mergeLibraryItemUpdate(existing, updated) as PodcastLibraryItem

    expect(merged.media.episodes).to.have.length(2)
    expect(merged.libraryFiles).to.have.length(2)
  })

  it('keeps the existing episodes and libraryFiles when a minified update reaches an expanded podcast item', () => {
    const existing = makeExpandedPodcast(['ep-1', 'ep-2'])
    // v3 sockets send a minified item_updated for episode downloads
    const updated = makeMinifiedPodcast({ updatedAt: 3000, numFiles: 3, size: 300, media: { ...makeMinifiedPodcast().media, numEpisodes: 3 } })

    const merged = mergeLibraryItemUpdate(existing, updated) as PodcastLibraryItem

    expect(merged.media.episodes).to.equal(existing.media.episodes)
    expect(merged.libraryFiles).to.equal(existing.libraryFiles)
    // Item-level fields come from the update
    expect(merged.updatedAt).to.equal(3000)
    expect(merged.size).to.equal(300)
    expect(merged.numFiles).to.equal(3)
    expect(merged.media.numEpisodes).to.equal(3)
  })

  it('still resolves and prunes recentEpisode on episode shelves before stripping episodes', () => {
    const keptEpisode = { id: 'ep-1' } as PodcastEpisode
    const removedEpisode = { id: 'ep-deleted' } as PodcastEpisode
    const shelves: PersonalizedShelf[] = [
      {
        id: 'newest-episodes',
        label: 'Newest Episodes',
        labelStringKey: 'HeaderNewestEpisodes',
        type: 'episode',
        entities: [makeMinifiedPodcast({ recentEpisode: keptEpisode }), makeMinifiedPodcast({ recentEpisode: removedEpisode })],
        total: 2
      }
    ]

    const updated = makeExpandedPodcast(['ep-1', 'ep-2'])
    const nextShelves = applyLibraryItemUpdateToShelves(shelves, updated)
    const entities = nextShelves[0].entities as PodcastLibraryItem[]

    expect(entities).to.have.length(1)
    expect(entities[0].recentEpisode?.id).to.equal('ep-1')
    expect(entities[0].media.numEpisodes).to.equal(2)
    expect(entities[0].media.episodes).to.equal(undefined)
  })

  it('keeps recentEpisode when a minified podcast update omits episodes', () => {
    const episode = { id: 'ep-1', addedAt: 1500 } as PodcastEpisode
    const shelves: PersonalizedShelf[] = [
      {
        id: 'newest-episodes',
        label: 'Newest Episodes',
        labelStringKey: 'HeaderNewestEpisodes',
        type: 'episode',
        entities: [makeMinifiedPodcast({ recentEpisode: episode })],
        total: 1
      }
    ]

    const updated = makeMinifiedPodcast({ updatedAt: 2000 })
    const nextShelves = applyLibraryItemUpdateToShelves(shelves, updated)
    const entities = nextShelves[0].entities as PodcastLibraryItem[]

    expect(entities).to.have.length(1)
    expect(entities[0].recentEpisode?.id).to.equal('ep-1')
  })

  it('ignores stale item_updated payloads older than existing updatedAt', () => {
    const episode = { id: 'ep-new', addedAt: 3000 } as PodcastEpisode
    const shelves: PersonalizedShelf[] = [
      {
        id: 'newest-episodes',
        label: 'Newest Episodes',
        labelStringKey: 'HeaderNewestEpisodes',
        type: 'episode',
        entities: [makeMinifiedPodcast({ updatedAt: 3000, recentEpisode: episode })],
        total: 1
      }
    ]

    const staleUpdate = makeExpandedPodcast(['ep-old'])
    const nextShelves = applyLibraryItemUpdateToShelves(shelves, staleUpdate)

    expect(nextShelves).to.equal(shelves)
  })

  it('keeps recentEpisode when an expanded update predates recentEpisode.addedAt', () => {
    const episode = { id: 'ep-new', addedAt: 2500 } as PodcastEpisode
    const shelves: PersonalizedShelf[] = [
      {
        id: 'newest-episodes',
        label: 'Newest Episodes',
        labelStringKey: 'HeaderNewestEpisodes',
        type: 'episode',
        entities: [makeMinifiedPodcast({ updatedAt: 1000, recentEpisode: episode })],
        total: 1
      }
    ]

    const laggingUpdate = makeExpandedPodcast(['ep-old']) // updatedAt: 2000 < addedAt: 2500
    const nextShelves = applyLibraryItemUpdateToShelves(shelves, laggingUpdate)
    const entities = nextShelves[0].entities as PodcastLibraryItem[]

    expect(entities).to.have.length(1)
    expect(entities[0].recentEpisode?.id).to.equal('ep-new')
  })

  it('keeps client-only rssFeed and mediaItemShare across updates', () => {
    const rssFeed = { id: 'feed-1', entityId: 'pod-1' } as RssFeed
    const mediaItemShare = { id: 'share-1', mediaItemId: 'media-1' } as MediaItemShare
    const existing = { ...makeExpandedPodcast(['ep-1']), rssFeed, mediaItemShare }
    const updated = makeExpandedPodcast(['ep-1', 'ep-2'])
    updated.updatedAt = 3000

    const merged = mergeLibraryItemUpdate(existing, updated)

    expect(merged.rssFeed).to.equal(rssFeed)
    expect(merged.mediaItemShare).to.equal(mediaItemShare)
  })

  it('drops recentEpisode when that episode is no longer in an expanded update', () => {
    const existing = makeMinifiedPodcast({ recentEpisode: { id: 'ep-gone' } as PodcastEpisode })
    const updated = makeExpandedPodcast(['ep-other'])

    expect(mergeLibraryItemUpdate(existing, updated).recentEpisode).to.equal(undefined)
  })

  it('preserves a personalized shelf series ref on books', () => {
    const seriesRef = { id: 'series-1', name: 'Shelf series', sequence: '1' }
    const makeBook = (title: string, series: unknown, updatedAt: number) =>
      ({
        id: 'book-1',
        mediaType: 'book',
        updatedAt,
        media: { metadata: { title, authors: [], series }, tags: [] }
      }) as unknown as BookLibraryItem
    const existing = makeBook('Old title', seriesRef, 1000)
    const updated = makeBook('New title', [{ id: 'series-1', name: 'Expanded series', sequence: '1' }], 2000)

    const merged = mergeLibraryItemUpdate(existing, updated) as BookLibraryItem

    expect(merged.media.metadata.title).to.equal('New title')
    expect(merged.media.metadata.series).to.equal(seriesRef)
  })
})
