/**
 * Checks the markup in en-us.json, the source strings for translations.
 *
 * Strings with tags (for t.rich) must be well-formed XML, or Weblate skips
 * its XML markup check for them and translations that drop a tag go
 * unnoticed. That means:
 * - a < followed by a letter or / forms a <tag> or </tag>, and tags are
 *   closed in order
 * - a string with tags has no other < and no & (write "and"; &amp; would
 *   show literally)
 *
 * A string without tags may use a plain < ("must be < 10MB").
 */
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const enUsPath = path.join(repoRoot, 'src', 'locales', 'en-us.json')
const strings = JSON.parse(fs.readFileSync(enUsPath, 'utf8'))

const TAG = /<(\/?)([A-Za-z][\w-]*)>/y

function checkMarkup(value) {
  const errors = []
  const open = []
  let hasTags = false
  let plainLessThan = false
  for (let i = 0; i < value.length; i++) {
    if (value[i] !== '<') continue
    TAG.lastIndex = i
    const match = TAG.exec(value)
    if (!match) {
      if (/[A-Za-z/]/.test(value[i + 1] ?? '')) {
        errors.push(`"<" at position ${i} does not start a valid <tag> or </tag>`)
      } else {
        plainLessThan = true
      }
      continue
    }
    hasTags = true
    const [, closing, name] = match
    if (!closing) {
      open.push(name)
    } else if (open.at(-1) === name) {
      open.pop()
    } else {
      errors.push(`</${name}> does not close ${open.length ? `<${open.at(-1)}>` : 'an open tag'}`)
    }
    i = TAG.lastIndex - 1
  }
  for (const name of open) errors.push(`<${name}> is not closed`)
  if (hasTags && plainLessThan) errors.push('contains a plain "<" alongside tags')
  if (hasTags && value.includes('&')) errors.push('contains "&" (use "and")')
  return errors
}

let failures = 0
for (const [key, value] of Object.entries(strings)) {
  for (const error of checkMarkup(value)) {
    console.error(`${key}: ${error}`)
    failures++
  }
}

if (failures) {
  console.error(`\n${failures} markup problem(s) in ${path.relative(repoRoot, enUsPath)}`)
  process.exit(1)
}
console.log('en-us.json markup is well-formed')
