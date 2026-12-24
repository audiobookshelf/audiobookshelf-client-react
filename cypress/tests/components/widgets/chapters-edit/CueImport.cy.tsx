import CueImport from '@/components/widgets/chapters-edit/CueImport'

const sheet = 'TRACK 01 AUDIO\nTITLE "Intro"\nINDEX 01 00:00:00\nTRACK 02 AUDIO\nINDEX 01 01:23:15'

function selectCue(text: string) {
  cy.get('input[type=file][accept=".cue"]').selectFile({ contents: Cypress.Buffer.from(text), fileName: 'book.cue' }, { force: true })
}

describe('CueImport', () => {
  beforeEach(() => {
    cy.mount(<CueImport mediaDuration={120} onApply={cy.spy().as('apply')} />)
  })

  it('previews the file without applying, supports reselecting it after Cancel and applies once', () => {
    selectCue(sheet)
    cy.contains('book.cue').should('be.visible')
    cy.contains('2 chapters found').should('be.visible')
    cy.contains('Intro').should('be.visible')
    cy.contains('01:23.200').should('be.visible')
    cy.contains('Track 2').should('be.visible')
    cy.contains('button', 'Cancel').click()
    cy.get('[role=dialog]').should('not.exist')
    cy.get('@apply').should('not.have.been.called')

    selectCue(sheet)
    cy.contains('button', 'Apply chapters').click()
    cy.get('[role=dialog]').should('not.exist')
    cy.get('@apply').should('have.been.calledOnceWithExactly', [
      { id: 0, title: 'Intro', start: 0, end: 83.2 },
      { id: 1, title: 'Track 2', start: 83.2, end: 120 }
    ])
  })

  it('disables Apply for empty, malformed and unrelated files without reusing a previous preview', () => {
    selectCue(sheet)
    cy.contains('button', 'Cancel').click()
    for (const text of ['', 'TRACK 01 AUDIO\nINDEX 01 00:00:AA', 'unrelated text']) {
      selectCue(text)
      cy.get('[role=alert]').should('contain', 'No chapters found')
      cy.contains('button', 'Apply chapters').should('be.disabled')
      cy.contains('Intro').should('not.exist')
      cy.contains('button', 'Cancel').click()
    }
    cy.get('@apply').should('not.have.been.called')
  })

  it('reports skipped tracks before replacing the list', () => {
    selectCue(sheet + '\nTRACK 03 AUDIO')
    cy.contains('Skipped 1 track').should('be.visible')
    cy.contains('button', 'Apply chapters').should('be.enabled')
  })
})
