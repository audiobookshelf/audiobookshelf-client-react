import { useLogout } from '@/hooks/useLogout'
import { BASE_PATH_ATTRIBUTE } from '@/lib/basePath'
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime'

// The DOM typings in use do not include the Navigation API
type NavigateEvent = Event & { destination: { url: string } }

function LogoutButton() {
  const logout = useLogout()
  return <button onClick={() => logout()}>Sign out</button>
}

describe('useLogout', () => {
  let destinations: string[]
  let replace: Cypress.Agent<sinon.SinonStub>

  // Records where the page would go and keeps it from leaving the spec
  const onNavigate = (event: Event) => {
    destinations.push((event as NavigateEvent).destination.url)
    event.preventDefault()
  }

  const signOut = (redirectUrl: string | null) => {
    cy.intercept('POST', '**/internal-api/logout', { redirect_url: redirectUrl }).as('logout')
    replace = cy.stub()
    cy.mount(
      <AppRouterContext.Provider value={{ replace } as never}>
        <LogoutButton />
      </AppRouterContext.Provider>
    )
    cy.contains('button', 'Sign out').click()
    cy.wait('@logout')
  }

  beforeEach(() => {
    destinations = []
    document.documentElement.setAttribute(BASE_PATH_ATTRIBUTE, '/audiobookshelf')
    cy.window().then((win) => (win as unknown as { navigation: EventTarget }).navigation.addEventListener('navigate', onNavigate))
  })

  afterEach(() => {
    document.documentElement.removeAttribute(BASE_PATH_ATTRIBUTE)
    cy.window().then((win) => (win as unknown as { navigation: EventTarget }).navigation.removeEventListener('navigate', onNavigate))
  })

  it('tells the identity provider to return to the address the browser uses', () => {
    const serverRedirect = encodeURIComponent('http://localhost:3333/audiobookshelf/login')
    signOut(`https://idp.example.com/logout?id_token_hint=abc.def&post_logout_redirect_uri=${serverRedirect}`)

    cy.wrap(null).should(() => expect(destinations).to.have.length(1))
    cy.then(() => {
      const url = new URL(destinations[0])
      expect(url.origin + url.pathname).to.equal('https://idp.example.com/logout')
      expect(url.searchParams.get('id_token_hint')).to.equal('abc.def')
      expect(url.searchParams.get('post_logout_redirect_uri')).to.equal(`${window.location.origin}/audiobookshelf/login`)
    })
  })

  it('goes to the login page when there is no identity provider to visit', () => {
    signOut(null)

    cy.wrap(null).should(() => expect(replace).to.have.been.calledWith('/login'))
    cy.then(() => expect(destinations).to.have.length(0))
  })
})
