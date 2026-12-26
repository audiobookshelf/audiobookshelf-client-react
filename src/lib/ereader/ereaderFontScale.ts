/** Set on the chapter's root by the reader's stylesheet; every scalable font size is multiplied by it. */
export const FONT_SCALE_PROPERTY = '--ereader-font-scale'
/** The browser's default font size, set by makeFontSizesScalable. The font-size keywords are relative to it. */
const DEFAULT_FONT_SIZE_PROPERTY = '--ereader-default-font-size'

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

/** Lengths that don't follow the parent's font size. em, % and the like inherit the scale and must not get it twice. */
const FIXED_LENGTH = /-?\d*\.?\d+(?:px|pt|pc|in|cm|mm|q|rem)\b/gi

function scaledKeyword(keyword: string): string {
  return `calc(${KEYWORD_PX[keyword] / KEYWORD_PX.medium} * var(${DEFAULT_FONT_SIZE_PROPERTY}, 16px) * ${FONT_SCALE})`
}

function fontSizeAttributeRule(keyword: string, ...sizes: string[]): string {
  return `:where(${sizes.map((size) => `font[size="${size}"]`).join(', ')}) { font-size: ${scaledKeyword(keyword)}; }`
}

/**
 * Scalable equivalents of <font size>. Goes before the book's own CSS, and :where() keeps the specificity at zero,
 * so any size the book's CSS sets still wins as it would over the attribute.
 */
export const FONT_SIZE_ATTRIBUTE_STYLES = [
  fontSizeAttributeRule('x-small', '1', '-2'),
  fontSizeAttributeRule('small', '2', '-1'),
  fontSizeAttributeRule('medium', '3'),
  fontSizeAttributeRule('large', '4', '+1'),
  fontSizeAttributeRule('x-large', '5', '+2'),
  fontSizeAttributeRule('xx-large', '6', '+3'),
  fontSizeAttributeRule('xxx-large', '7', '+4')
].join('\n')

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

/** The sizes the book gives its root and body, and the browser's default size, in px. */
function measureBaseFontSizes(doc: Document, view: Window): { root: number; body: number; browserDefault: number } {
  const root = doc.documentElement
  const fontSizeOf = (el: Element) => parseFloat(view.getComputedStyle(el).fontSize) || 16

  // Foliate hides the iframe while it loads, and Firefox has no computed styles in a hidden iframe
  const frame = view.frameElement as HTMLElement | null
  const frameDisplay = frame?.style.display ?? ''
  if (frame) frame.style.display = 'block'
  try {
    const sizes = { root: fontSizeOf(root), body: fontSizeOf(doc.body) }
    root.style.setProperty('font-size', '100%', 'important')
    return { ...sizes, browserDefault: fontSizeOf(root) }
  } finally {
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
  const { root, body, browserDefault } = measureBaseFontSizes(doc, view)

  // The root keeps the book's size, so rem margins and widths don't grow with the text.
  // Both are set inline with !important to win over any selector the book uses.
  doc.documentElement.style.setProperty(DEFAULT_FONT_SIZE_PROPERTY, `${browserDefault}px`)
  doc.documentElement.style.setProperty('font-size', `${root}px`, 'important')
  doc.body.style.setProperty('font-size', `calc(${body}px * ${FONT_SCALE})`, 'important')

  for (const sheet of Array.from(doc.styleSheets)) scaleSheet(sheet)
  for (const el of Array.from(doc.body.querySelectorAll<HTMLElement>('[style]'))) {
    // Elements outside the HTML, SVG and MathML namespaces have no style object, e.g. Word's <o:p>
    if (el.style) scaleFontSize(el.style)
  }
}
