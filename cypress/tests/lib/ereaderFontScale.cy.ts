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
 * Computed value of a property on .target at 100% and 200% font scale, plus its value in the untouched book.
 * The chapter loads as foliate does it: hidden, with the reader's two stylesheets in the first head. The book's CSS
 * is in a second head because the chapter sanitizer puts its own head first in XHTML documents.
 */
function measureChapter({ css = '', body = PARAGRAPH, property = 'font-size' }: Chapter) {
  const iframe = document.createElement('iframe')
  document.body.append(iframe)
  try {
    const doc = iframe.contentDocument!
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
    applyEreaderSettingsToView(view, { ...DEFAULT_EREADER_SETTINGS, fontScale: 100 }, 'epub')
    prepareChapterForEreaderSettings(view, doc, 'epub')
    expect(iframe.style.display, 'iframe stays hidden').to.equal('none')
    iframe.style.display = 'block'

    const normal = measure()
    applyEreaderSettingsToView(view, { ...DEFAULT_EREADER_SETTINGS, fontScale: 200 }, 'epub')
    return { book, normal, doubled: measure() }
  } finally {
    iframe.remove()
  }
}

function expectScales(chapter: Chapter, px: number) {
  const { book, normal, doubled } = measureChapter(chapter)
  expect(book, 'size in the book').to.be.closeTo(px, 0.05)
  expect(normal, 'size at 100%').to.be.closeTo(px, 0.05)
  expect(doubled, 'size at 200%').to.be.closeTo(px * 2, 0.05)
}

function expectFixed(chapter: Chapter, px: number) {
  const { book, normal, doubled } = measureChapter(chapter)
  expect([book, normal, doubled]).to.deep.equal([px, px, px])
}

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
    ['* { font-size: 14px; }', 14]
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

  it('scales the font element, and lets book CSS override it', () => {
    const body = '<font size="2" class="target">Text</font>'
    expectScales({ body }, 13)
    expectScales({ body, css: 'font { font-size: 20px; }' }, 20)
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

  it('does nothing in a fixed-layout book', () => {
    const doc = document.implementation.createHTMLDocument('')
    doc.body.innerHTML = '<p style="font-size: 14px">Text</p>'
    const html = doc.documentElement.outerHTML
    prepareChapterForEreaderSettings({ renderer: {} } as unknown as FoliateViewElement, doc, 'epub')
    expect(doc.documentElement.outerHTML).to.equal(html)
  })
})
