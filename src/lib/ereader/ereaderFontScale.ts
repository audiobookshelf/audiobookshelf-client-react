/** Every scalable font size is multiplied by this. It is the reader's font scale, or 1 inside a drawing. */
const FONT_SCALE_PROPERTY = '--ereader-font-scale'
/** The reader's font scale everywhere, so a drawing can undo the scale in the size it inherits. */
const PAGE_FONT_SCALE_PROPERTY = '--ereader-page-font-scale'
/** The browser's default font size, set by makeFontSizesScalable. The font-size keywords are relative to it. */
const DEFAULT_FONT_SIZE_PROPERTY = '--ereader-default-font-size'
/** Set on the root once the book's own sizes are measured. Until then the base styles must not affect them. */
const SCALABLE_ATTRIBUTE = 'data-ereader-font-scalable'

const FONT_SCALE = `var(${FONT_SCALE_PROPERTY}, 1)`

/** Pixel sizes browsers give the font-size keywords at a default size of 16px. */
const KEYWORD_PX: Record<string, number> = {
  'xx-small': 9,
  'x-small': 10,
  small: 13,
  medium: 16,
  large: 18,
  'x-large': 24,
  'xx-large': 32,
  'xxx-large': 48
}

/** Lengths that don't follow the parent's font size. em, % and the like inherit the scale and must not get it twice.
 * Digits can match in only one way, so a book can't stall the reader with a very long number. */
const FIXED_LENGTH = /(?<![\w.-])-?(?:\d+(?:\.\d+)?|\.\d+)(?:px|pt|pc|in|cm|mm|q|rem)\b/gi

function scaledKeyword(keyword: string): string {
  return `calc(${KEYWORD_PX[keyword] / KEYWORD_PX.medium} * var(${DEFAULT_FONT_SIZE_PROPERTY}, 16px) * ${FONT_SCALE})`
}

function fontSizeAttributeRule(keyword: string, ...sizes: string[]): string {
  return `:where(${sizes.map((size) => `[${SCALABLE_ATTRIBUTE}] font[size="${size}"]`).join(', ')}) { font-size: ${scaledKeyword(keyword)}; }`
}

/**
 * Goes before the book's own CSS, and :where() keeps the specificity at zero, so any size the book's CSS sets still wins.
 * - Scalable equivalents of <font size>.
 * - Text in a drawing is sized to fit it, so undo the scale it inherits from the page.
 *   Sizes in font-size attributes are never scaled and need no undoing.
 */
export const FONT_SCALE_BASE_STYLES = [
  fontSizeAttributeRule('x-small', '1', '-2'),
  fontSizeAttributeRule('small', '2', '-1'),
  fontSizeAttributeRule('medium', '3'),
  fontSizeAttributeRule('large', '4', '+1'),
  fontSizeAttributeRule('x-large', '5', '+2'),
  fontSizeAttributeRule('xx-large', '6', '+3'),
  fontSizeAttributeRule('xxx-large', '7', '+4'),
  `:where([${SCALABLE_ATTRIBUTE}] svg:not(svg *, [font-size]) > :not([font-size])) { font-size: calc(1em / var(${PAGE_FONT_SCALE_PROPERTY}, 1)); }`
].join('\n')

export function buildFontScaleStyles(fontScale: number): string {
  return `
html {
  ${PAGE_FONT_SCALE_PROPERTY}: ${fontScale};
  ${FONT_SCALE_PROPERTY}: ${fontScale};
}
svg > * {
  ${FONT_SCALE_PROPERTY}: 1;
}`.trim()
}

function scaledPx(px: number): string {
  return `calc(${px}px * ${FONT_SCALE})`
}

/**
 * Elements outside the HTML, SVG and MathML namespaces have no style object, e.g. Word's <o:p>.
 * On a form that holds an input named "style", the property returns that input instead.
 */
function inlineStyleOf(el: HTMLElement): CSSStyleDeclaration | null {
  return typeof el.style?.getPropertyValue === 'function' ? el.style : null
}

function scaleFontSize(style: CSSStyleDeclaration): void {
  const value = style.getPropertyValue('font-size')
  // Skip var(): a length inside it may be part of a custom property's name
  if (!value || value.includes('var(')) return

  const keyword = value.toLowerCase()
  const scaled = keyword in KEYWORD_PX ? scaledKeyword(keyword) : value.replace(FIXED_LENGTH, (length) => `calc(${length} * ${FONT_SCALE})`)
  if (scaled !== value) style.setProperty('font-size', scaled, style.getPropertyPriority('font-size'))
}

function scaleSheet(sheet: CSSStyleSheet): void {
  let rules: CSSRuleList
  try {
    rules = sheet.cssRules
  } catch {
    // Not readable from this origin
    return
  }
  scaleRules(rules)
}

function scaleRules(rules: CSSRuleList): void {
  // Rules belong to the iframe's realm, so instanceof checks against this window's classes would fail
  for (const rule of Array.from(rules) as Array<CSSRule & { style?: CSSStyleDeclaration; cssRules?: CSSRuleList; styleSheet?: CSSStyleSheet | null }>) {
    if (rule.style) scaleFontSize(rule.style)
    if (rule.cssRules) scaleRules(rule.cssRules)
    if (rule.styleSheet) scaleSheet(rule.styleSheet)
  }
}

interface BookFontSizes {
  root: number
  body: number
  browserDefault: number
  monospace: Array<{ style: CSSStyleDeclaration; size: number }>
}

/**
 * Browsers use a smaller default size for the generic monospace font, but only while the size comes from keywords and
 * relative units. Scaling makes sizes absolute, so text in and around that font needs the size it had before.
 */
function measureMonospace(doc: Document, view: Window): BookFontSizes['monospace'] {
  const styles = new Map<Element | null, { isMonospace: boolean; size: number }>()
  const measure = (el: Element) => {
    const style = view.getComputedStyle(el)
    const measured = { isMonospace: style.fontFamily === 'monospace', size: parseFloat(style.fontSize) }
    styles.set(el, measured)
    return measured
  }

  measure(doc.body)
  const affected: BookFontSizes['monospace'] = []
  for (const el of Array.from(doc.body.querySelectorAll<HTMLElement>('*'))) {
    const { isMonospace, size } = measure(el)
    const style = inlineStyleOf(el)
    if (style && (isMonospace || styles.get(el.parentElement)?.isMonospace)) affected.push({ style, size })
  }
  return affected
}

/** The sizes the book asks for, in px, and the browser's default size. */
function measureBookFontSizes(doc: Document, view: Window): BookFontSizes {
  const root = doc.documentElement
  const fontSizeOf = (el: Element) => {
    const size = parseFloat(view.getComputedStyle(el).fontSize)
    return Number.isNaN(size) ? 16 : size
  }

  // Foliate hides the iframe while it loads, and Firefox has no computed styles in a hidden iframe
  const frame = view.frameElement as HTMLElement | null
  const frameDisplay = frame?.style.display ?? ''
  const inlineTransition = root.style.transition

  if (frame) frame.style.display = 'block'
  // A transition would delay the change to the root size below
  root.style.setProperty('transition', 'none', 'important')
  try {
    const sizes = { root: fontSizeOf(root), body: fontSizeOf(doc.body), monospace: measureMonospace(doc, view) }
    root.style.setProperty('font-size', '100%', 'important')
    return { ...sizes, browserDefault: fontSizeOf(root) }
  } finally {
    root.style.removeProperty('transition')
    if (inlineTransition) root.style.transition = inlineTransition
    if (frame) frame.style.display = frameDisplay
  }
}

/**
 * Make a chapter's font sizes follow the reader's font scale, whatever units the book uses.
 * At 100% every size is what the book asked for. Call once per loaded document, before it is laid out.
 */
export function makeFontSizesScalable(doc: Document): void {
  const view = doc.defaultView
  if (!view || !doc.body) return
  const { root, body, browserDefault, monospace } = measureBookFontSizes(doc, view)

  for (const sheet of Array.from(doc.styleSheets)) scaleSheet(sheet)
  for (const el of Array.from(doc.body.querySelectorAll<HTMLElement>('[style]'))) {
    const style = inlineStyleOf(el)
    if (style) scaleFontSize(style)
  }

  // The root keeps the book's size, so rem margins and widths don't grow with the text.
  // Measured sizes are set inline with !important to win over any selector the book uses.
  doc.documentElement.setAttribute(SCALABLE_ATTRIBUTE, '')
  doc.documentElement.style.setProperty(DEFAULT_FONT_SIZE_PROPERTY, `${browserDefault}px`)
  doc.documentElement.style.setProperty('font-size', `${root}px`, 'important')
  doc.body.style.setProperty('font-size', scaledPx(body), 'important')
  for (const { style, size } of monospace) style.setProperty('font-size', scaledPx(size), 'important')
}
