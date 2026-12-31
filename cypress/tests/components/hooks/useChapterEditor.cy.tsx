import { updateChaptersAction } from '@/app/actions/chapterActions'
import { getExpandedLibraryItemAction } from '@/app/actions/mediaActions'
import ChaptersModalTable from '@/components/widgets/chapters-edit/ChaptersModalTable'
import { SocketContext, type SocketContextType } from '@/contexts/SocketContext'
import { ToastProvider } from '@/contexts/ToastContext'
import { useChapterEditor } from '@/hooks/useChapterEditor'
import type { BookLibraryItem, Chapter } from '@/types/api'
import { stubServerAction } from '../../../support/stubServerAction'

// U+2003 em space, used to indent sub-chapters
const EM = '\u2003'

function makeItem(titles: string[]): BookLibraryItem {
  const chapters: Chapter[] = titles.map((title, i) => ({ id: i, start: i * 100, end: (i + 1) * 100, title }))
  return { id: 'item-1', mediaType: 'book', media: { id: 'media-1', duration: 1000, chapters, tracks: [], metadata: {} } } as unknown as BookLibraryItem
}

function Editor({ item }: { item: BookLibraryItem }) {
  const editor = useChapterEditor({ initialLibraryItem: item })
  return (
    <>
      <ChaptersModalTable
        chapters={editor.newChapters}
        dirtyBaseline={editor.dirtyBaseline}
        mediaDuration={editor.mediaDuration}
        addChapterInput={editor.addChapterInput}
        bulkChapterCount={editor.bulkChapterCount}
        selectedKeys={editor.selectedKeys}
        preview={editor.preview}
        tracks={editor.tracks}
        titleResetKey={editor.titleResetKey}
        onAddChapterInputChange={editor.setAddChapterInput}
        onBulkChapterCountChange={editor.setBulkChapterCount}
        onAddChapter={editor.handleAddChapterFromInput}
        onToggleAllSelected={editor.handleToggleAllChaptersSelected}
        onChapterCheckedChange={editor.handleChapterCheckedChange}
        onChapterStartChange={editor.handleChapterStartChange}
        onChapterTitleDraft={editor.handleChapterTitleDraft}
        onChapterTitleCommit={editor.handleChapterTitleCommit}
        onChapterRemove={editor.handleChapterRemove}
        onChapterInsertBelow={editor.handleChapterInsertBelow}
        onRemoveSelected={editor.handleRemoveSelected}
      />
      <button disabled={!editor.hasChanges} onClick={() => editor.handleSave()}>
        Save chapters
      </button>
    </>
  )
}

function mountEditor(titles: string[]) {
  stubServerAction(updateChaptersAction, async () => ({ success: true, updated: true })).as('update')
  stubServerAction(getExpandedLibraryItemAction, async () => makeItem(titles))
  cy.mount(
    <SocketContext.Provider value={{ socket: null } as unknown as SocketContextType}>
      <ToastProvider>
        <Editor item={makeItem(titles)} />
      </ToastProvider>
    </SocketContext.Provider>
  )
}

const titleInput = (row: number) => cy.get('tbody tr').eq(row).find('[cy-id="text-input-field"]').last()
const saveButton = () => cy.contains('button', 'Save chapters')
const addInput = () => cy.get('input[placeholder]').last()

function savedTitles() {
  return cy.get('@update').should('have.been.calledOnce').its('firstCall.args.1').then((chapters) => (chapters as unknown as Chapter[]).map((c) => c.title))
}

describe('useChapterEditor title whitespace', () => {
  it('counts added leading whitespace as a change, keeps it on blur and saves it', () => {
    mountEditor(['Part One', 'Section'])
    saveButton().should('be.disabled')

    titleInput(1).type(`{moveToStart}${EM}${EM}`)
    saveButton().should('be.enabled')
    titleInput(1).blur()
    titleInput(1).should('have.value', `${EM}${EM}Section`)
    saveButton().should('be.enabled').click()

    savedTitles().should('deep.equal', ['Part One', `${EM}${EM}Section`])
  })

  it('saves leading whitespace of a still focused field and trims trailing whitespace', () => {
    mountEditor(['Part One', 'Section'])

    titleInput(1).type(`{moveToStart}\u3000{moveToEnd} ${EM}`)
    saveButton().then(($button) => $button[0].click())

    savedTitles().should('deep.equal', ['Part One', '\u3000Section'])
  })

  it('counts removed leading whitespace as a change', () => {
    mountEditor(['Part One', `${EM}Section`])
    titleInput(1).should('have.value', `${EM}Section`)
    saveButton().should('be.disabled')

    titleInput(1).type('{moveToStart}{del}').blur()
    saveButton().click()

    savedTitles().should('deep.equal', ['Part One', 'Section'])
  })

  it('does not count added trailing whitespace as a change', () => {
    mountEditor(['Part One', `${EM}Section`])

    titleInput(1).type(` ${EM}`).blur()

    titleInput(1).should('have.value', `${EM}Section`)
    saveButton().should('be.disabled')
  })

  it('rejects a whitespace-only title', () => {
    mountEditor(['Part One', 'Section'])

    titleInput(1).clear().type(`${EM} ${EM}`).blur()
    titleInput(1).should('have.value', '')
    saveButton().click()

    cy.get('@update').should('not.have.been.called')
  })

  it('keeps leading whitespace when adding one chapter', () => {
    mountEditor(['Part One'])

    addInput().type(`${EM}Appendix  {enter}`)

    titleInput(1).should('have.value', `${EM}Appendix`)
    saveButton().click()
    savedTitles().should('deep.equal', ['Part One', `${EM}Appendix`])
  })

  it('keeps leading whitespace when adding numbered chapters', () => {
    mountEditor(['Part One'])

    cy.get('input[type="number"]').last().type('{selectall}2')
    addInput().type(`${EM}Section 09 {enter}`)

    titleInput(1).should('have.value', `${EM}Section 09`)
    titleInput(2).should('have.value', `${EM}Section 10`)
  })

  it('does not add a whitespace-only chapter', () => {
    mountEditor(['Part One'])

    addInput().type(`${EM}  {enter}`)

    cy.get('tbody tr').should('have.length', 1)
    saveButton().should('be.disabled')
  })
})
