import ChaptersModalTable from '@/components/widgets/chapters-edit/ChaptersModalTable'
import ToastContainer from '@/components/widgets/ToastContainer'
import { ToastProvider, useGlobalToast } from '@/contexts/ToastContext'
import { useChapterPreviewAudio } from '@/hooks/useChapterPreviewAudio'
import { updateChapterStart, type EditableChapter } from '@/lib/chapters/chapterEditorUtils'
import type { AudioTrack } from '@/types/api'
import { useState, type ComponentProps } from 'react'

const chapters: EditableChapter[] = [
  { id: 0, start: 0, end: 90, title: 'Intro', clientKey: 'ch-0' },
  { id: 1, start: 90, end: 3600, title: 'Chapter 2', clientKey: 'ch-1' }
]

function Toasts() {
  const { toasts, removeToast } = useGlobalToast()
  return <ToastContainer toasts={toasts} onRemove={removeToast} />
}

const noop = () => {}

function Table(props: Pick<ComponentProps<typeof ChaptersModalTable>, 'chapters' | 'preview' | 'onChapterStartChange'>) {
  return (
    <>
      <Toasts />
      <ChaptersModalTable
        dirtyBaseline={new Map()}
        mediaDuration={3600}
        addChapterInput=""
        bulkChapterCount={1}
        selectedKeys={new Set()}
        tracks={[{ startOffset: 0, duration: 3600 }]}
        onAddChapterInputChange={noop}
        onBulkChapterCountChange={noop}
        onAddChapter={noop}
        onToggleAllSelected={noop}
        onChapterCheckedChange={noop}
        onChapterTitleDraft={noop}
        onChapterTitleCommit={noop}
        onChapterRemove={noop}
        onChapterInsertBelow={noop}
        onRemoveSelected={noop}
        {...props}
      />
    </>
  )
}

function mountTable(selectedChapterId: string, elapsedTime: number) {
  cy.mount(
    <ToastProvider>
      <Table
        chapters={chapters}
        preview={{
          selectedChapterId,
          isPlayingChapter: true,
          isLoadingChapter: false,
          elapsedTime,
          previewStart: chapters.find((chapter) => chapter.clientKey === selectedChapterId)?.start ?? null,
          playChapter: cy.spy().as('playChapter'),
          destroyAudioEl: cy.spy().as('destroyAudioEl')
        }}
        onChapterStartChange={cy.spy().as('onStartChange')}
      />
    </ToastProvider>
  )
}

const previewTracks = [{ index: 1, startOffset: 0, duration: 3600, contentUrl: '/preview.mp3' }] as AudioTrack[]

/** Uses the real preview hook and keeps start edits, like the chapter editor does. */
function LiveTable({ onStartChange }: { onStartChange: (id: number, start: number) => void }) {
  const [liveChapters, setLiveChapters] = useState(chapters)
  const preview = useChapterPreviewAudio({ tracks: previewTracks })
  return (
    <Table
      chapters={liveChapters}
      preview={preview}
      onChapterStartChange={(id, start) => {
        onStartChange(id, start)
        setLiveChapters((prev) => updateChapterStart(prev, id, start))
      }}
    />
  )
}

describe('<ChaptersModalTable /> elapsed preview counter', () => {
  it('stops playback and moves the start by the elapsed seconds minus one', () => {
    mountTable('ch-1', 5)

    cy.contains('button', '5s').click()
    cy.get('@destroyAudioEl').should('have.been.calledOnce')
    cy.get('@onStartChange').should('have.been.calledOnceWithExactly', 1, 94)
    cy.contains('Chapter start set to 00:01:34').should('be.visible')
  })

  for (const [name, key, elapsed] of [
    ['after one second', 'ch-1', 1],
    ['before one second has passed', 'ch-1', 0],
    ['on the first chapter', 'ch-0', 5]
  ] as const) {
    it(`only stops playback ${name}`, () => {
      mountTable(key, elapsed)

      cy.contains('button', `${elapsed}s`).click()
      cy.get('@destroyAudioEl').should('have.been.calledOnce')
      cy.get('@onStartChange').should('not.have.been.called')
      cy.contains('Chapter start set').should('not.exist')
    })
  }

  it('measures from where the preview began when the start is edited during playback', () => {
    cy.intercept('/preview.mp3', { statusCode: 404 })
    cy.clock(Date.now(), ['Date', 'setInterval', 'clearInterval'])
    cy.mount(
      <ToastProvider>
        <LiveTable onStartChange={cy.spy().as('onStartChange')} />
      </ToastProvider>
    )

    cy.get('button[aria-label="Listen to beginning of chapter"]').eq(1).click()
    cy.get('#chapter-audio').trigger('play', { force: true })
    cy.contains('button', '0s').should('be.visible')
    for (let i = 0; i < 5; i++) {
      cy.get('button[aria-label="Add 1 second"]').eq(1).click()
    }
    cy.get('@onStartChange').should('have.been.calledWithExactly', 1, 95)
    cy.tick(10000)
    cy.contains('button', '10s').click()

    cy.get('@onStartChange').its('lastCall.args').should('deep.equal', [1, 99])
    cy.contains('Chapter start set to 00:01:39').should('be.visible')
    cy.get('#chapter-audio').should('not.exist')
  })

  it('does not change times when playback is stopped with the pause button', () => {
    mountTable('ch-1', 5)

    cy.get('button[aria-label="Pause chapter playback"]').filter(':contains("pause")').click()
    cy.get('@playChapter').should('have.been.calledOnce')
    cy.get('@onStartChange').should('not.have.been.called')
  })
})
