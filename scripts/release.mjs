/**
 * Bumps `package.json` to the given semver version (or bump keyword), drafts
 * release notes from commits and PRs since the previous `v*` tag, commits,
 * creates an annotated `v<version>` tag containing the release notes, and
 * pushes both `master` and the tag to `origin` so
 * `.github/workflows/release-runtime.yml` builds and publishes the GitHub Release.
 *
 * Usage: pnpm release <tag|major|minor|patch|...> [--dry-run] [--notes <text>] [--notes-file <path>] [--yes]
 */
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline/promises'
import { fileURLToPath } from 'node:url'
import semver from 'semver'

const TARGET_BRANCH = 'master'
const REMOTE = 'origin'
// Weblate commits one translator's work per language; these become the "More strings translated" credits.
const WEBLATE_COMMIT_PATTERN = /^(?:Translated|Added translation) using Weblate \((?<language>.+)\)$/
const WEBLATE_FORK_OWNER = 'weblate'
// Maintainers are not listed as translators (same defaults as audiobookshelf/get-translator-credits).
const TRANSLATION_CREDIT_EXCLUDED_LOGINS = new Set(['advplyr', 'nichwall'])
const BUMP_TYPES = ['major', 'minor', 'patch', 'premajor', 'preminor', 'prepatch', 'prerelease']
const USAGE =
  'Usage: pnpm release <tag|major|minor|patch|...> [--dry-run] [--notes <text>] [--notes-file <path>] [--yes]\nExample: pnpm release v0.4.0 | pnpm release patch'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const packageJsonPath = path.join(root, 'package.json')

function fail(message) {
  console.error(`Error: ${message}`)
  process.exit(1)
}

function git(args, { inherit = false, input } = {}) {
  try {
    const out = execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      input,
      stdio: inherit ? 'inherit' : [input !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe']
    })
    return typeof out === 'string' ? out.trim() : ''
  } catch (err) {
    const stderr = err.stderr?.toString().trim()
    fail(stderr || `git ${args.join(' ')} failed`)
  }
}

function refExists(ref) {
  try {
    execFileSync('git', ['rev-parse', '--verify', '--quiet', ref], { cwd: root, stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

function findPreviousTag() {
  try {
    return execFileSync('git', ['describe', '--tags', '--abbrev=0', '--match', 'v*'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim()
  } catch {
    return null
  }
}

function getRepoWebUrl() {
  const url = git(['remote', 'get-url', REMOTE])
  const ssh = url.match(/^git@([^:]+):(.+?)(?:\.git)?$/)
  if (ssh) return `https://${ssh[1]}/${ssh[2]}`
  return url.replace(/\.git$/, '')
}

function getGithubRepoSlug(repoUrl) {
  const match = repoUrl.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)$/)
  return match ? match[1] : null
}

function fetchGithubAuthors(repoSlug, prevTag) {
  const logins = new Map()
  if (!repoSlug || !prevTag) return logins
  try {
    const headSha = git(['rev-parse', 'HEAD'])
    const out = execFileSync(
      'gh',
      ['api', `repos/${repoSlug}/compare/${prevTag}...${headSha}`, '--jq', '.commits[] | select(.author.login) | [.sha, .author.login] | @tsv'],
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    )
    for (const line of out.split(/\r?\n/)) {
      const [sha, login] = line.trim().split('\t')
      if (sha && login) logins.set(sha, login)
    }
  } catch {
    // Fall back to git author names when gh is unavailable or offline.
  }
  return logins
}

function buildDraftNotes(prevTag, newTag) {
  const repoUrl = getRepoWebUrl()
  const repoSlug = getGithubRepoSlug(repoUrl)
  const repoOwner = repoSlug ? repoSlug.split('/')[0].toLowerCase() : null
  const githubAuthors = fetchGithubAuthors(repoSlug, prevTag)

  const range = prevTag ? `${prevTag}..HEAD` : 'HEAD'
  const raw = git(['log', range, '--format=%H%x1f%h%x1f%P%x1f%an%x1f%s%x1f%b%x1e'])
  const commits = raw
    .split('\x1e')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [hash, shortHash, parentLine, authorName, subject, body = ''] = entry.split('\x1f')
      return {
        hash,
        shortHash,
        parents: parentLine ? parentLine.split(' ') : [],
        authorName: authorName.trim(),
        subject: subject.trim(),
        body: body.trim()
      }
    })
  const commitByHash = new Map(commits.map((commit) => [commit.hash, commit]))

  // Collect commits that belong to merged PR branches so we list the PR once instead of every inner commit.
  const prChildCommits = new Set()
  const prFirstCommitByMerge = new Map()
  for (const commit of commits) {
    if (commit.parents.length >= 2 && /^Merge pull request #\d+ from /.test(commit.subject)) {
      const children = git(['rev-list', `${commit.parents[0]}..${commit.parents[1]}`])
        .split(/\r?\n/)
        .filter(Boolean)
      for (const childHash of children) {
        prChildCommits.add(childHash)
      }
      if (children.length > 0) {
        prFirstCommitByMerge.set(commit.hash, children.at(-1))
      }
    }
  }

  const formatCommitAuthor = (hash, fallbackName) => {
    const login = githubAuthors.get(hash)
    return login ? `@${login}` : fallbackName
  }

  const translationCredits = new Map()
  for (const commit of commits) {
    const language = commit.parents.length < 2 ? commit.subject.match(WEBLATE_COMMIT_PATTERN)?.groups.language.trim() : null
    if (!language) continue
    const login = githubAuthors.get(commit.hash)
    if (login && TRANSLATION_CREDIT_EXCLUDED_LOGINS.has(login.toLowerCase())) continue
    const credit = login ? `@${login}` : commit.authorName
    if (!translationCredits.has(language)) translationCredits.set(language, new Set())
    translationCredits.get(language).add(credit)
  }

  const bullets = []
  for (const commit of commits) {
    if (prChildCommits.has(commit.hash)) continue

    if (commit.parents.length >= 2) {
      const prMatch = commit.subject.match(/^Merge pull request #(\d+) from ([^/\s]+)\//)
      if (prMatch) {
        const title =
          commit.body
            .split(/\r?\n/)
            .map((line) => line.trim())
            .find(Boolean) || commit.subject
        const prAuthorSha = prFirstCommitByMerge.get(commit.hash) || commit.parents[1]
        const forkOwner = prMatch[2]
        // The translation credits below replace the generic "Translations update from Hosted Weblate" PR line.
        if (forkOwner.toLowerCase() === WEBLATE_FORK_OWNER && translationCredits.size > 0) continue
        const prLogin = githubAuthors.get(prAuthorSha) || (repoOwner && forkOwner.toLowerCase() !== repoOwner ? forkOwner : null)
        const author = prLogin ? `@${prLogin}` : commitByHash.get(prAuthorSha)?.authorName || commit.authorName
        bullets.push(`- ${title} by ${author} (#${prMatch[1]})`)
      }
      continue
    }

    if (/^Release v\d+\.\d+\.\d+/.test(commit.subject)) continue
    if (WEBLATE_COMMIT_PATTERN.test(commit.subject)) continue

    const author = formatCommitAuthor(commit.hash, commit.authorName)
    const squashMatch = commit.subject.match(/^(.*)\s+\(#(\d+)\)$/)
    if (squashMatch) {
      bullets.push(`- ${squashMatch[1]} by ${author} (#${squashMatch[2]})`)
    } else {
      bullets.push(`- ${commit.subject} by ${author} (${commit.shortHash})`)
    }
  }

  if (translationCredits.size > 0) {
    const byName = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })
    bullets.push('- More strings translated')
    for (const language of [...translationCredits.keys()].sort(byName)) {
      const credits = [...translationCredits.get(language)]
      const logins = credits.filter((credit) => credit.startsWith('@')).sort(byName)
      const names = credits.filter((credit) => !credit.startsWith('@')).sort(byName)
      bullets.push(`  - ${language} by ${[...logins, ...names].join(', ')}`)
    }
  }

  const sections = []
  if (bullets.length > 0) {
    sections.push(`## What's Changed\n\n${bullets.join('\n')}`)
  }
  if (prevTag && repoUrl) {
    sections.push(`**Full Changelog**: ${repoUrl}/compare/${prevTag}...${newTag}`)
  }
  return sections.join('\n\n')
}

function editReleaseNotes(draft, tag) {
  const editor = git(['var', 'GIT_EDITOR'])
  if (!editor || editor === 'false') {
    fail('No git editor configured. Set git core.editor / EDITOR, or pass --notes, --notes-file, or --yes.')
  }

  const tmpPath = path.join(os.tmpdir(), `release-notes-${tag}-${process.pid}.md`)
  const header = `<!--\nRelease notes for ${tag}. Save and close this file to continue.\nDelete everything below this comment to abort the release.\n-->`
  fs.writeFileSync(tmpPath, `${header}\n\n${draft}\n`, 'utf8')

  try {
    const result = spawnSync(`${editor} "${tmpPath}"`, { cwd: root, stdio: 'inherit', shell: true })
    const editorHelp = [
      `Could not open release notes in the git editor: ${editor}`,
      'Make sure git core.editor (or GIT_EDITOR / VISUAL / EDITOR) names a command that exists and waits for the file to close, e.g.:',
      '  git config --global core.editor "code --wait"',
      'Or skip the editor with --notes "<text>", --notes-file <path>, or --yes (uses the generated draft as-is).'
    ].join('\n')
    if (result.error) fail(`${editorHelp}\nDetails: ${result.error.message}`)
    // With shell: true a missing command doesn't set result.error: sh exits 127, while cmd.exe exits 1
    // (indistinguishable from a normal editor failure, so that case falls through to the generic message below).
    if (result.status === 127) fail(editorHelp)
    if (result.status !== 0) {
      const how = result.signal ? `was terminated by ${result.signal}` : `exited with status ${result.status}`
      fail(`Editor ${how}. Aborting release.\n\nIf the editor never opened:\n${editorHelp}`)
    }

    // Remove only the instructions header written above; everything else is kept as typed.
    const content = fs.readFileSync(tmpPath, 'utf8').replace(/\r\n/g, '\n').trim()
    const edited = (content.startsWith(header) ? content.slice(header.length) : content).trim()
    if (!edited) fail('Release notes are empty. Aborting release.')
    return edited
  } finally {
    fs.rmSync(tmpPath, { force: true })
  }
}

function parseArgs(argv) {
  let rawTag = null
  let dryRun = false
  let yes = false
  let notes = null
  let notesFile = null

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--') continue
    if (arg === '-h' || arg === '--help') {
      console.log(USAGE)
      process.exit(0)
    }
    if (arg === '--dry-run') {
      dryRun = true
      continue
    }
    if (arg === '--yes' || arg === '-y') {
      yes = true
      continue
    }
    if (arg === '--notes') {
      if (i + 1 >= argv.length) fail(`Missing value for --notes.\n${USAGE}`)
      notes = argv[++i]
      continue
    }
    if (arg.startsWith('--notes=')) {
      notes = arg.slice('--notes='.length)
      continue
    }
    if (arg === '--notes-file') {
      if (i + 1 >= argv.length) fail(`Missing value for --notes-file.\n${USAGE}`)
      notesFile = argv[++i]
      continue
    }
    if (arg.startsWith('--notes-file=')) {
      notesFile = arg.slice('--notes-file='.length)
      continue
    }
    if (arg.startsWith('-')) fail(`Unknown option: ${arg}\n${USAGE}`)
    if (rawTag !== null) fail(`Unexpected argument: ${arg}\n${USAGE}`)
    rawTag = arg
  }

  if (!rawTag) fail(`Missing version or bump argument.\n${USAGE}`)
  if (notes !== null && notesFile !== null) fail('Cannot use both --notes and --notes-file.')

  return { rawTag, dryRun, yes, notes, notesFile }
}

function resolveVersion(input, currentVersion) {
  if (!semver.valid(currentVersion)) {
    fail(`Current package.json version "${currentVersion}" is not valid semver.`)
  }
  if (BUMP_TYPES.includes(input)) {
    return semver.inc(currentVersion, input)
  }
  const version = semver.valid(input)
  if (!version) {
    fail(`Invalid version or bump type "${input}". Expected semver (e.g. v0.3.0) or one of: ${BUMP_TYPES.join(', ')}.`)
  }
  if (!semver.gt(version, currentVersion)) {
    fail(`Version ${version} must be greater than current package.json version ${currentVersion}.`)
  }
  return version
}

function resolveReleaseNotes({ notes, notesFile, yes, dryRun, prevTag, tag }) {
  if (notes !== null) {
    const trimmed = notes.trim()
    if (!trimmed) fail('Release notes passed to --notes cannot be empty.')
    return trimmed
  }
  if (notesFile !== null) {
    const resolvedPath = path.resolve(notesFile)
    if (!fs.existsSync(resolvedPath)) fail(`Release notes file not found: ${notesFile}`)
    const trimmed = fs.readFileSync(resolvedPath, 'utf8').trim()
    if (!trimmed) fail(`Release notes file is empty: ${notesFile}`)
    return trimmed
  }

  const draft = buildDraftNotes(prevTag, tag)
  if (dryRun || yes) return draft
  return editReleaseNotes(draft, tag)
}

async function confirmRelease({ currentVersion, version, tag, releaseNotes }) {
  if (!process.stdin.isTTY) {
    fail('Interactive confirmation required. Pass --yes to skip confirmation.')
  }

  console.log(`\nReady to release ${tag} (${currentVersion} -> ${version}) on ${TARGET_BRANCH}:`)
  console.log('---')
  console.log(releaseNotes || '(empty)')
  console.log('---')

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  try {
    const answer = (await rl.question(`Commit, tag, and push ${tag} to ${REMOTE}? [y/N] `)).trim().toLowerCase()
    if (answer !== 'y' && answer !== 'yes') {
      console.log('Release aborted.')
      process.exit(0)
    }
  } finally {
    rl.close()
  }
}

const { rawTag, dryRun, yes, notes, notesFile } = parseArgs(process.argv.slice(2))

const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'))
const version = resolveVersion(rawTag, pkg.version)
const tag = `v${version}`

const branch = git(['rev-parse', '--abbrev-ref', 'HEAD'])
if (branch !== TARGET_BRANCH) {
  fail(`Must be on "${TARGET_BRANCH}" branch to release (currently on "${branch}").`)
}

if (git(['status', '--porcelain'])) {
  fail('Working tree is not clean. Commit or stash your changes first.')
}

if (refExists(`refs/tags/${tag}`)) {
  fail(`Tag "${tag}" already exists locally.`)
}

if (git(['ls-remote', '--tags', REMOTE, `refs/tags/${tag}`])) {
  fail(`Tag "${tag}" already exists on ${REMOTE}.`)
}

git(['fetch', REMOTE, TARGET_BRANCH, '--tags', '--quiet'], { inherit: true })

const [behind, ahead] = git(['rev-list', '--left-right', '--count', `${REMOTE}/${TARGET_BRANCH}...HEAD`])
  .split('\t')
  .map(Number)

if (behind > 0) {
  fail(`Local ${TARGET_BRANCH} is behind ${REMOTE}/${TARGET_BRANCH} by ${behind} commit(s). Pull before releasing.`)
}
if (ahead > 0) {
  fail(`Local ${TARGET_BRANCH} has ${ahead} unpushed commit(s). Push ${TARGET_BRANCH} first so CI runs on them.`)
}

const prevTag = findPreviousTag()
const releaseNotes = resolveReleaseNotes({ notes, notesFile, yes, dryRun, prevTag, tag })
const commitMessage = `Release ${tag}`
const tagMessage = releaseNotes ? `${commitMessage}\n\n${releaseNotes}` : commitMessage

if (dryRun) {
  console.log('[dry-run] All checks passed. Planned actions:')
  console.log(`  1. Update package.json version: ${pkg.version} -> ${version}`)
  console.log(`  2. Commit package.json: "${commitMessage}"`)
  console.log(`  3. Create annotated tag: ${tag}`)
  console.log(`  4. Push ${TARGET_BRANCH} and ${tag} to ${REMOTE}`)
  console.log('\n[dry-run] Release notes:')
  console.log('---')
  console.log(releaseNotes || '(empty)')
  console.log('---')
  process.exit(0)
}

if (!yes) {
  await confirmRelease({ currentVersion: pkg.version, version, tag, releaseNotes })
}

pkg.version = version
fs.writeFileSync(packageJsonPath, `${JSON.stringify(pkg, null, 2)}\n`)

git(['add', 'package.json'])
git(['commit', '-m', commitMessage], { inherit: true })
git(['tag', '-a', tag, '--cleanup=verbatim', '-F', '-'], { input: tagMessage })
git(['push', '--atomic', REMOTE, TARGET_BRANCH, tag], { inherit: true })

console.log(`Pushed ${tag} (package.json updated to ${version}). GitHub Actions will publish the release.`)
