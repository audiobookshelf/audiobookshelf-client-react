import ChaptersModalTable from '@/components/widgets/chapters-edit/ChaptersModalTable'
import ToastContainer from '@/components/widgets/ToastContainer'
import { ToastProvider, useGlobalToast } from '@/contexts/ToastContext'
import type { EditableChapter } from '@/lib/chapters/chapterEditorUtils'

const chapters: EditableChapter[] = [
  { id: 0, start: 0, end: 90, title: 'Intro', clientKey: 'ch-0' },
  { id: 1, start: 90, end: 3600, title: 'Chapter 2', clientKey: 'ch-1' }
]

function Toasts() {
  const { toasts, removeToast } = useGlobalToast()
  return <ToastContainer toasts={toasts} onRemove={removeToast} />
}

function mountTable(selectedChapterId: string, elapsedTime: number) {
  cy.mount(
    <ToastProvider>
      <Toasts />
      <ChaptersModalTable
        chapters={chapters}
        dirtyBaseline={new Map()}
        mediaDuration={3600}
        addChapterInput=""
        bulkChapterCount={1}
        selectedKeys={new Set()}
        preview={{
          selectedChapterId,
          isPlayingChapter: true,
          isLoadingChapter: false,
          elapsedTime,
          playChapter: cy.spy().as('playChapter'),
          destroyAudioEl: cy.spy().as('destroyAudioEl')
        }}
        tracks={[{ startOffset: 0, duration: 3600 }]}
        onAddChapterInputChange={cy.stub()}
        onBulkChapterCountChange={cy.stub()}
        onAddChapter={cy.stub()}
        onToggleAllSelected={cy.stub()}
        onChapterCheckedChange={cy.stub()}
        onChapterStartChange={cy.spy().as('onStartChange')}
        onChapterTitleDraft={cy.stub()}
        onChapterTitleCommit={cy.stub()}
        onChapterRemove={cy.stub()}
        onChapterInsertBelow={cy.stub()}
        onRemoveSelected={cy.stub()}
      />
    </ToastProvider>
  )
}

describe('<ChaptersModalTable /> elapsed preview counter', () => {
  it('stops playback and moves the start by the elapsed seconds minus one', () => {
    mountTable('ch-1', 5)

    cy.contains('button', '5s').click()
    cy.get('@destroyAudioEl').should('have.been.calledOnce')
    cy.get('@onStartChange').should('have.been.calledOnceWithExactly', 1, 94)
    cy.contains('Chapter start moved forward by 4 seconds').should('be.visible')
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
      cy.contains('Chapter start moved').should('not.exist')
    })
  }

  it('does not change times when playback is stopped with the pause button', () => {
    mountTable('ch-1', 5)

    cy.get('button[aria-label="Pause chapter playback"]').filter(':contains("pause")').click()
    cy.get('@playChapter').should('have.been.calledOnce')
    cy.get('@onStartChange').should('not.have.been.called')
  })
})
