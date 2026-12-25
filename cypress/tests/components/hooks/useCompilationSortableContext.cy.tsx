import type { SortableCompilationKind } from '@/contexts/SortableCompilationContext'
import { UserContext, type UserContextType } from '@/contexts/UserContext'
import { useCompilationSortableContext } from '@/hooks/useCompilationSortableContext'

function Probe({ kind, mobileReorderActive }: { kind: SortableCompilationKind; mobileReorderActive: boolean }) {
  const { showReorder, bookshelfOverlayMode } = useCompilationSortableContext('id-1', kind, mobileReorderActive, () => {})
  return <output>{`${showReorder} ${bookshelfOverlayMode}`}</output>
}

function mountProbe(kind: SortableCompilationKind, { userCanUpdate = false, touch = false, mobileReorderActive = false } = {}) {
  if (touch) {
    const matchMedia = window.matchMedia.bind(window)
    cy.stub(window, 'matchMedia').callsFake((query: string) => matchMedia(query.includes('hover') ? 'not all' : query))
  }

  cy.mount(
    <UserContext.Provider value={{ userCanUpdate } as UserContextType}>
      <Probe kind={kind} mobileReorderActive={mobileReorderActive} />
    </UserContext.Provider>
  )
}

describe('useCompilationSortableContext', () => {
  it('lets a user without the update permission reorder a playlist', () => {
    mountProbe('playlist')
    cy.get('output').should('have.text', 'true hover')
  })

  it('waits for the reorder toggle on touch devices', () => {
    mountProbe('playlist', { touch: true })
    cy.get('output').should('have.text', 'false hover')
  })

  it('pins the card overlay while reordering on touch devices', () => {
    mountProbe('playlist', { touch: true, mobileReorderActive: true })
    cy.get('output').should('have.text', 'true pinned')
  })

  it('keeps collections behind the update permission', () => {
    mountProbe('collection')
    cy.get('output').should('have.text', 'false hover')
  })

  it('lets a user with the update permission reorder a collection', () => {
    mountProbe('collection', { userCanUpdate: true })
    cy.get('output').should('have.text', 'true hover')
  })
})
