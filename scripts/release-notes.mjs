/**
 * Drafts the notes of a release like `pnpm release` does, and rewrites them in the style of the server's release
 * notes, using an AI command-line tool. The AI only groups and words the changes: authors, PR numbers, issue
 * numbers and links are added here, and a reply that leaves out a change is rejected.
 *
 * Changes nothing in the repo or on GitHub, so it can be tried on any release: pnpm release-notes v1.2.0 --ai claude
 * The instructions for the AI are in release-notes-prompt.md.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { REMOTE, TARGET_BRANCH, buildDraftNotes, fail, findPreviousTag, refExists, root } from './release-draft.mjs'

const REPO = 'audiobookshelf/audiobookshelf-client-react'
const SERVER_REPO = 'audiobookshelf/audiobookshelf'
const SECTIONS = ['Added', 'Fixed', 'Updated', 'Internal']
const AI_TIMEOUT_MS = 5 * 60 * 1000
const MAX_DESCRIPTION_LENGTH = 2500
const MAX_FILES = 20
const MAX_TEXT_LENGTH = 250

// PR descriptions are written by anyone, so no preset may let the AI run commands or touch files.
const AI_PRESETS = {
  claude: {
    defaultModel: 'sonnet',
    args: () => ['-p', '--restricted', '--strict-mcp-config', '--tools', '', '--no-session-persistence']
  },
  // Without a prompt argument agy reads the prompt from stdin. It has no option to turn its tools off, so deny them all;
  // --sandbox alone still runs commands without asking.
  agy: {
    defaultModel: null,
    args: (workDir) => {
      const settingsPath = path.join(workDir, 'agy-settings.json')
      const deny = ['command(*)', 'read_file(*)', 'write_file(*)', 'read_url(*)', 'execute_url(*)', 'mcp(*)']
      fs.writeFileSync(settingsPath, JSON.stringify({ permissions: { deny } }))
      return ['--sandbox', '--settings', settingsPath]
    }
  }
}

const AI_CHOICES = `Choose an AI with --ai <${Object.keys(AI_PRESETS).join('|')}> or --ai-command "<command>", or set RELEASE_NOTES_AI or RELEASE_NOTES_AI_COMMAND.`
const USAGE = `Usage: pnpm release-notes [tag | file | -] [options]

Rewrites the draft of a release's notes. The draft lists the changes in the given release or, without a tag,
the changes on ${REMOTE}/${TARGET_BRANCH} since the last release. It can also come from a file or stdin (-).

Options:
  --ai <${Object.keys(AI_PRESETS).join('|')}>        AI tool to use
  --model <name>           Model for --ai (default: ${AI_PRESETS.claude.defaultModel} for claude, agy's own default for agy)
  --ai-command <command>   Any other command that reads a prompt from stdin and prints the reply.
                           It runs in an empty folder, so use absolute paths. PR descriptions are part of
                           the prompt, so turn off the tool's access to files and commands.
  --out <file>             Write the notes to a file instead of stdout
  --show-prompt            Print the prompt without calling an AI

Defaults for the first three come from RELEASE_NOTES_AI, RELEASE_NOTES_AI_MODEL and RELEASE_NOTES_AI_COMMAND.
They are ignored when --ai or --ai-command is given.
To set one permanently on Windows, run "setx RELEASE_NOTES_AI claude" and open a new terminal.

Example: pnpm release-notes v1.2.0 --ai claude --out notes.md`

function parseOptions(argv) {
  let parsed
  try {
    parsed = parseArgs({
      args: argv.filter((arg) => arg !== '--'),
      allowPositionals: true,
      options: {
        ai: { type: 'string' },
        model: { type: 'string' },
        'ai-command': { type: 'string' },
        out: { type: 'string' },
        'show-prompt': { type: 'boolean' },
        help: { type: 'boolean', short: 'h' }
      }
    })
  } catch (err) {
    fail(`${err.message}\n\n${USAGE}`)
  }
  const { values, positionals } = parsed
  if (values.help) {
    console.log(USAGE)
    process.exit(0)
  }
  if (positionals.length > 1) fail(`Expected at most one tag, file or "-".\n\n${USAGE}`)
  return { source: positionals[0], ...values }
}

/** Flags win over the environment, and a model set for one AI is never passed to another. */
function resolveAi(options) {
  const fromFlags = options.ai !== undefined || options['ai-command'] !== undefined
  const name = fromFlags ? options.ai : process.env.RELEASE_NOTES_AI
  const command = fromFlags ? options['ai-command'] : process.env.RELEASE_NOTES_AI_COMMAND
  const model = options.model ?? (fromFlags ? undefined : process.env.RELEASE_NOTES_AI_MODEL)

  if (name && command) {
    fail(fromFlags ? 'Cannot use both --ai and --ai-command.' : 'Set only one of RELEASE_NOTES_AI and RELEASE_NOTES_AI_COMMAND.')
  }
  if (command) {
    if (model) fail('A model only applies to --ai. Put the model in the AI command itself.')
    return { label: command, command }
  }
  if (!name) fail(`No AI chosen. ${AI_CHOICES}`)
  if (!Object.hasOwn(AI_PRESETS, name)) fail(`Unknown AI "${name}". ${AI_CHOICES}`)

  const preset = AI_PRESETS[name]
  const executable = findExecutable(name)
  if (!executable) fail(`Could not find "${name}" on PATH or in ~/.local/bin. Install it, or use --ai-command with its full path.`)
  const chosenModel = model || preset.defaultModel
  return {
    label: chosenModel ? `${name} (${chosenModel})` : name,
    executable,
    args: (workDir) => [...preset.args(workDir), ...(chosenModel ? ['--model', chosenModel] : [])]
  }
}

function findExecutable(name) {
  const extensions = process.platform === 'win32' ? ['.exe', '.cmd'] : ['']
  const dirs = [...(process.env.PATH ?? '').split(path.delimiter).filter(Boolean), path.join(os.homedir(), '.local', 'bin')]
  for (const dir of dirs) {
    for (const extension of extensions) {
      const candidate = path.join(dir, name + extension)
      if (fs.statSync(candidate, { throwIfNoEntry: false })?.isFile()) return candidate
    }
  }
  return null
}

/** Gets commits and tags that aren't in this clone yet. Doesn't touch local branches or files. */
function fetchReleases() {
  const result = spawnSync('git', ['fetch', REMOTE, TARGET_BRANCH, '--tags', '--quiet'], { cwd: root, encoding: 'utf8' })
  if (result.status !== 0) console.error(`Warning: could not fetch from ${REMOTE}, so recent changes may be missing. (${result.stderr?.trim()})`)
}

function readDraft(source) {
  if (source === '-') return fs.readFileSync(0, 'utf8')
  if (source === undefined) {
    fetchReleases()
    const ref = `${REMOTE}/${TARGET_BRANCH}`
    const prevTag = findPreviousTag(ref)
    console.error(`Changes on ${ref} since ${prevTag}`)
    return buildDraftNotes(prevTag, TARGET_BRANCH, ref)
  }
  if (fs.existsSync(source)) return fs.readFileSync(source, 'utf8')

  const tagRef = `refs/tags/${source}`
  if (!refExists(tagRef)) fetchReleases()
  if (!refExists(tagRef)) fail(`"${source}" is not a file or a release tag.`)
  const prevTag = findPreviousTag(`${tagRef}^`)
  console.error(`Changes in ${source} since ${prevTag ?? 'the first commit'}`)
  return buildDraftNotes(prevTag, source, tagRef)
}

function parseDraft(draft) {
  const changes = []
  const translations = []
  let fullChangelog = null
  const unknown = []

  for (const line of draft.split(/\r?\n/).map((text) => text.trimEnd())) {
    if (!line || line === "## What's Changed") continue
    // `- Title by @author (#12)` or `- Title by @author (1a2b3c4d)`
    const drafted = line.match(/^- (.+) by (.+) \((#\d+|[0-9a-f]{7,40})\)$/)
    if (drafted) {
      const [, title, author, id] = drafted
      const existing = changes.find((change) => change.id === id)
      if (existing) {
        // Several commits can name the same PR in their subject.
        existing.title += `; ${title}`
        if (!existing.author.split(', ').includes(author)) existing.author += `, ${author}`
      } else {
        changes.push({ id, title, author })
      }
    } else if (line === '- More strings translated' || (translations.length > 0 && /^ {2}- .+ by .+$/.test(line))) {
      translations.push(line)
    } else if (line.startsWith('**Full Changelog**: ')) {
      fullChangelog = line
    } else {
      unknown.push(line)
    }
  }

  if (unknown.length > 0) {
    fail(`These notes are not a draft. They may be rewritten already. Unexpected lines:\n${unknown.slice(0, 5).join('\n')}`)
  }
  if (changes.length === 0 && translations.length === 0) fail('The draft has no changes.')
  return { changes, translations, fullChangelog }
}

function cleanDescription(body) {
  const text = body
    .replace(/\r\n/g, '\n')
    .replace(/<!--[\s\S]*?-->/g, '')
    // Sections of the PR template that say nothing about the change itself
    .replace(/^## (?:How have you tested this\?|Screenshots)[^\n]*\n[\s\S]*?(?=^## |$(?![\s\S]))/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return text.length > MAX_DESCRIPTION_LENGTH ? `${text.slice(0, MAX_DESCRIPTION_LENGTH)}...` : text
}

/** `#12` for an issue in this repo, a `server#12` link for the server, `owner/repo#12` for any other. */
function issueReference(repo, number) {
  if (repo.toLowerCase() === REPO) return `#${number}`
  if (repo.toLowerCase() === SERVER_REPO) return `[server#${number}](https://github.com/${SERVER_REPO}/issues/${number})`
  return `${repo}#${number}`
}

function addPullRequestContext(changes) {
  const numbers = changes.filter((change) => change.id.startsWith('#')).map((change) => change.id.slice(1))
  if (numbers.length === 0) return
  const [owner, name] = REPO.split('/')
  const fields = `body files(first: ${MAX_FILES}) { nodes { path } } closingIssuesReferences(first: 10) { nodes { number title repository { nameWithOwner } } }`
  const query = `{ repository(owner: "${owner}", name: "${name}") { ${numbers.map((n) => `pr${n}: pullRequest(number: ${n}) { ${fields} }`).join(' ')} } }`
  const result = spawnSync('gh', ['api', 'graphql', '-f', `query=${query}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })

  let pullRequests = {}
  try {
    // gh exits with an error if one PR can't be read, but still prints the others.
    pullRequests = JSON.parse(result.stdout).data?.repository ?? {}
  } catch {
    // Reported below for every PR.
  }
  const missing = []
  for (const change of changes) {
    if (!change.id.startsWith('#')) continue
    const pr = pullRequests[`pr${change.id.slice(1)}`]
    if (!pr) {
      missing.push(change.id)
      continue
    }
    change.description = cleanDescription(pr.body)
    change.files = pr.files.nodes.map((file) => file.path)
    change.issueTitles = pr.closingIssuesReferences.nodes.map((issue) => issue.title)
    change.issues = pr.closingIssuesReferences.nodes.map((issue) => issueReference(issue.repository.nameWithOwner, issue.number))
  }
  if (missing.length > 0) {
    const reason = result.error?.message || result.stderr?.trim() || 'no data returned'
    console.error(`Warning: could not read ${missing.join(', ')} from GitHub, so the notes use only the title and link no issues for them. (${reason})`)
  }
}

function addCommitContext(changes) {
  for (const change of changes) {
    if (change.id.startsWith('#')) continue
    try {
      const options = { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
      const message = execFileSync('git', ['show', '-s', '--format=%b', change.id], options)
      const files = execFileSync('git', ['show', '--format=', '--name-only', change.id], options)
      change.description = cleanDescription(message)
      change.files = files.split(/\r?\n/).filter(Boolean).slice(0, MAX_FILES)
      const closed = message.matchAll(/\b(?:fix(?:e[sd])?|close[sd]?|resolve[sd]?):? (?:([\w.-]+\/[\w.-]+))?#(\d+)\b/gi)
      change.issues = [...closed].map(([, repo, number]) => issueReference(repo ?? REPO, number))
    } catch {
      console.error(`Warning: commit ${change.id} is not in this clone, so the notes use only its title.`)
    }
  }
}

function buildPrompt(changes) {
  const instructions = fs
    .readFileSync(path.join(root, 'scripts', 'release-notes-prompt.md'), 'utf8')
    .replace(/\r\n/g, '\n')
    .trim()
  const input = changes.map(({ id, title, description, issueTitles, files }) => ({
    id,
    title,
    description: description || undefined,
    fixedIssues: issueTitles?.length ? issueTitles : undefined,
    files: files?.length ? files : undefined
  }))
  return `${instructions}\n\n${JSON.stringify(input, null, 1)}\n`
}

function killTree(child) {
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  else process.kill(-child.pid, 'SIGKILL')
}

function runAi(ai, prompt) {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-notes-ai-'))
  const env = { ...process.env }
  delete env.GH_TOKEN
  delete env.GITHUB_TOKEN
  // Own process group outside Windows, so that killTree also reaches the children of a shell.
  const options = { cwd: workDir, env, stdio: ['pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32', windowsHide: true }

  return new Promise((resolve, reject) => {
    let child
    if (ai.command) {
      child = spawn(ai.command, { ...options, shell: true })
    } else {
      const args = ai.args(workDir)
      // Windows can only start .cmd files through a shell, which needs the arguments quoted.
      child = ai.executable.endsWith('.cmd')
        ? spawn([ai.executable, ...args].map((arg) => `"${arg}"`).join(' '), { ...options, shell: true })
        : spawn(ai.executable, args, options)
    }

    let stdout = ''
    let stderr = ''
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      killTree(child)
    }, AI_TIMEOUT_MS)
    child.stdout.setEncoding('utf8').on('data', (chunk) => (stdout += chunk))
    child.stderr.setEncoding('utf8').on('data', (chunk) => (stderr += chunk))
    child.on('error', (err) => {
      clearTimeout(timer)
      reject(err)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (timedOut) reject(new Error(`no reply within ${AI_TIMEOUT_MS / 60000} minutes`))
      else if (code !== 0) reject(new Error(`exited with status ${code}\n${(stderr.trim() || stdout.trim()).slice(-2000)}`))
      else resolve(stdout)
    })
    // The command may exit without reading the prompt; 'close' reports why.
    child.stdin.on('error', () => {})
    child.stdin.end(prompt)
  }).finally(() => {
    try {
      fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    } catch {
      // Left for the system's own temp cleanup.
    }
  })
}

/** Returns the entries of a reply, and everything that is wrong with it. */
function checkReply(reply, changes) {
  let entries
  try {
    // There can be other text or a code fence around the JSON, or a first version that the AI then corrected.
    const start = [...reply.matchAll(/\{\s*"entries"/g)].at(-1)?.index ?? 0
    entries = JSON.parse(reply.slice(start, reply.lastIndexOf('}') + 1)).entries
  } catch (err) {
    return { problems: [`The answer must be one valid JSON object: ${err.message}`] }
  }
  if (!Array.isArray(entries)) return { problems: ['The answer has no "entries" array.'] }

  const problems = []
  const known = new Set(changes.map((change) => change.id))
  const missing = new Set(known)
  for (const entry of entries) {
    const label = JSON.stringify(entry)
    if (!SECTIONS.includes(entry?.section)) problems.push(`The section must be one of ${SECTIONS.join(', ')}: ${label}`)

    const text = typeof entry?.text === 'string' ? entry.text.trim() : ''
    const plainText = text.replace(/`[^`]*`/g, '')
    if (!text) problems.push(`The text is missing: ${label}`)
    if (/[\r\n]/.test(text)) problems.push(`The text must be one line: ${label}`)
    if (text.length > MAX_TEXT_LENGTH) problems.push(`The text is longer than ${MAX_TEXT_LENGTH} characters: ${label}`)
    if (/(?:^|[\s(])@[\w-]+|#\d+|https?:\/\//.test(plainText)) problems.push(`The text must not contain authors, PR or issue numbers, or links: ${label}`)

    if (!Array.isArray(entry?.ids) || entry.ids.length === 0) {
      problems.push(`The entry has no ids: ${label}`)
      continue
    }
    for (const id of entry.ids) {
      if (!known.has(id)) problems.push(`${id} is not in the input.`)
      else if (!missing.delete(id)) problems.push(`${id} is used more than once. Keep only its main effect.`)
    }
  }
  if (missing.size > 0) problems.push(`These ids are missing: ${[...missing].join(', ')}`)
  return { entries, problems }
}

async function requestEntries(ai, prompt, changes) {
  let currentPrompt = prompt
  for (let attempt = 1; attempt <= 2; attempt++) {
    console.error(`Writing release notes with ${ai.label}${attempt > 1 ? ', second try' : ''}...`)
    let reply
    try {
      reply = await runAi(ai, currentPrompt)
    } catch (err) {
      fail(`The AI failed: ${err.message}`)
    }
    const { entries, problems } = checkReply(reply, changes)
    if (problems.length === 0) return entries

    const list = problems.map((problem) => `- ${problem}`).join('\n')
    if (attempt === 2) fail(`The AI's answer can't be used:\n${list}\n\nAnswer:\n${reply.trim().slice(0, 4000)}`)
    console.error(`The answer had problems:\n${list}`)
    currentPrompt = `${prompt}\n## Correction\n\nYou answered this before:\n\n${reply.trim()}\n\nCorrect these problems and give the complete answer again:\n${list}\n`
  }
}

/** ` (#10 #11, by @a in #1 #2, @b in #3)`: fixed issues, then credits. Direct commits get no credit, as in the server's notes. */
function formatReferences(changes) {
  const issues = [...new Set(changes.flatMap((change) => change.issues ?? []))]
  const prsByAuthor = new Map()
  for (const { id, author } of changes) {
    if (id.startsWith('#')) prsByAuthor.set(author, [...(prsByAuthor.get(author) ?? []), id])
  }
  const credits = [...prsByAuthor].map(([author, ids]) => `${author} in ${ids.join(' ')}`)
  const parts = []
  if (issues.length > 0) parts.push(issues.join(' '))
  if (credits.length > 0) parts.push(`by ${credits.join(', ')}`)
  return parts.length > 0 ? ` (${parts.join(', ')})` : ''
}

function formatNotes(entries, { changes, translations, fullChangelog }) {
  const changeById = new Map(changes.map((change) => [change.id, change]))
  const blocks = []
  for (const section of SECTIONS) {
    const lines = entries
      .filter((entry) => entry.section === section)
      .map((entry) => {
        const entryChanges = entry.ids.map((id) => changeById.get(id))
        return `- ${entry.text.trim().replace(/\.$/, '')}${formatReferences(entryChanges)}`
      })
    if (section === 'Updated') lines.push(...translations)
    if (lines.length > 0) blocks.push(`### ${section}\n\n${lines.join('\n')}`)
  }
  if (fullChangelog) blocks.push(fullChangelog)
  return blocks.join('\n\n')
}

const options = parseOptions(process.argv.slice(2))
const ai = options['show-prompt'] ? null : resolveAi(options)
const draft = parseDraft(readDraft(options.source))
addPullRequestContext(draft.changes)
addCommitContext(draft.changes)
const prompt = buildPrompt(draft.changes)

let output = prompt
if (ai) {
  const entries = draft.changes.length > 0 ? await requestEntries(ai, prompt, draft.changes) : []
  output = `${formatNotes(entries, draft)}\n`
}

if (options.out) {
  fs.writeFileSync(options.out, output)
  console.error(`Wrote ${path.resolve(options.out)}`)
} else {
  process.stdout.write(output)
}
