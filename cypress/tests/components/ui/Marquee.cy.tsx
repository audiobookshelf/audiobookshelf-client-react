import { DomWrappingMarquee, MARQUEE_LOOP_COPY_CLASS, MARQUEE_LOOP_GAP_CLASS, MARQUEE_TRACK_CLASS } from '@/lib/marquee/domWrappingMarquee'

// <Marquee /> cannot be mounted here: this webpack build rejects its CSS module, which has only :global selectors.
// So load the real stylesheet as plain CSS and drive the same markup with DomWrappingMarquee.
const STYLESHEET = 'src/components/ui/Marquee.module.css'

const NAMES = ['Alexandra Montgomery', 'Bartholomew Featherstonehaugh', 'Christopher Vanderbilt']

function setReducedMotion(value: 'reduce' | 'no-preference') {
  cy.wrap(null).then(() =>
    Cypress.automation('remote:debugger:protocol', {
      command: 'Emulation.setEmulatedMedia',
      params: { features: [{ name: 'prefers-reduced-motion', value }] }
    })
  )
}

function Names({ names }: { names: string[] }) {
  return names.map((name) => (
    <a key={name} href="#" className="me-1">
      {name}
    </a>
  ))
}

function mountMarquee(names = NAMES) {
  cy.mount(
    <div style={{ width: 200, marginInlineStart: 20 }}>
      <div data-cy="marquee" className="relative min-w-0">
        <div className={`${MARQUEE_TRACK_CLASS} w-max whitespace-nowrap`}>
          <span className="inline-block">
            <Names names={names} />
          </span>
          <span className={`${MARQUEE_LOOP_GAP_CLASS} hidden whitespace-pre`}>{'\u00A0'.repeat(15)}</span>
          <span className={`${MARQUEE_LOOP_COPY_CLASS} hidden`}>
            <Names names={names} />
          </span>
        </div>
      </div>
      <button type="button">Next control</button>
    </div>
  )

  cy.readFile(STYLESHEET).then((css: string) => {
    cy.document().then((doc) => {
      const style = doc.createElement('style')
      style.dataset.cy = 'marquee-css'
      style.textContent = css.replace(/:global\(([^()]*)\)/g, '$1')
      doc.head.append(style)

      const container = doc.querySelector<HTMLElement>('[data-cy="marquee"]')!
      const segment = container.querySelector<HTMLElement>(`.${MARQUEE_TRACK_CLASS} > span`)!
      const loopCopy = container.querySelector<HTMLElement>(`.${MARQUEE_LOOP_COPY_CLASS}`)!
      new DomWrappingMarquee(container, segment, loopCopy).init()
    })
  })
}

function expectStartShown() {
  cy.get('[data-cy="marquee"]').should(($box) => {
    const segment = $box[0].querySelector(`.${MARQUEE_TRACK_CLASS} > span`)!
    expect(segment.getBoundingClientRect().left).to.be.closeTo($box[0].getBoundingClientRect().left, 1)
  })
}

function expectLinkInView(index: number) {
  cy.get(`.${MARQUEE_TRACK_CLASS} > span:first-child a`)
    .eq(index)
    .should(($link) => {
      const link = $link[0].getBoundingClientRect()
      const box = $link[0].closest('[data-cy="marquee"]')!.getBoundingClientRect()
      expect(link.left).to.be.at.least(box.left - 1)
      expect(link.right).to.be.at.most(box.right + 1)
    })
}

describe('Marquee styles', () => {
  afterEach(() => {
    setReducedMotion('no-preference')
    cy.document().then((doc) => doc.querySelector('style[data-cy="marquee-css"]')?.remove())
  })

  it('scrolls long text when motion is allowed', () => {
    setReducedMotion('no-preference')
    mountMarquee()

    cy.get(`.${MARQUEE_TRACK_CLASS}`).should('have.css', 'animation-name').and('not.equal', 'none')
    cy.get(`.${MARQUEE_LOOP_COPY_CLASS}`).should('be.visible')
  })

  it('keeps long text still, at its start and faded at the edge, with reduced motion', () => {
    setReducedMotion('reduce')
    mountMarquee()

    cy.get(`.${MARQUEE_TRACK_CLASS}`).should('have.css', 'animation-name', 'none')
    cy.get('[data-cy="marquee"]').should('have.css', 'mask-image').and('contain', 'linear-gradient')
    cy.get(`.${MARQUEE_LOOP_COPY_CLASS}`).should('not.be.visible')
    expectStartShown()
  })

  it('brings a focused link past the edge into view, then returns to the start, with reduced motion', () => {
    setReducedMotion('reduce')
    mountMarquee()

    cy.get(`.${MARQUEE_TRACK_CLASS} > span:first-child a`).last().focus()
    expectLinkInView(2)

    cy.contains('button', 'Next control').focus()
    expectStartShown()

    // The browser must not bring the old scroll position back, or a click would land on another name.
    cy.get(`.${MARQUEE_TRACK_CLASS} > span:first-child a`)
      .first()
      .then(($link) => $link[0].focus({ preventScroll: true }))
    expectStartShown()
  })

  it('brings a partly visible focused link into view with reduced motion', () => {
    setReducedMotion('reduce')
    mountMarquee(['Alexandra Montgomery', 'Bart Featherstone'])

    cy.get(`.${MARQUEE_TRACK_CLASS} > span:first-child a`).last().focus()
    expectLinkInView(1)
  })
})
