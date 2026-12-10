import { applyEpisodesUpdatedToShelves } from '@/lib/personalizedShelfUtils'
import type { EpisodesUpdatedPayload, LibraryItem, PersonalizedShelf, PodcastEpisode } from '@/types/api'

function makeEpisodeCard(libraryItemId: string, episodeId: string, episodeNumber = '1'): LibraryItem {
  return {
    id: libraryItemId,
    libraryId: 'lib-1',
    recentEpisode: { id: episodeId, libraryItemId, title: `Episode ${episodeId}`, episode: episodeNumber, addedAt: 1000 } as PodcastEpisode
  } as LibraryItem
}

function makeShelf(type: PersonalizedShelf['type'], entities: LibraryItem[]): PersonalizedShelf {
  return { id: 'continue-listening', label: 'Continue Listening', labelStringKey: 'LabelContinueListening', type, entities, total: entities.length }
}

function makePayload(episodes: Partial<PodcastEpisode>[], libraryItemId = 'pod-1'): EpisodesUpdatedPayload {
  return { libraryItemId, libraryId: 'lib-1', episodes: episodes as PodcastEpisode[] }
}

describe('applyEpisodesUpdatedToShelves', () => {
  it('refreshes the recent episode of matching cards and keeps its other fields', () => {
    const updatedCard = makeEpisodeCard('pod-1', 'ep-1')
    const otherCard = makeEpisodeCard('pod-1', 'ep-2')
    const shelves = [makeShelf('episode', [updatedCard, otherCard])]

    const next = applyEpisodesUpdatedToShelves(shelves, makePayload([{ id: 'ep-1', episode: '7', title: 'Renamed' }]))

    const entities = next[0].entities as LibraryItem[]
    expect(entities[0].recentEpisode).to.deep.equal({ id: 'ep-1', libraryItemId: 'pod-1', title: 'Renamed', episode: '7', addedAt: 1000 })
    expect(entities[1]).to.equal(otherCard)
  })

  it('returns the same shelves when no card shows an updated episode', () => {
    const shelves = [makeShelf('episode', [makeEpisodeCard('pod-1', 'ep-1')]), makeShelf('podcast', [{ id: 'pod-1' } as LibraryItem])]

    expect(applyEpisodesUpdatedToShelves(shelves, makePayload([{ id: 'ep-9' }]))).to.equal(shelves)
    expect(applyEpisodesUpdatedToShelves(shelves, makePayload([{ id: 'ep-1' }], 'pod-2'))).to.equal(shelves)
  })
})
