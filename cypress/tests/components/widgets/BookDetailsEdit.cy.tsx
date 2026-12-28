import BookDetailsEdit from '@/components/widgets/BookDetailsEdit'
import GlobalToastContainer from '@/components/widgets/GlobalToastContainer'
import { ToastProvider } from '@/contexts/ToastContext'
import { BookLibraryItem } from '@/types/api'

const ERROR = 'Series sequence cannot contain spaces'
const PILL = '[cy-id$="-pill-0"]'

function mountWithSeries(series: { id: string; name: string; sequence: string }[]) {
  const libraryItem = { id: 'li1', media: { tags: [], metadata: { title: 'Book', authors: [], genres: [], narrators: [], series } } }

  cy.mount(
    <ToastProvider>
      <BookDetailsEdit
        libraryItem={libraryItem as unknown as BookLibraryItem}
        availableAuthors={[]}
        availableNarrators={[]}
        availableGenres={[]}
        availableTags={[]}
        availableSeries={[{ value: 's2', content: 'Other Series' }]}
      />
      <GlobalToastContainer />
    </ToastProvider>
  )
}

function editSequence(text: string) {
  cy.get(PILL).find('[aria-label="Edit"]').click({ force: true })
  cy.get(PILL).find('input').type(`{selectall}{backspace}${text}{enter}`)
}

describe('<BookDetailsEdit /> series sequence', () => {
  const series = [{ id: 's1', name: 'My Series', sequence: '1' }]

  for (const [label, sequence] of [
    ['a space', '1 2'],
    ['a non-breaking space', '1\u00a02'],
    ['an ideographic space', '1\u30002']
  ]) {
    it(`refuses a sequence containing ${label}`, () => {
      mountWithSeries(series)
      editSequence(sequence)

      cy.contains(ERROR).should('be.visible')
      cy.get(PILL).find('input').should('have.value', sequence).and('have.focus')
    })
  }

  for (const [typed, saved] of [
    ['2.5', 'My Series #2.5'],
    ['1-3,5', 'My Series #1-3,5'],
    ['  4  ', 'My Series #4'],
    ['', 'My Series']
  ]) {
    it(`saves the sequence "${typed}"`, () => {
      mountWithSeries(series)
      editSequence(typed)

      cy.get(PILL).find('input').should('not.exist')
      cy.get(PILL).find('span').last().should('have.text', saved)
      cy.contains(ERROR).should('not.exist')
    })
  }

  it('does not check the series name', () => {
    mountWithSeries([])
    cy.get('input[role="combobox"]').eq(1).type('A Long Series Name{enter}')
    cy.get(PILL).find('input').type('7{enter}')

    cy.get(PILL).should('contain.text', 'A Long Series Name #7')
    cy.contains(ERROR).should('not.exist')
  })

  it('does not add a new series whose sequence has a space', () => {
    mountWithSeries([])
    cy.get('input[role="combobox"]').eq(1).type('New Series{enter}')
    cy.get(PILL).find('input').type('1 2{enter}')

    cy.contains(ERROR).should('be.visible')
    cy.get(PILL).find('[aria-label="Cancel edit"]').click()
    cy.get(PILL).should('not.exist')
  })

  it('refuses to re-save a stored sequence that has a space', () => {
    mountWithSeries([{ id: 's1', name: 'My Series', sequence: '1 2' }])
    cy.get(PILL).find('[aria-label="Edit"]').click({ force: true })
    cy.get(PILL).find('[aria-label="Save edit"]').click()

    cy.contains(ERROR).should('be.visible')
    cy.get(PILL).find('input').should('have.value', '1 2')
  })

  it('stays in edit mode when the input is clicked', () => {
    mountWithSeries(series)
    cy.get(PILL).find('[aria-label="Edit"]').click({ force: true })
    cy.get(PILL).find('input').should('have.focus').click()

    cy.get(PILL).find('input').should('have.focus')
  })

  it('saves with the save button', () => {
    mountWithSeries(series)
    cy.get(PILL).find('[aria-label="Edit"]').click({ force: true })
    cy.get(PILL).find('input').type('{selectall}3')
    cy.get(PILL).find('[aria-label="Save edit"]').click()

    cy.get(PILL).should('contain.text', 'My Series #3')
    cy.get('input[role="combobox"]').eq(1).should('have.focus')
  })

  it('leaves no error ring after a refused edit is abandoned', () => {
    mountWithSeries(series)
    editSequence('1 2')
    cy.contains(ERROR).should('be.visible')
    cy.get(PILL).find('input').blur()

    cy.get(PILL).find('input').should('not.exist')
    cy.get(PILL).should('contain.text', 'My Series #1').and('not.have.class', 'ring-error')
  })
})
