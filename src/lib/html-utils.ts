import sanitize from 'sanitize-html'

/**
 * Escapes HTML characters in a string to prevent XSS attacks
 * @param text - The text to escape
 * @returns The escaped HTML string
 */
export const escapeHtml = (text: string): string => {
  if (typeof document === 'undefined') {
    // Fallback for server-side rendering or environments without document
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
  }

  const div = document.createElement('div')
  div.textContent = text
  return div.innerHTML
}

const allowedHtmlTags = [
  'p',
  'br',
  'hr',
  'blockquote',
  'pre',
  'code',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'strong',
  'em',
  'del',
  'a',
  'ul',
  'ol',
  'li',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'img'
]
const allowedHtmlAttributes = ['href', 'title', 'src', 'alt', 'width', 'height']

export const sanitizeHtml = (html: string): string => {
  return sanitize(html, {
    allowedTags: allowedHtmlTags,
    allowedAttributes: { '*': [...allowedHtmlAttributes, 'aria-*', 'data-*'] },
    parseStyleAttributes: false
  })
}

const lineBreakingTagRegex = /<(?:br|p|pre|ul|ol|li|blockquote|h[1-6]|hr|table|thead|tbody|tr|th|td)(?=[\s/>])/

/**
 * Checks whether newlines are the only line breaks available to the text, so that it has to be
 * rendered with `white-space: pre-line`. Inline tags such as links still count as plain text.
 * Expects sanitized HTML.
 * @param html - The sanitized HTML string
 * @returns True if the HTML has no tags that make their own line breaks
 */
export const isPlainTextHtml = (html: string): boolean => {
  return !lineBreakingTagRegex.test(html)
}
