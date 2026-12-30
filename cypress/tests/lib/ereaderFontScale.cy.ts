import type { FoliateViewElement } from '@/components/ereader/foliate'
import { applyEreaderSettingsToView, DEFAULT_EREADER_SETTINGS, prepareChapterForEreaderSettings } from '@/lib/ereader/ereaderSettings'

const PARAGRAPH = '<p class="target">Text</p>'
const XHTML_NS = 'http://www.w3.org/1999/xhtml'
const svg = (content: string) => `<svg viewBox="0 0 100 100">${content}</svg>`

interface Chapter {
  css?: string
  body?: string
  property?: string
}

/**
 * Computed value of a property on .target in the untouched book, in a chapter opened at one font scale, and after
 * changing that chapter to another scale.
 * The chapter loads as foliate does it: hidden, with the reader's two stylesheets in the first head. The book's CSS
 * is in a second head because the chapter sanitizer puts its own head first in XHTML documents.
 */
function openChapter({ css = '', body = PARAGRAPH, property = 'font-size' }: Chapter, openedAt: number, changedTo: number) {
  const iframe = document.createElement('iframe')
  document.body.append(iframe)
  try {
    const doc = iframe.contentDocument!
    // Without a doctype the iframe is in quirks mode, where the keyword sizes differ
    doc.open()
    doc.write('<!DOCTYPE html><html><head></head><body></body></html>')
    doc.close()
    const addStyle = (parent: Element) => parent.appendChild(doc.createElement('style'))
    const before = addStyle(doc.head)
    const after = addStyle(doc.head)
    const bookHead = doc.createElementNS(XHTML_NS, 'head')
    doc.documentElement.insertBefore(bookHead, doc.body)
    addStyle(bookHead).textContent = css
    doc.body.className = 'calibre'
    doc.body.innerHTML = body

    const measure = () => parseFloat(doc.defaultView!.getComputedStyle(doc.querySelector('.target')!).getPropertyValue(property))
    const book = measure()

    const setStyles = (styles: string | [string, string]) => {
      ;[before.textContent, after.textContent] = Array.isArray(styles) ? styles : [before.textContent, styles]
    }
    const view = { renderer: { setStyles, setAttribute: () => {} } } as unknown as FoliateViewElement
    iframe.style.display = 'none'
    applyEreaderSettingsToView(view, { ...DEFAULT_EREADER_SETTINGS, fontScale: openedAt }, 'epub')
    prepareChapterForEreaderSettings(view, doc, 'epub')
    expect(iframe.style.display, 'iframe stays hidden').to.equal('none')
    iframe.style.display = 'block'

    const opened = measure()
    applyEreaderSettingsToView(view, { ...DEFAULT_EREADER_SETTINGS, fontScale: changedTo }, 'epub')
    return { book, opened, changed: measure() }
  } finally {
    iframe.remove()
  }
}

function expectSizes(chapter: Chapter, px: number, pxAt200: number) {
  const fromNormal = openChapter(chapter, 100, 200)
  expect(fromNormal.book, 'in the book').to.be.closeTo(px, 0.05)
  expect(fromNormal.opened, 'opened at 100%').to.be.closeTo(px, 0.05)
  expect(fromNormal.changed, 'changed to 200%').to.be.closeTo(pxAt200, 0.05)

  const fromDouble = openChapter(chapter, 200, 100)
  expect(fromDouble.opened, 'opened at 200%').to.be.closeTo(pxAt200, 0.05)
  expect(fromDouble.changed, 'changed to 100%').to.be.closeTo(px, 0.05)
}

const expectScales = (chapter: Chapter, px: number) => expectSizes(chapter, px, px * 2)
const expectFixed = (chapter: Chapter, px: number) => expectSizes(chapter, px, px)

describe('e-reader font scale', () => {
  const scalable: Array<[css: string, px: number]> = [
    ['', 16],
    // Units
    ['p { font-size: 0.9em; }', 14.4],
    ['p { font-size: 1.25rem; }', 20],
    ['p { font-size: 14px; }', 14],
    ['p { font-size: 12pt; }', 16],
    ['p { font-size: small; }', 13],
    ['p { font-size: x-large; }', 24],
    ['p { font: italic 14px/1.2 serif; }', 14],
    ['p { font-size: calc(10px + 0.25em); }', 14],
    ['p { font-size: calc(-2px + 1em); }', 14],
    ['@media all { p { font-size: 14px; } }', 14],
    ['p { font-size: 14px !important; } p.target { font-size: 20px; }', 14],
    // Sizes on the root and body
    ['.calibre { font-size: 1em; }', 16],
    ['.calibre { font-size: 1em !important; }', 16],
    ['.calibre { font-size: 12px; } p { font-size: 1.5em; }', 18],
    ['body { font-size: 20px; }', 20],
    ['html { font-size: 20px; }', 20],
    [':root { font-size: 18px !important; }', 18],
    ['html { font-size: 62.5%; } p { font-size: 1.6rem; }', 16],
    ['html { font-size: 62.5% !important; } p { font-size: 1.6rem; }', 16],
    ['* { font-size: 14px; }', 14],
    ['html { font-size: 62.5%; transition: all 1s; } p { font-size: medium; }', 16]
  ]
  scalable.forEach(([css, px]) => {
    it(`keeps the book's size at 100% and doubles it at 200%: ${css || 'no CSS'}`, () => {
      expectScales({ css }, px)
    })
  })

  it('scales inline sizes, also after an element that has no style object', () => {
    const iframe = document.createElement('iframe')
    document.body.append(iframe)
    try {
      const doc = iframe.contentDocument!
      const foreign = doc.createElementNS('urn:schemas-microsoft-com:office:office', 'o:p')
      foreign.setAttribute('style', 'font-size: 12pt')
      const paragraph = doc.createElement('p')
      paragraph.style.fontSize = '14px'
      doc.body.append(foreign, paragraph)
      prepareChapterForEreaderSettings({ renderer: { setStyles: () => {} } } as unknown as FoliateViewElement, doc, 'epub')
      doc.documentElement.style.setProperty('--ereader-font-scale', '2')
      expect(doc.defaultView!.getComputedStyle(paragraph).fontSize).to.equal('28px')
    } finally {
      iframe.remove()
    }
  })

  it('scales a chapter with a form whose style property is shadowed by an input', () => {
    const form = '<form style="color: red"><input name="style"></form>'
    expectScales({ body: `${form}<p class="target" style="font-size: 14px">Text</p>` }, 14)
    expectScales({ body: `<pre>${form}</pre><p class="target" style="font-size: 14px">Text</p>` }, 14)
  })

  it('is not stalled by a very long number in a font size', () => {
    const css = `div { font-size: env(a${'1'.repeat(3000)}); } p { font-size: 14px; }`
    const start = performance.now()
    openChapter({ css }, 100, 200)
    expect(performance.now() - start).to.be.lessThan(500)
  })

  it('logs an error instead of throwing when a chapter cannot be processed', () => {
    const consoleError = cy.stub(console, 'error')
    const doc = {
      get defaultView(): Window {
        throw new Error('broken chapter')
      }
    } as unknown as Document
    prepareChapterForEreaderSettings({ renderer: { setStyles: () => {} } } as unknown as FoliateViewElement, doc, 'epub')
    expect(consoleError.callCount).to.equal(1)
  })

  it('scales the font element, and lets book CSS override it', () => {
    const body = '<font size="2" class="target">Text</font>'
    expectScales({ body }, 13)
    expectScales({ body, css: 'font { font-size: 20px; }' }, 20)
  })

  const monospace: Array<[css: string, px: number]> = [
    ['', 13],
    ['.calibre { font-size: 1em; }', 13],
    ['.calibre { font-size: 12px; }', 12],
    ['pre { font-size: 0.9em; }', 11.7],
    ['pre { font-size: medium; }', 13],
    ['pre { font-size: small; }', 12],
    ['pre { font-size: 14px; }', 14],
    ['pre { font-family: Courier, monospace; }', 16]
  ]
  monospace.forEach(([css, px]) => {
    it(`keeps the size browsers give monospace text: ${css || 'no CSS'}`, () => {
      expectScales({ css, body: '<pre class="target">Code</pre>' }, px)
    })
  })

  it('keeps the size of elements nested in monospace text', () => {
    expectScales({ body: '<pre><code class="target">Code</code></pre>' }, 13)
    expectScales({ body: '<pre><code class="target">Code</code></pre>', css: 'code { font-size: small; }' }, 12)
    expectScales({ body: '<pre><code class="target">Code</code></pre>', css: 'code { font-size: medium; }' }, 13)
    expectScales({ body: '<pre><font size="2" class="target">Code</font></pre>' }, 12)
    expectScales({ body: '<pre><span class="target">Text</span></pre>', css: 'span { font-family: serif; }' }, 16)
  })

  it('keeps a font size of zero on the body', () => {
    expectFixed({ css: '.calibre { font-size: 0; }', body: '<div class="target">Text</div>' }, 0)
    expectScales({ css: '.calibre { font-size: 0; } p { font-size: 1rem; }' }, 16)
  })

  it('keeps rem margins and widths fixed', () => {
    expectFixed({ css: 'p { margin-top: 2rem; }', property: 'margin-top' }, 32)
    expectFixed({ css: 'html { font-size: 62.5%; } p { width: 10rem; }', property: 'width' }, 100)
  })

  it('leaves text inside an SVG alone', () => {
    expectFixed({ body: svg('<text class="target" style="font-size: 16px">Label</text>') }, 16)
    expectFixed({ body: svg('<text class="target">Label</text>'), css: '.target { font-size: 16px; }' }, 16)
    expectFixed({ body: svg('<text class="target" style="font-size: 1.6rem">Label</text>'), css: 'html { font-size: 62.5%; }' }, 16)
    expectFixed({ body: svg('<foreignObject><div class="target" style="font-size: 12px">Label</div></foreignObject>') }, 12)
  })

  it('leaves SVG text alone when its size is inherited or relative', () => {
    const css = '.calibre { font-size: 1em; }'
    const label = '<text class="target">Label</text>'
    expectFixed({ css, body: svg(label) }, 16)
    expectFixed({ css, body: svg(`<g>${label}</g>`) }, 16)
    expectFixed({ css, body: svg(`<svg>${label}</svg>`) }, 16)
    expectFixed({ css, body: svg('<g><text class="target" style="font-size: 0.5em">Label</text></g>') }, 8)
    expectFixed({ css, body: svg('<text class="target" font-size="12">Label</text>') }, 12)
    expectFixed({ css: `${css} svg { font-size: 12px; }`, body: svg(label) }, 12)
    expectFixed({ css, body: `<svg font-size="12">${label}</svg>` }, 12)
    expectFixed({ css, body: svg('<text class="target" style="font-family: monospace">Label</text>') }, 13)
  })

  it('does nothing in a fixed-layout book', () => {
    const doc = document.implementation.createHTMLDocument('')
    doc.body.innerHTML = '<p style="font-size: 14px">Text</p>'
    const html = doc.documentElement.outerHTML
    prepareChapterForEreaderSettings({ renderer: {} } as unknown as FoliateViewElement, doc, 'epub')
    expect(doc.documentElement.outerHTML).to.equal(html)
  })
})
