import { isFullAudioFile, trimLibraryItemForItemPage } from '@/lib/episode'
import type { AudioFile, BookLibraryItem, LibraryFile, PodcastEpisode, PodcastLibraryItem } from '@/types/api'

function makeAudioFile(overrides: Partial<AudioFile> = {}): AudioFile {
  return {
    index: 0,
    ino: 'ino-audio-1',
    metadata: {
      filename: 'episode-1.mp3',
      ext: '.mp3',
      path: '/podcasts/show/episode-1.mp3',
      relPath: 'episode-1.mp3',
      size: 123456,
      mtimeMs: 1000,
      ctimeMs: 1000,
      birthtimeMs: 1000
    },
    addedAt: 1000,
    updatedAt: 1000,
    duration: 1845,
    bitRate: 128000,
    codec: 'mp3',
    timeBase: '1/14112000',
    channels: 2,
    channelLayout: 'stereo',
    chapters: [{ id: 0, start: 0, end: 60, title: 'Intro' }],
    metaTags: { tagTitle: 'Episode 1', tagComment: 'Very long ID3 comment' },
    mimeType: 'audio/mpeg',
    ...overrides
  }
}

function makeEpisode(overrides: Partial<PodcastEpisode> = {}): PodcastEpisode {
  const audioFile = makeAudioFile()
  return {
    libraryItemId: 'pod-1',
    podcastId: 'media-1',
    id: 'ep-1',
    index: 1,
    season: '1',
    episode: '1',
    episodeType: 'full',
    title: 'Episode 1',
    subtitle: '',
    description: 'Short summary',
    enclosure: { url: 'https://example.com/ep1.mp3?token=abc', type: 'audio/mpeg', length: '123456' },
    guid: 'guid-1',
    pubDate: 'Mon, 01 Jan 2024 00:00:00 GMT',
    publishedAt: 1704067200000,
    addedAt: 1000,
    updatedAt: 1000,
    chapters: [{ id: 0, start: 0, end: 60, title: 'Intro' }],
    audioFile,
    audioTrack: {
      index: 0,
      startOffset: 0,
      duration: 1845,
      title: 'Episode 1',
      contentUrl: '/s/item/pod-1/episode-1.mp3',
      mimeType: 'audio/mpeg',
      metadata: audioFile.metadata
    },
    ...overrides
  }
}

function makePodcast(episodes: PodcastEpisode[], libraryFiles?: LibraryFile[]): PodcastLibraryItem {
  return {
    id: 'pod-1',
    ino: 'ino-pod-1',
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
    libraryFiles,
    media: {
      id: 'media-1',
      libraryItemId: 'pod-1',
      metadata: {
        title: 'Test Podcast',
        genres: ['News'],
        language: 'English',
        explicit: false
      },
      tags: [],
      episodes
    }
  }
}

describe('episode helpers', () => {
  describe('isFullAudioFile', () => {
    it('returns true when metaTags is present and false for undefined or trimmed audio files', () => {
      expect(isFullAudioFile(undefined)).to.equal(false)
      expect(isFullAudioFile(makeAudioFile())).to.equal(true)
      expect(isFullAudioFile(makeAudioFile({ metaTags: {} }))).to.equal(true)

      const trimmedPodcast = trimLibraryItemForItemPage(makePodcast([makeEpisode()]))
      expect(isFullAudioFile(trimmedPodcast.media.episodes?.[0].audioFile)).to.equal(false)
    })
  })

  describe('trimLibraryItemForItemPage', () => {
    it('leaves book library items untouched', () => {
      const book = {
        id: 'book-1',
        mediaType: 'book',
        libraryFiles: [{ ino: '1', fileType: 'audio' } as LibraryFile],
        media: { metadata: { title: 'Book' }, tags: [] }
      } as unknown as BookLibraryItem

      expect(trimLibraryItemForItemPage(book)).to.equal(book)
    })

    it('keeps only image libraryFiles on podcasts and strips audio/other files', () => {
      const coverFile = { ino: 'cover-1', fileType: 'image' } as LibraryFile
      const audioLibFile = { ino: 'audio-1', fileType: 'audio' } as LibraryFile
      const metadataFile = { ino: 'meta-1', fileType: 'metadata' } as LibraryFile

      const trimmed = trimLibraryItemForItemPage(makePodcast([], [audioLibFile, coverFile, metadataFile]))

      expect(trimmed.libraryFiles).to.deep.equal([coverFile])
    })

    it('strips audioTrack, audioFile.metaTags, audioFile.chapters, and extra metadata while keeping ino, duration, filename, path, and size', () => {
      const trimmed = trimLibraryItemForItemPage(makePodcast([makeEpisode()]))
      const ep = trimmed.media.episodes![0]

      expect(ep.audioTrack).to.equal(undefined)
      expect(ep.audioFile?.ino).to.equal('ino-audio-1')
      expect(ep.audioFile?.duration).to.equal(1845)
      expect(ep.audioFile?.metadata).to.deep.equal({
        filename: 'episode-1.mp3',
        path: '/podcasts/show/episode-1.mp3',
        size: 123456
      })
      expect(ep.audioFile?.metaTags).to.equal(undefined)
      expect(ep.audioFile?.chapters).to.equal(undefined)
    })

    it('moves chapter count into numChapters and clears chapters, omitting numChapters when 0', () => {
      const epWithChapters = makeEpisode({
        id: 'ep-with-chapters',
        chapters: [
          { id: 0, start: 0, end: 10, title: 'A' },
          { id: 1, start: 10, end: 20, title: 'B' }
        ]
      })
      const epWithoutChapters = makeEpisode({ id: 'ep-no-chapters', chapters: [] })

      const trimmed = trimLibraryItemForItemPage(makePodcast([epWithChapters, epWithoutChapters]))

      expect(trimmed.media.episodes![0].chapters).to.deep.equal([])
      expect(trimmed.media.episodes![0].numChapters).to.equal(2)
      expect(trimmed.media.episodes![1].chapters).to.deep.equal([])
      expect(trimmed.media.episodes![1].numChapters).to.equal(undefined)
    })

    it('preserves episode description unchanged even with subtitle or long HTML', () => {
      const longHtml = `<p>${'word '.repeat(120)}</p>`
      const withSubtitle = makeEpisode({ id: 'ep-sub', subtitle: 'Episode subtitle', description: '<p>Long show notes</p>' })
      const withLongDesc = makeEpisode({ id: 'ep-long', subtitle: '', description: longHtml })

      const trimmed = trimLibraryItemForItemPage(makePodcast([withSubtitle, withLongDesc]))

      expect(trimmed.media.episodes![0].subtitle).to.equal('Episode subtitle')
      expect(trimmed.media.episodes![0].description).to.equal('<p>Long show notes</p>')
      expect(trimmed.media.episodes![1].description).to.equal(longHtml)
    })

    it('preserves guid, pubDate, and the full enclosure for feed and episode matching', () => {
      const trimmed = trimLibraryItemForItemPage(makePodcast([makeEpisode()]))
      const ep = trimmed.media.episodes![0]

      expect(ep.guid).to.equal('guid-1')
      expect(ep.pubDate).to.equal('Mon, 01 Jan 2024 00:00:00 GMT')
      expect(ep.enclosure).to.deep.equal({ url: 'https://example.com/ep1.mp3?token=abc', type: 'audio/mpeg', length: '123456' })
    })

    it('is idempotent when called twice', () => {
      const podcast = makePodcast([makeEpisode()], [{ ino: 'cover-1', fileType: 'image' } as LibraryFile])
      const once = trimLibraryItemForItemPage(podcast)
      const twice = trimLibraryItemForItemPage(once)

      expect(twice).to.deep.equal(once)
    })
  })
})
