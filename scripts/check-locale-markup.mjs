/**
 * Checks the strings in src/locales.
 *
 * en-us.json holds the source strings for translations. Strings with tags (for
 * t.rich) must be well-formed XML, or Weblate skips its XML markup check for
 * them and translations that drop a tag go unnoticed. That means:
 * - a < followed by a letter or / forms a <tag> or </tag>, and tags are
 *   closed in order
 * - a string with tags has no other < and no & (write "and"; &amp; would
 *   show literally)
 *
 * A string without tags may use a plain < ("must be < 10MB").
 *
 * In every language, these are errors, because the app can't show the string
 * properly:
 * - it isn't valid ICU MessageFormat
 * - it uses a placeholder or tag that the English string doesn't have
 * - it has an HTML entity like &amp;, which would show literally
 *
 * A translation that leaves out a placeholder or tag still works, so that is
 * only a warning.
 */
import { parse, TYPE } from '@formatjs/icu-messageformat-parser'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const localesDir = path.join(repoRoot, 'src', 'locales')
const SOURCE_FILE = 'en-us.json'

/** Broken translations that still have to be fixed in Weblate. Remove each one once it is fixed. */
const KNOWN_ISSUES = new Set([
  'ar.json LabelSettingsFindCoversHelp',
  'ar.json LabelSettingsParseSubtitlesHelp',
  'be.json MessageShareURLWillBe',
  'lt.json LabelAddedAt',
  'lt.json MessageSearchResultsFor'
])

const TAG = /<(\/?)([A-Za-z][\w-]*)>/y
const HTML_ENTITY = /&(?:#\d+|#x[\da-f]+|[a-z][a-z\d]*);/i

function readStrings(file) {
  return JSON.parse(fs.readFileSync(path.join(localesDir, file), 'utf8'))
}

function checkSourceMarkup(value) {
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

/** The placeholders and tags a message uses, written as {name} and <name>. Throws if it isn't valid ICU MessageFormat. */
function getMessageParts(value) {
  const parts = new Set()
  const visit = (elements) => {
    for (const element of elements) {
      if (element.type === TYPE.literal || element.type === TYPE.pound) continue
      if (element.type === TYPE.tag) {
        parts.add(`<${element.value}>`)
        visit(element.children)
        continue
      }
      parts.add(`{${element.value}}`)
      // The branches of a plural or select
      for (const option of Object.values(element.options ?? {})) visit(option.value)
    }
  }
  visit(parse(value))
  return parts
}

/** @param {string | undefined} source the English string, or undefined when checking English itself */
function checkMessage(value, source) {
  const errors = []
  const warnings = []
  const entity = value.match(HTML_ENTITY)
  if (entity) errors.push(`contains "${entity[0]}", which would show literally`)

  let parts
  try {
    parts = getMessageParts(value)
  } catch (error) {
    errors.push(`is not valid ICU MessageFormat (${error.message})`)
    return { errors, warnings }
  }

  if (source !== undefined) {
    const sourceParts = getMessageParts(source)
    for (const part of parts) if (!sourceParts.has(part)) errors.push(`uses ${part}, which the English string doesn't have`)
    for (const part of sourceParts) if (!parts.has(part)) warnings.push(`leaves out ${part}`)
  }
  return { errors, warnings }
}

let failures = 0
let warningCount = 0

function report(file, key, errors, warnings = []) {
  const id = `${file} ${key}`
  const known = KNOWN_ISSUES.has(id)
  if (known && !errors.length) console.warn(`note: ${id} is fixed, remove it from KNOWN_ISSUES`)
  for (const error of errors) {
    if (known) {
      console.warn(`warning: ${id}: ${error} (known issue)`)
      warningCount++
    } else {
      console.error(`error: ${id}: ${error}`)
      failures++
    }
  }
  for (const warning of warnings) {
    console.warn(`warning: ${id}: ${warning}`)
    warningCount++
  }
}

const sourceStrings = readStrings(SOURCE_FILE)
for (const [key, value] of Object.entries(sourceStrings)) {
  report(SOURCE_FILE, key, [...checkSourceMarkup(value), ...checkMessage(value).errors])
}

// Translations are compared with the English strings, so those have to be valid first
if (!failures) {
  const translationFiles = fs.readdirSync(localesDir).filter((file) => file.endsWith('.json') && file !== SOURCE_FILE)
  for (const file of translationFiles) {
    for (const [key, value] of Object.entries(readStrings(file))) {
      const { errors, warnings } = checkMessage(value, sourceStrings[key])
      report(file, key, errors, warnings)
    }
  }
}

if (failures) {
  console.error(`\n${failures} error(s) in src/locales. Fix ${SOURCE_FILE} here and translations in Weblate.`)
  console.error('If you changed the placeholders or tags of an English string, give it a new key instead.')
  process.exit(1)
}
console.log(`Locale strings are valid (${warningCount} warning(s))`)
