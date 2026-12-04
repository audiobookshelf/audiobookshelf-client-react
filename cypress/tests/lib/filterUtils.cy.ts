import { mergeItemIntoFilterData } from '@/lib/filterUtils'
import type { LibraryFilterData, PodcastEpisode, PodcastLibraryItem } from '@/types/api'

function makeFilterData(overrides: Partial<LibraryFilterData> = {}): LibraryFilterData {
  return {
    authors: [],
    genres: ['News'],
    tags: ['Daily'],
    series: [],
    narrators: [],
    languages: ['English'],
    publishers: [],
    publishedDecades: [],
    ...overrides
  }
}

function makePodcast(overrides: Partial<PodcastLibraryItem> = {}): PodcastLibraryItem {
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
      episodes: [{ id: 'ep-1' } as PodcastEpisode],
      autoDownloadEpisodes: false,
      numEpisodes: 1
    },
    libraryFiles: [],
    ...overrides
  }
}

describe('mergeItemIntoFilterData', () => {
  it('returns the exact same reference when no filter values change (e.g. episode download)', () => {
    const prev = makeFilterData()
    const updatedPodcast = makePodcast({
      updatedAt: 2000,
      media: {
        ...makePodcast().media,
        episodes: [{ id: 'ep-1' } as PodcastEpisode, { id: 'ep-2' } as PodcastEpisode],
        numEpisodes: 2
      }
    })

    const next = mergeItemIntoFilterData(prev, updatedPodcast)
    expect(next).to.equal(prev)
  })

  it('returns a new object with sorted additions when a new genre, tag, or language appears', () => {
    const prev = makeFilterData()
    const updatedPodcast = makePodcast({
      media: {
        ...makePodcast().media,
        metadata: {
          ...makePodcast().media.metadata,
          genres: ['News', 'Comedy'],
          language: 'Spanish'
        },
        tags: ['Daily', 'Audio']
      }
    })

    const next = mergeItemIntoFilterData(prev, updatedPodcast)
    expect(next).to.not.equal(prev)
    expect(next.genres).to.deep.equal(['Comedy', 'News'])
    expect(next.tags).to.deep.equal(['Audio', 'Daily'])
    expect(next.languages).to.deep.equal(['English', 'Spanish'])
  })
})
