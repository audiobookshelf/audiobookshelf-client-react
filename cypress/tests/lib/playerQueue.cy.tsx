import type { PlayerQueueItem } from '@/contexts/MediaContext'
import { withBasePath } from '@/lib/basePath'
import { getEpisodeCoverUrl } from '@/lib/coverUtils'
import { UserMediaProgress } from '@/lib/mediaProgress'
import {
  MAX_PLAYER_QUEUE_ITEMS,
  buildPodcastEpisodesQueueFromIndex,
  buildRecentEpisodesQueueFromIndex,
  getPlayerQueueEpisodeNavigationContext
} from '@/lib/playerQueue'
import type { PodcastEpisode, PodcastLibraryItem, RecentPodcastEpisode } from '@/types/api'

function makeRecentEpisode(index: number): RecentPodcastEpisode {
  return {
    id: `episode-${index}`,
    libraryItemId: 'item-1',
    libraryId: 'lib-1',
    title: `Episode ${index}`,
    audioFile: {},
    podcast: { metadata: { title: 'Pod' }, coverPath: null }
  } as unknown as RecentPodcastEpisode
}

function makePodcastEpisode(index: number): PodcastEpisode {
  return {
    id: `episode-${index}`,
    libraryItemId: 'item-1',
    title: `Episode ${index}`,
    audioFile: {}
  } as unknown as PodcastEpisode
}

const libraryItem = {
  id: 'item-1',
  libraryId: 'lib-1',
  isMissing: false,
  isInvalid: false,
  media: { metadata: { title: 'Pod' }, coverPath: null }
} as unknown as PodcastLibraryItem

const emptyUserMediaProgress = new UserMediaProgress()

describe('Episode artwork', () => {
  it('keeps episode artwork per queue entry and routes it through the authenticated client endpoint', () => {
    const episodes = [makeRecentEpisode(1), makeRecentEpisode(2)]
    episodes[1].episodeImageUrl = '/api/items/item-1/episodes/episode-2/cover?ts=456'
    const queue = buildRecentEpisodesQueueFromIndex(episodes, emptyUserMediaProgress, 1)
    expect(getEpisodeCoverUrl(queue[0].episodeImageUrl)).to.eq(withBasePath('/internal-api/items/item-1/episodes/episode-2/cover?ts=456'))
    expect(getEpisodeCoverUrl(queue[1].episodeImageUrl)).to.eq(undefined)
  })

  it('leaves the show fallback in place for missing or untrusted artwork URLs', () => {
    for (const value of [
      null,
      undefined,
      'https://example.org/cover.jpg',
      '//example.org/a.jpg',
      '/api/items/../episodes/2/cover',
      '/api/items/1/episodes/2/cover?url=other'
    ]) {
      expect(getEpisodeCoverUrl(value)).to.eq(undefined)
    }
  })
})

describe('buildRecentEpisodesQueueFromIndex', () => {
  it('caps the queue at MAX_PLAYER_QUEUE_ITEMS', () => {
    const episodes = Array.from({ length: 150 }, (_, index) => makeRecentEpisode(index))
    const queue = buildRecentEpisodesQueueFromIndex(episodes, emptyUserMediaProgress, 149)

    expect(queue).to.have.length(MAX_PLAYER_QUEUE_ITEMS)
    expect(queue[0].episodeId).to.eq('episode-149')
    expect(queue[queue.length - 1].episodeId).to.eq('episode-50')
  })
})

describe('buildPodcastEpisodesQueueFromIndex', () => {
  it('caps the queue at MAX_PLAYER_QUEUE_ITEMS', () => {
    const episodes = Array.from({ length: 150 }, (_, index) => makePodcastEpisode(index))
    const queue = buildPodcastEpisodesQueueFromIndex(episodes, libraryItem, emptyUserMediaProgress, 0)

    expect(queue).to.have.length(MAX_PLAYER_QUEUE_ITEMS)
    expect(queue[0].episodeId).to.eq('episode-0')
    expect(queue[queue.length - 1].episodeId).to.eq('episode-99')
  })
})

describe('getPlayerQueueEpisodeNavigationContext', () => {
  const queueItem = (libraryItemId: string, episodeId: string): PlayerQueueItem => ({
    libraryItemId,
    libraryId: 'lib-1',
    episodeId,
    title: episodeId,
    subtitle: '',
    caption: '',
    duration: null,
    coverPath: null
  })

  // The player keeps only the episode it plays
  const streamPodcast = {
    ...libraryItem,
    mediaType: 'podcast',
    media: { ...libraryItem.media, episodes: [makePodcastEpisode(1)] }
  } as unknown as PodcastLibraryItem

  it('gives every slot of the playing podcast that podcast, and the episode only when the player has it', () => {
    const queue = [queueItem('item-1', 'episode-1'), queueItem('item-1', 'episode-2'), queueItem('item-2', 'episode-9')]
    const { slots, initialIndex } = getPlayerQueueEpisodeNavigationContext(queue, queue[1], streamPodcast)

    expect(initialIndex).to.eq(1)
    expect(slots[0].libraryItem).to.eq(streamPodcast)
    expect(slots[0].episode?.id).to.eq('episode-1')
    expect(slots[1].libraryItem).to.eq(streamPodcast)
    expect(slots[1].episode).to.eq(undefined)
    expect(slots[2]).to.deep.eq({ episodeId: 'episode-9', libraryItemId: 'item-2' })
  })
})
