import GlobalToastContainer from '@/components/widgets/GlobalToastContainer'
import TwoStageMultiSelectMatchFieldEditor from '@/components/widgets/match/TwoStageMultiSelectMatchFieldEditor'
import { ToastProvider } from '@/contexts/ToastContext'

const PILL = '[cy-id$="-pill-0"]'

function mountEditor() {
  const onItemEdited = cy.stub().as('edited')

  cy.mount(
    <ToastProvider>
      <TwoStageMultiSelectMatchFieldEditor
        usageChecked
        onUsageChange={() => {}}
        selectedItems={[{ value: 's1', content: { value: 'My Series', modifier: '1' } }]}
        items={[]}
        onItemAdded={() => {}}
        onItemRemoved={() => {}}
        onItemEdited={onItemEdited}
        label="Series"
      />
      <GlobalToastContainer />
    </ToastProvider>
  )

  cy.get(PILL).find('[aria-label="Edit"]').click({ force: true })
}

describe('<TwoStageMultiSelectMatchFieldEditor /> series sequence', () => {
  it('refuses a sequence containing a space', () => {
    mountEditor()
    cy.get(PILL).find('input').type('{selectall}1 2{enter}')

    cy.contains('Series sequence cannot contain spaces').should('be.visible')
    cy.get(PILL).find('input').should('have.value', '1 2')
    cy.get('@edited').should('not.have.been.called')
  })

  it('saves a sequence without spaces', () => {
    mountEditor()
    cy.get(PILL).find('input').type('{selectall}2{enter}')

    cy.get('@edited').should('have.been.calledOnce')
  })
})
