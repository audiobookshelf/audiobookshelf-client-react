import EreaderTocDrawer from '@/components/ereader/EreaderTocDrawer'

function mountDrawer(isOpen: boolean) {
  cy.mount(
    <EreaderTocDrawer
      isOpen={isOpen}
      shellClass=""
      items={[{ id: '1', label: 'Chapter one', href: 'c1.xhtml' }]}
      supportsSearch
      searchQuery=""
      searchResults={[]}
      isSearchMode={false}
      isSearchPending={false}
      searchProgress={null}
      onSearch={() => {}}
      onClose={() => {}}
      onGoTo={() => {}}
      onGoToSearchResult={() => {}}
      theme="dark"
    />
  )
}

describe('<EreaderTocDrawer />', () => {
  it('is inert while closed, so its hidden controls cannot take focus', () => {
    mountDrawer(false)
    cy.get('aside').should('have.attr', 'inert')
    cy.get('input[type="search"]').then(($input) => $input[0].focus())
    cy.get('input[type="search"]').should('not.be.focused')
  })

  it('is not inert while open', () => {
    mountDrawer(true)
    cy.get('aside').should('not.have.attr', 'inert')
    cy.get('input[type="search"]').focus().should('be.focused')
  })
})
