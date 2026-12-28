import { fetchLibraryFilterDataAction } from '@/app/actions/libraryActions'
import LibrarySortSelect from '@/app/(main)/library/[library]/LibrarySortSelect'
import { LibraryProvider, useLibrary } from '@/contexts/LibraryContext'
import { SocketContext, type SocketContextType } from '@/contexts/SocketContext'
import { UserContext, type UserContextType } from '@/contexts/UserContext'
import { useBookshelfQuery } from '@/hooks/useBookshelfQuery'
import type { Library, LibraryFilterData } from '@/types/api'
import { PathnameContext, SearchParamsContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime'
import { startTransition, useEffect, useMemo, useState } from 'react'
import { stubServerAction } from '../../../support/stubServerAction'

const library = { id: 'lib-1', name: 'Books', mediaType: 'book', settings: {} } as unknown as Library
const STORAGE_KEY = 'librarySettings_lib-1'

/** Every query the bookshelf would load */
let queries: string[] = []
/** Every query string written to the URL */
let urls: string[] = []

function Bookshelf() {
  const { query } = useBookshelfQuery('items')
  const { isSettingsLoaded } = useLibrary()
  useEffect(() => {
    if (isSettingsLoaded) queries.push(query)
  }, [query, isSettingsLoaded])
  return <div cy-id="query">{query}</div>
}

/** Like Next's router, applies replaceState URLs to useSearchParams in a transition, which can finish late. */
function FakeRouter({ initialSearch, delayMs, children }: { initialSearch: string; delayMs: number; children: React.ReactNode }) {
  const [search, setSearch] = useState(initialSearch)
  useEffect(() => {
    const original = window.history.replaceState
    window.history.replaceState = (_data, _unused, url) => {
      const next = String(url).split('?')[1] ?? ''
      urls.push(next)
      if (delayMs) setTimeout(() => startTransition(() => setSearch(next)), delayMs)
      else startTransition(() => setSearch(next))
    }
    return () => {
      window.history.replaceState = original
    }
  }, [delayMs])
  const params = useMemo(() => new URLSearchParams(search), [search])
  return (
    <PathnameContext.Provider value="/library/lib-1/items">
      <SearchParamsContext.Provider value={params}>{children}</SearchParamsContext.Provider>
    </PathnameContext.Provider>
  )
}

function mountBookshelf(initialSearch: string, stored: object | null, delayMs: number) {
  queries = []
  urls = []
  localStorage.clear()
  if (stored) localStorage.setItem(STORAGE_KEY, JSON.stringify(stored))
  stubServerAction(fetchLibraryFilterDataAction, async () => ({}) as LibraryFilterData)
  cy.mount(
    <SocketContext.Provider value={{ socket: null, isConnected: false } as unknown as SocketContextType}>
      <UserContext.Provider value={{ serverSettings: {} } as unknown as UserContextType}>
        <FakeRouter initialSearch={initialSearch} delayMs={delayMs}>
          <LibraryProvider library={library}>
            <LibrarySortSelect />
            <Bookshelf />
          </LibraryProvider>
        </FakeRouter>
      </UserContext.Provider>
    </SocketContext.Provider>
  )
}

const addedAt = { orderBy: 'addedAt', orderDesc: true }
const URL_SEARCH = 'sort=media.metadata.publishedYear&desc=0&filter=authors.x'

function expectSettledOn(query: string) {
  cy.get('[cy-id="query"]').should('have.text', query)
  // Give a late URL update time to change the settings back
  cy.wait(600)
  cy.get('[cy-id="query"]').should('have.text', query)
}

describe('useBookshelfQuery', () => {
  for (const delayMs of [0, 200]) {
    describe(`when the router applies URL changes after ${delayMs}ms`, () => {
      it('keeps the sort and filter from the URL when the stored settings differ', () => {
        mountBookshelf(URL_SEARCH, addedAt, delayMs)
        expectSettledOn(URL_SEARCH)
        cy.then(() => {
          expect(urls).to.deep.equal([])
          expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).to.include({
            orderBy: 'media.metadata.publishedYear',
            orderDesc: false,
            filterBy: 'authors.x'
          })
        })
      })

      it('adds the stored sort to a URL that only has a filter, without dropping the filter', () => {
        const expected = 'sort=addedAt&desc=1&filter=authors.x'
        mountBookshelf('filter=authors.x', addedAt, delayMs)
        expectSettledOn(expected)
        cy.then(() => {
          expect(urls).to.deep.equal([expected])
          expect(queries).to.deep.equal(['sort=addedAt&desc=1', expected])
        })
      })

      it('writes the stored settings to a URL without params', () => {
        mountBookshelf('', addedAt, delayMs)
        expectSettledOn('sort=addedAt&desc=1')
        cy.then(() => expect(urls).to.deep.equal(['sort=addedAt&desc=1']))
      })

      it('keeps a sort picked from the dropdown', () => {
        const expected = 'sort=media.metadata.publishedYear&desc=1&filter=authors.x'
        mountBookshelf('filter=authors.x', addedAt, delayMs)
        expectSettledOn('sort=addedAt&desc=1&filter=authors.x')
        cy.get('button').first().click()
        cy.contains('Publish Year').click()
        expectSettledOn(expected)
        cy.then(() => expect(urls.at(-1)).to.equal(expected))
      })
    })
  }
})
