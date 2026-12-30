import ErrorFallback from '@/components/app/ErrorFallback'

describe('<ErrorFallback />', () => {
  it('shows the message and calls onRetry', () => {
    const onRetry = cy.stub().as('onRetry')
    cy.mount(<ErrorFallback error={new Error('boom')} onRetry={onRetry} />)

    cy.get('[role="alert"]').should('contain.text', 'Something went wrong')
    cy.contains('button', 'Retry').click()
    cy.get('@onRetry').should('have.been.calledOnce')
  })

  it('omits the back link when no backHref is given', () => {
    cy.mount(<ErrorFallback error={new Error('boom')} onRetry={() => {}} />)
    cy.get('a').should('not.exist')
  })

  it('renders the back link with the default label', () => {
    cy.mount(<ErrorFallback error={new Error('boom')} onRetry={() => {}} backHref="/library/lib-1" />)
    cy.contains('a', 'Library').should('have.attr', 'href', '/library/lib-1')
  })

  it('renders the back link with a custom label', () => {
    cy.mount(<ErrorFallback error={new Error('boom')} onRetry={() => {}} backHref="/" backLabel="Home" />)
    cy.contains('a', 'Home').should('have.attr', 'href', '/')
  })

  it('does not show error details to the user', () => {
    cy.mount(<ErrorFallback error={Object.assign(new Error('secret detail'), { digest: '12345' })} onRetry={() => {}} />)
    cy.get('[role="alert"]').should('not.contain.text', 'secret detail').and('not.contain.text', '12345')
  })
})
