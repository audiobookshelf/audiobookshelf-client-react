import EreaderSettingsModal from '@/components/ereader/EreaderSettingsModal'
import EreaderTocDrawer from '@/components/ereader/EreaderTocDrawer'
import type { FoliateViewElement } from '@/components/ereader/foliate'
import FoliateView from '@/components/ereader/FoliateView'
import Modal from '@/components/modals/Modal'
import { EREADER_OPEN_ATTRIBUTE } from '@/lib/ereader/ereaderOpen'
import { DEFAULT_EREADER_SETTINGS } from '@/lib/ereader/ereaderSettings'
import { useState } from 'react'
import 'cypress-real-events'

/** Zips files without compression, which is enough to build an EPUB in the test. */
function zip(files: Record<string, string>): ArrayBuffer {
  const encoder = new TextEncoder()
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc32 = (data: Uint8Array) => (data.reduce((c, byte) => crcTable[(c ^ byte) & 0xff] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0
  const record = (size: number, fields: [offset: number, value: number, bytes: 2 | 4][]) => {
    const view = new DataView(new ArrayBuffer(size))
    for (const [offset, value, bytes] of fields) {
      if (bytes === 2) view.setUint16(offset, value, true)
      else view.setUint32(offset, value, true)
    }
    return new Uint8Array(view.buffer)
  }

  const parts: Uint8Array[] = []
  const directory: Uint8Array[] = []
  let offset = 0
  for (const [path, text] of Object.entries(files)) {
    const name = encoder.encode(path)
    const data = encoder.encode(text)
    const crc = crc32(data)
    const local = record(30, [
      [0, 0x04034b50, 4],
      [14, crc, 4],
      [18, data.length, 4],
      [22, data.length, 4],
      [26, name.length, 2]
    ])
    const central = record(46, [
      [0, 0x02014b50, 4],
      [16, crc, 4],
      [20, data.length, 4],
      [24, data.length, 4],
      [28, name.length, 2],
      [42, offset, 4]
    ])
    parts.push(local, name, data)
    directory.push(central, name)
    offset += local.length + name.length + data.length
  }
  const directorySize = directory.reduce((size, part) => size + part.length, 0)
  const end = record(22, [
    [0, 0x06054b50, 4],
    [8, Object.keys(files).length, 2],
    [10, Object.keys(files).length, 2],
    [12, directorySize, 4],
    [16, offset, 4]
  ])
  const all = [...parts, ...directory, end]
  const bytes = new Uint8Array(all.reduce((size, part) => size + part.length, 0))
  all.reduce((at, part) => {
    bytes.set(part, at)
    return at + part.length
  }, 0)
  return bytes.buffer
}

const page = (body: string) =>
  `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>c</title></head><body>${body}</body></html>`

const epub = (chapterBody: string) =>
  zip({
    mimetype: 'application/epub+zip',
    'META-INF/container.xml':
      '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    'book.opf':
      '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">test</dc:identifier><dc:title>Test</dc:title><dc:language>en</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>',
    'nav.xhtml':
      '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>n</title></head><body><nav epub:type="toc"><ol><li><a href="c1.xhtml">Chapter one</a></li></ol></nav></body></html>',
    'c1.xhtml': page(chapterBody)
  })

const EPUB = epub('<p>Some text to read.</p><p><input type="text" value="answer"/></p><p><a href="#x">A link</a></p>')

const SEARCH = 'input[type="search"]'
const DRAWER = 'aside'

/** The reader as EreaderOverlay puts it together. The overlay itself needs the player, which does not build here. */
function Harness({ onClose }: { onClose: () => void }) {
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [showToc, setShowToc] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [settings, setSettings] = useState(DEFAULT_EREADER_SETTINGS)

  const handleEscape = () => {
    if (showSettings) setShowSettings(false)
    else if (showToc) setShowToc(false)
    else onClose()
  }

  return (
    <div {...{ [EREADER_OPEN_ATTRIBUTE]: true }} className="relative h-[500px]">
      <button type="button" onClick={() => setShowToc((open) => !open)}>
        menu
      </button>
      <button type="button" onClick={() => setShowSettings(true)}>
        settings
      </button>
      {/* Stands in for a player modal opened over the reader */}
      <button type="button" id="open-player-modal" onClick={() => setIsModalOpen(true)}>
        open modal
      </button>
      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)}>
        <input aria-label="Bookmark note" defaultValue="note" />
        <button type="button">A modal button</button>
      </Modal>
      <div className="h-[400px]">
        <FoliateView libraryItemId="item" title="Test" ebookFormat="epub" keepProgress={false} settings={settings} onClose={handleEscape} />
      </div>
      <EreaderTocDrawer
        isOpen={showToc}
        shellClass="bg-bg"
        items={[]}
        supportsSearch
        searchQuery={searchQuery}
        searchResults={[]}
        isSearchMode={false}
        isSearchPending={false}
        searchProgress={null}
        onSearch={setSearchQuery}
        onClose={() => setShowToc(false)}
        onGoTo={() => {}}
        onGoToSearchResult={() => {}}
        theme={settings.theme}
      />
      <EreaderSettingsModal
        isOpen={showSettings}
        ebookFormat="epub"
        settings={settings}
        onChange={(patch) => setSettings((prev) => ({ ...prev, ...patch }))}
        onClose={() => setShowSettings(false)}
      />
    </div>
  )
}

function getView(doc: Document) {
  return doc.querySelector('foliate-view') as FoliateViewElement
}

function bookDocument(doc: Document) {
  const renderer = getView(doc)?.renderer as unknown as { getContents?: () => { doc: Document }[] } | undefined
  return renderer?.getContents?.()[0]?.doc
}

/** Sends the key to the element and returns whether something called preventDefault. */
function send(target: Element, key: string) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  target.dispatchEvent(event)
  return event.defaultPrevented
}

function mountReader(book = EPUB) {
  // Raised by the foliate paginator while it lays out a page, and harmless
  cy.on('uncaught:exception', (error) => !error.message.includes('ResizeObserver loop'))
  cy.intercept('GET', '**/internal-api/items/item/ebook', (req) => req.reply({ body: book, headers: { 'content-type': 'application/epub+zip' } }))
  cy.mount(<Harness onClose={cy.stub().as('close')} />)
  cy.document().should((doc) => {
    expect(bookDocument(doc)?.body.textContent).to.contain('Some text')
    // The reader prevents the default only once it is ready to turn pages
    expect(send(doc.body, 'ArrowLeft')).to.equal(true)
  })
  cy.get('foliate-view').then(($view) => {
    cy.spy($view[0] as FoliateViewElement, 'goLeft').as('goLeft')
    cy.spy($view[0] as FoliateViewElement, 'goRight').as('goRight')
  })
}

/** Presses Left and Right on the element and checks whether they turn the page. */
function expectPageTurns(getTarget: () => Cypress.Chainable, turns: boolean) {
  cy.get('foliate-view').then(($view) =>
    getTarget().then(($el: JQuery<HTMLElement>) => {
      const view = $view[0] as FoliateViewElement
      const goLeft = view.goLeft as sinon.SinonSpy
      const goRight = view.goRight as sinon.SinonSpy
      goLeft.resetHistory()
      goRight.resetHistory()
      expect(send($el[0], 'ArrowLeft'), 'Left default prevented').to.equal(turns)
      expect(send($el[0], 'ArrowRight'), 'Right default prevented').to.equal(turns)
      expect(goLeft.callCount, 'goLeft calls').to.equal(turns ? 1 : 0)
      expect(goRight.callCount, 'goRight calls').to.equal(turns ? 1 : 0)
    })
  )
}

const inBook = (selector: string) => () => cy.document().then((doc) => cy.wrap(Cypress.$(bookDocument(doc)!.querySelector(selector) as HTMLElement)))

describe('<FoliateView /> scripts in a book', () => {
  it('shows the chapter without running its scripts', () => {
    const run = (name: string) => `(window.parent.__bookScripts ??= []).push('${name}')`
    mountReader(epub(`<p>Some text to read.</p><script>${run('script')}</script><img src="missing.png" alt="" onerror="${run('onerror')}"/>`))
    cy.document().should((doc) => {
      // The image has failed to load by now, so its handler would have run
      expect(bookDocument(doc)?.querySelector('img')?.complete).to.equal(true)
    })
    cy.window().should('not.have.property', '__bookScripts')
  })
})

describe('<FoliateView /> arrow keys in the reader', () => {
  it('turns pages from the page, the book content and buttons', () => {
    mountReader()
    expectPageTurns(() => cy.get('body'), true)
    expectPageTurns(inBook('p'), true)
    inBook('a')().then(($a) => $a[0].focus())
    expectPageTurns(inBook('a'), true)
    cy.contains('button', 'menu').focus()
    expectPageTurns(() => cy.contains('button', 'menu'), true)
  })

  it('leaves the arrows to a text field inside the book', () => {
    mountReader()
    inBook('input')().then(($input) => $input[0].focus())
    expectPageTurns(inBook('input'), false)
  })

  it('moves the cursor in the contents search box instead of turning the page', () => {
    mountReader()
    cy.contains('button', 'menu').click()
    cy.get(SEARCH).type('word')
    expectPageTurns(() => cy.get(SEARCH), false)
    cy.get(SEARCH).realPress('ArrowLeft')
    cy.get(SEARCH).should(($input) => expect(($input[0] as HTMLInputElement).selectionStart).to.equal(3))
    cy.get('@goLeft').should('not.have.been.called')
  })

  it('turns pages again after the drawer is closed from the search box with Escape', () => {
    mountReader()
    cy.contains('button', 'menu').click()
    cy.get(SEARCH).type('word{enter}')
    cy.get(SEARCH).trigger('keydown', { key: 'Escape' })
    cy.get('@close').should('not.have.been.called')
    cy.contains('button', 'menu').should('be.focused')
    cy.focused().realPress('ArrowLeft')
    cy.get('@goLeft').should('have.been.calledOnce')
    // The query is kept for the next opening
    cy.contains('button', 'menu').click()
    cy.get(SEARCH).should('have.value', 'word')
  })

  it('moves the settings sliders and button groups without turning the page', () => {
    mountReader()
    cy.contains('button', 'settings').click()
    cy.get('input[type="range"]').should('have.length', 3)
    for (const index of [0, 1, 2]) {
      cy.get('input[type="range"]')
        .eq(index)
        .focus()
        .then(($range) => {
          const before = Number(($range[0] as HTMLInputElement).value)
          cy.wrap($range).realPress('ArrowRight')
          cy.wrap($range).should('have.value', String(before + 5))
        })
    }
    cy.contains('[role="radio"]', 'Dark').focus().realPress('ArrowRight')
    cy.contains('[role="radio"]', 'Sepia').should('have.attr', 'aria-checked', 'true')
    cy.get('@goLeft').should('not.have.been.called')
    cy.get('@goRight').should('not.have.been.called')
  })

  it('does not turn pages behind a modal, and turns them again once it closes', () => {
    mountReader()
    cy.get('#open-player-modal').click()
    expectPageTurns(() => cy.get('input[aria-label="Bookmark note"]').focus(), false)
    expectPageTurns(() => cy.contains('button', 'A modal button').focus(), false)
    expectPageTurns(() => cy.get('body'), false)
    expectPageTurns(inBook('p'), false)
    cy.get('[cy-id="modal-close-button"]').click()
    expectPageTurns(() => cy.get('body'), true)
    cy.get('@close').should('not.have.been.called')
  })

  it('still closes on Escape from a text field', () => {
    mountReader()
    cy.contains('button', 'menu').click()
    cy.get(DRAWER).should('be.visible')
    cy.get(SEARCH).focus().trigger('keydown', { key: 'Escape' })
    cy.get('@close').should('not.have.been.called')
    inBook('input')().then(($input) => {
      $input[0].focus()
      send($input[0], 'Escape')
    })
    cy.get('@close').should('have.been.calledOnce')
  })
})
