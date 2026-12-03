import { EPISODE_DOWNLOAD_QUEUE_BATCH_MS, usePodcastDownloadQueueState } from '@/hooks/usePodcastDownloadQueueState'
import type { PodcastEpisodeDownload } from '@/types/api'
import { useRef } from 'react'

function makeDownload(id: string, libraryItemId = 'pod-1'): PodcastEpisodeDownload {
  return {
    id,
    episodeDisplayTitle: `Episode ${id}`,
    url: `https://example.com/${id}.mp3`,
    libraryItemId,
    libraryId: 'lib-1',
    isFinished: false,
    failed: false,
    appendRandomId: false,
    createdAt: 1000,
    podcastTitle: 'Test Podcast',
    podcastExplicit: false
  }
}

function QueueStateProbe({ keepQueuedItems = false }: { keepQueuedItems?: boolean }) {
  const renderCountRef = useRef(0)
  renderCountRef.current += 1

  const { episodesDownloading, episodeDownloadsQueued, enqueueDownload, startDownload, finishDownload, clearQueuedDownloads } =
    usePodcastDownloadQueueState({ keepQueuedItems })

  return (
    <div>
      <span data-cy="render-count">{renderCountRef.current}</span>
      <span data-cy="downloading-ids">{episodesDownloading.map((d) => d.id).join(',')}</span>
      <span data-cy="queued-ids">{episodeDownloadsQueued.map((d) => d.id).join(',')}</span>

      <button
        type="button"
        data-cy="enqueue-burst"
        onClick={() => {
          enqueueDownload(makeDownload('1'))
          enqueueDownload(makeDownload('2'))
          enqueueDownload(makeDownload('3'))
          enqueueDownload(makeDownload('2'))
        }}
      >
        Enqueue burst
      </button>

      <button
        type="button"
        data-cy="enqueue-then-start"
        onClick={() => {
          enqueueDownload(makeDownload('1'))
          enqueueDownload(makeDownload('2'))
          startDownload(makeDownload('1'))
        }}
      >
        Enqueue then start
      </button>

      <button type="button" data-cy="finish-1" onClick={() => finishDownload(makeDownload('1'))}>
        Finish 1
      </button>

      <button
        type="button"
        data-cy="enqueue-two-pods-and-clear-one"
        onClick={() => {
          enqueueDownload(makeDownload('1', 'pod-1'))
          enqueueDownload(makeDownload('2', 'pod-2'))
          clearQueuedDownloads('pod-1')
        }}
      >
        Clear pod-1
      </button>
    </div>
  )
}

describe('usePodcastDownloadQueueState', () => {
  it('batches a burst of enqueueDownload calls into a single re-render and deduplicates by id', () => {
    cy.mount(<QueueStateProbe />)
    cy.get('[data-cy="render-count"]').should('have.text', '1')

    cy.get('[data-cy="enqueue-burst"]').click()
    cy.wait(EPISODE_DOWNLOAD_QUEUE_BATCH_MS + 50)

    cy.get('[data-cy="queued-ids"]').should('have.text', '1,2,3')
    cy.get('[data-cy="render-count"]').should('have.text', '2')
  })

  it('flushes pending queued items before startDownload and removes finished items', () => {
    cy.mount(<QueueStateProbe />)

    cy.get('[data-cy="enqueue-then-start"]').click()
    cy.get('[data-cy="downloading-ids"]').should('have.text', '1')
    cy.get('[data-cy="queued-ids"]').should('have.text', '2')

    // Ensure the timer doesn't re-add item 1 after it started
    cy.wait(EPISODE_DOWNLOAD_QUEUE_BATCH_MS + 50)
    cy.get('[data-cy="queued-ids"]').should('have.text', '2')

    cy.get('[data-cy="finish-1"]').click()
    cy.get('[data-cy="downloading-ids"]').should('have.text', '')
    cy.get('[data-cy="queued-ids"]').should('have.text', '2')
  })

  it('flushes pending queued items before clearing by libraryItemId', () => {
    cy.mount(<QueueStateProbe />)

    cy.get('[data-cy="enqueue-two-pods-and-clear-one"]').click()
    cy.get('[data-cy="queued-ids"]').should('have.text', '2')

    cy.wait(EPISODE_DOWNLOAD_QUEUE_BATCH_MS + 50)
    cy.get('[data-cy="queued-ids"]').should('have.text', '2')
  })
})
