import SlateEditor from '@/components/ui/SlateEditor'
import { useDetailsEdit } from '@/hooks/useDetailsEdit'
import { useMemo } from 'react'

const getEditable = () => cy.get('[cy-id="slate-editor"] [contenteditable="true"]')

const extractNoAuthor = () => ''

function DetailsDescriptionHarness({ initialDescription }: { initialDescription?: string }) {
  const metadata = useMemo(() => ({ title: 'Test Book', description: initialDescription }), [initialDescription])
  const tags = useMemo(() => [] as string[], [])
  const { initialDetails, updateField, dirtyFields, changes } = useDetailsEdit({
    metadata,
    tags,
    libraryItemId: 'item-1',
    ref: null,
    extractAuthor: extractNoAuthor
  })

  return (
    <div>
      <SlateEditor
        srcContent={initialDetails.description || ''}
        onUpdate={updateField('description')}
        dirty={dirtyFields.has('description')}
        label="Description"
      />
      <div data-cy="dirty-state">{dirtyFields.has('description') ? 'dirty' : 'clean'}</div>
      <div data-cy="has-changes">{changes.hasChanges ? 'changed' : 'unchanged'}</div>
    </div>
  )
}

describe('<SlateEditor />', () => {
  describe('HTML loading and normalization', () => {
    it('renders inline-only HTML (e.g. Audible summaries with b/i/br and no paragraphs)', () => {
      const audibleSummary =
        '<b>A stunning new work.<br /><br />NAMED A MOST ANTICIPATED BOOK: <i>Town &amp; Country</i></b><br /><br />Moving through <i>This Is Where the Serpent Lives</i>.'
      const onUpdate = cy.stub().as('onUpdate')

      cy.mount(<SlateEditor label="Description" srcContent={audibleSummary} onUpdate={onUpdate} />)

      getEditable().within(() => {
        cy.get('p').should('have.length', 1)
        cy.get('strong').should('contain.text', 'A stunning new work.')
        cy.get('em').should('contain.text', 'Town & Country')
        cy.get('em').should('contain.text', 'This Is Where the Serpent Lives')
        cy.contains('Moving through').should('exist')
      })

      cy.get('@onUpdate').should('not.have.been.called')
    })

    it('renders plain text wrapped in a paragraph', () => {
      cy.mount(<SlateEditor srcContent="Just a plain text description" />)

      getEditable().within(() => {
        cy.get('p').should('have.length', 1).and('contain.text', 'Just a plain text description')
      })
    })

    it('renders plain text containing inline HTML tags', () => {
      const src = 'This third volume in <i>The Lymond Chronicles</i> is a classic.'

      cy.mount(<SlateEditor srcContent={src} />)

      getEditable().within(() => {
        cy.get('p').should('have.length', 1)
        cy.get('em').should('contain.text', 'The Lymond Chronicles')
        cy.contains('This third volume in').should('exist')
        cy.contains('is a classic.').should('exist')
      })
    })

    it('wraps top-level inline runs around block elements into separate paragraphs', () => {
      const src = '<b>Intro</b><p>Body paragraph</p><i>Outro</i>'

      cy.mount(<SlateEditor srcContent={src} />)

      getEditable().within(() => {
        cy.get('p').should('have.length', 3)
        cy.get('p').eq(0).find('strong').should('contain.text', 'Intro')
        cy.get('p').eq(1).should('contain.text', 'Body paragraph')
        cy.get('p').eq(2).find('em').should('contain.text', 'Outro')
      })
    })

    it('preserves trailing plain text after a block element', () => {
      cy.mount(<SlateEditor srcContent="<p>First paragraph</p> trailing text" />)

      getEditable().within(() => {
        cy.get('p').should('have.length', 2)
        cy.get('p').eq(0).should('contain.text', 'First paragraph')
        cy.get('p').eq(1).should('contain.text', 'trailing text')
      })
    })

    it('wraps a top-level inline link in a paragraph', () => {
      cy.mount(<SlateEditor srcContent='<a href="https://example.com">Read more</a>' />)

      getEditable().within(() => {
        cy.get('p').should('have.length', 1)
        cy.get('p a').should('have.attr', 'href', 'https://example.com').and('contain.text', 'Read more')
      })
    })

    it('ignores whitespace-only text between block elements', () => {
      cy.mount(<SlateEditor srcContent="<p>One</p>   <p>Two</p>" />)

      getEditable().within(() => {
        cy.get('p').should('have.length', 2)
        cy.get('p').eq(0).should('contain.text', 'One')
        cy.get('p').eq(1).should('contain.text', 'Two')
      })
    })

    it('renders block HTML lists and multiple paragraphs', () => {
      cy.mount(<SlateEditor srcContent="<p>Summary</p><ul><li>Alpha</li><li>Beta</li></ul>" />)

      getEditable().within(() => {
        cy.get('p').should('have.length', 1).and('contain.text', 'Summary')
        cy.get('ul li').should('have.length', 2)
        cy.get('ul li').eq(0).should('contain.text', 'Alpha')
        cy.get('ul li').eq(1).should('contain.text', 'Beta')
      })
    })

    it('falls back to a focusable empty paragraph for empty HTML descriptions', () => {
      const emptyInputs = ['', '   ', '<p></p>', '<b></b>', '<br/>']

      cy.wrap(emptyInputs).each((srcContent: string) => {
        cy.mount(<SlateEditor srcContent={srcContent} />)

        getEditable().find('p').should('have.length', 1)
        getEditable().click().type('Typed text')
        getEditable().should('contain.text', 'Typed text')
      })
    })
  })

  describe('dirty tracking and onUpdate stability', () => {
    it('does not call onUpdate on initial load for block HTML', () => {
      const src = '<p>First paragraph</p><p>Second paragraph</p>'
      const onUpdate = cy.stub().as('onUpdate')

      cy.mount(<SlateEditor srcContent={src} onUpdate={onUpdate} />)

      getEditable().should('contain.text', 'First paragraph')
      cy.get('@onUpdate').should('not.have.been.called')
    })

    it('emits updated HTML on edit and restores original srcContent when reverted', () => {
      const src = '<b>Bold lead</b><br/><br/><i>Italic tail</i>'
      const onUpdate = cy.stub().as('onUpdate')

      cy.mount(<SlateEditor srcContent={src} onUpdate={onUpdate} />)

      getEditable().should('contain.text', 'Bold lead')
      cy.get('@onUpdate').should('not.have.been.called')

      // Type a character, then delete it back to the original content
      getEditable().click().type('X')
      cy.get('@onUpdate').should('have.been.called')
      cy.get('@onUpdate').its('lastCall.args.0').should('not.equal', src).and('include', 'X')

      getEditable().type('{backspace}')
      cy.get('@onUpdate').its('lastCall.args.0').should('equal', src)
    })

    it('keeps useDetailsEdit clean on load, dirty on edit, and clean on revert across description formats', () => {
      const cases: Array<{ label: string; description?: string }> = [
        { label: 'undefined', description: undefined },
        { label: 'empty string', description: '' },
        { label: 'empty paragraph HTML', description: '<p></p>' },
        { label: 'plain text', description: 'Plain description' },
        { label: 'Audible inline HTML', description: '<b>Bold lead</b><br/><br/><i>Italic tail</i>' },
        { label: 'adjacent identical marks', description: '<p><b>One</b><b>Two</b></p>' },
        { label: 'multi-paragraph HTML', description: '<p>First</p><p>Second</p>' }
      ]

      cy.wrap(cases).each((testCase: { label: string; description?: string }) => {
        cy.mount(<DetailsDescriptionHarness initialDescription={testCase.description} />)

        cy.get('[data-cy="dirty-state"]').should('have.text', 'clean')
        cy.get('[data-cy="has-changes"]').should('have.text', 'unchanged')

        getEditable().click().type('X')
        cy.get('[data-cy="dirty-state"]').should('have.text', 'dirty')
        cy.get('[data-cy="has-changes"]').should('have.text', 'changed')

        getEditable().type('{backspace}')
        cy.get('[data-cy="dirty-state"]').should('have.text', 'clean')
        cy.get('[data-cy="has-changes"]').should('have.text', 'unchanged')
      })
    })
  })
})
