import BatchLibraryItemMapDetailsPanel from '@/components/widgets/batch-edit/BatchLibraryItemMapDetailsPanel'
import GlobalToastContainer from '@/components/widgets/GlobalToastContainer'
import { ToastProvider } from '@/contexts/ToastContext'

const PILL = '[cy-id$="-pill-0"]'

function addSeriesWithSequence(sequence: string) {
  cy.mount(
    <ToastProvider>
      <BatchLibraryItemMapDetailsPanel
        isPodcast={false}
        libraryItems={[]}
        availableAuthors={[]}
        availableNarrators={[]}
        availableGenres={[]}
        availableTags={[]}
        availableSeries={[]}
        onApply={cy.stub().as('apply')}
      />
      <GlobalToastContainer />
    </ToastProvider>
  )

  // Enable the series field
  cy.contains('[cy-id="label"]', 'Series')
    .invoke('attr', 'for')
    .then((id) => {
      cy.get(`[id="${id}"]`).parents().filter(':has(input[type="checkbox"])').first().find('input[type="checkbox"]').click({ force: true })
      cy.get(`[id="${id}"]`).should('not.be.disabled').type('New Series{enter}')
    })
  cy.get(PILL).find('input').type(`${sequence}{enter}`)
}

describe('<BatchLibraryItemMapDetailsPanel /> series sequence', () => {
  it('refuses a sequence containing a space', () => {
    addSeriesWithSequence('1 2')

    cy.contains('Series sequence cannot contain spaces').should('be.visible')
    cy.get(PILL).find('input').should('have.value', '1 2')
  })

  it('applies a sequence without spaces', () => {
    addSeriesWithSequence('2')
    cy.contains('button', /^Apply$/).click()

    cy.get('@apply').its('firstCall.args.0.series.0').should('include', { name: 'New Series', sequence: '2' })
  })
})
