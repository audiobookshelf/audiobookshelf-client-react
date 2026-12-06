import { applyLibraryItemUpdateToShelves, mergeLibraryItemUpdate } from '@/lib/libraryItemUpdatedUtils'
import type { LibraryFile, PersonalizedShelf, PodcastEpisode, PodcastLibraryItem } from '@/types/api'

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
})
