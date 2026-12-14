import Btn from '@/components/ui/Btn'
import IconBtn from '@/components/ui/IconBtn'

/*
 * Guards the cascade contract in src/assets/buttons.css: base styles are overridable by caller utilities, disabled
 * styles beat caller colors, and caller hover variants beat the default hover. These depend on Tailwind's layer
 * order and selector specificity, so they are checked against computed styles rather than class names.
 * Expected colors are read from a probe element so the tests follow the active theme.
 */

const probe = (className: string) => <span cy-id="probe" className={className} />

const probeStyle = (prop: 'color' | 'backgroundColor') => cy.get('[cy-id="probe"]').then(($el) => window.getComputedStyle($el[0])[prop])

const beforeBackground = ($el: JQuery<HTMLElement>) => window.getComputedStyle($el[0], '::before').backgroundColor

describe('ButtonBase styles (buttons.css)', () => {
  it('lets caller utilities override the base look', () => {
    cy.mount(<IconBtn className="h-7 rounded-full border-0 bg-purple-500 shadow-none">edit</IconBtn>)
    cy.get('button').should('have.css', 'height', '28px')
    cy.get('button').should('have.css', 'border-top-width', '0px')
    cy.get('button').invoke('css', 'box-shadow').should('not.contain', 'rgba(0, 0, 0, 0.1)')
    cy.get('button').invoke('css', 'background-color').should('not.equal', 'rgba(0, 0, 0, 0)')
    cy.get('button').invoke('css', 'border-top-left-radius').should('not.equal', '6px')
  })

  it('lets a caller display utility hide the button', () => {
    cy.mount(<IconBtn className="hidden">edit</IconBtn>)
    cy.get('button').should('have.css', 'display', 'none')
  })

  it('applies disabled colors over a caller text color', () => {
    cy.mount(
      <div>
        {probe('text-disabled bg-bg-disabled')}
        <IconBtn disabled className="text-foreground">
          edit
        </IconBtn>
      </div>
    )
    probeStyle('color').then((color) => cy.get('button').should('have.css', 'color', color))
    probeStyle('backgroundColor').then((bg) => cy.get('button').should('have.css', 'background-color', bg))
  })

  it('applies disabled colors over a Btn color', () => {
    cy.mount(
      <div>
        {probe('text-disabled bg-bg-disabled')}
        <Btn disabled color="bg-success">
          Save
        </Btn>
      </div>
    )
    probeStyle('color').then((color) => cy.get('button').should('have.css', 'color', color))
    probeStyle('backgroundColor').then((bg) => cy.get('button').should('have.css', 'background-color', bg))
    cy.get('button').should('have.css', 'cursor', 'not-allowed')
    cy.get('button').should('have.css', 'border-top-style', 'none')
  })

  it('shows the hover overlay on a bordered button', () => {
    cy.mount(
      <div>
        {probe('bg-bg-hover')}
        <IconBtn>edit</IconBtn>
      </div>
    )
    cy.get('button').then(($btn) => expect(beforeBackground($btn)).to.equal('rgba(0, 0, 0, 0)'))
    cy.get('button').realHover()
    probeStyle('backgroundColor').then((bg) => cy.get('button').should(($btn) => expect(beforeBackground($btn)).to.equal(bg)))
  })

  it('applies the default borderless hover color over a plain caller text color', () => {
    cy.mount(
      <div>
        {probe('text-button-foreground')}
        <IconBtn borderless className="text-error">
          edit
        </IconBtn>
      </div>
    )
    cy.get('button').realHover()
    probeStyle('color').then((color) => cy.get('button').should('have.css', 'color', color))
  })

  it('lets a caller hover variant beat the default borderless hover', () => {
    cy.mount(
      <div>
        {probe('text-error')}
        <IconBtn borderless className="text-foreground-muted hover:not-disabled:text-error">
          edit
        </IconBtn>
      </div>
    )
    cy.get('button').realHover()
    probeStyle('color').then((color) => cy.get('button').should('have.css', 'color', color))
  })

  it('does not apply hover styles to a disabled button', () => {
    cy.mount(
      <div>
        {probe('text-disabled')}
        <IconBtn disabled>edit</IconBtn>
        <IconBtn disabled borderless>
          edit
        </IconBtn>
      </div>
    )
    cy.get('button').first().realHover()
    cy.get('button')
      .first()
      .should(($btn) => expect(beforeBackground($btn)).to.equal('rgba(0, 0, 0, 0)'))
    cy.get('button').last().realHover()
    probeStyle('color').then((color) => cy.get('button').last().should('have.css', 'color', color))
  })
})
