/**
 * Bumps `package.json` to the given semver version (or bump keyword), drafts
 * release notes from commits and PRs since the previous `v*` tag, has an AI
 * rewrite them if one is chosen (see release-notes.mjs), commits, creates an
 * annotated `v<version>` tag containing the release notes, and pushes both
 * `master` and the tag to `origin` so `.github/workflows/release-runtime.yml`
 * builds and publishes the GitHub Release.
 *
 * Usage: see USAGE below, or run pnpm release --help
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline/promises'
import semver from 'semver'
import { REMOTE, TARGET_BRANCH, buildDraftNotes, fail, findPreviousTag, git, refExists, root } from './release-draft.mjs'

const BUMP_TYPES = ['major', 'minor', 'patch', 'premajor', 'preminor', 'prepatch', 'prerelease']
const USAGE = `Usage: pnpm release <tag|major|minor|patch|...> [options]

Options:
  --ai <name>              Rewrite the drafted notes with this AI: claude or agy
  --model <name>           Model for --ai
  --ai-command <command>   Rewrite the drafted notes with any other command
  --no-ai                  Use the draft as it is
  --notes <text>           Use this text as the notes
  --notes-file <path>      Use this file as the notes
  --dry-run                Check everything and print the notes, without releasing
  --yes, -y                Release without editor or confirmation. Uses the draft as it is

RELEASE_NOTES_AI, RELEASE_NOTES_AI_MODEL and RELEASE_NOTES_AI_COMMAND set a default AI.
See pnpm release-notes --help for details, and to preview the notes or try it on an earlier release.

Example: pnpm release v0.4.0 | pnpm release patch --ai claude`

const packageJsonPath = path.join(root, 'package.json')

/** Runs release-notes.mjs, so that a release gets the same notes as trying it with `pnpm release-notes`. */
function rewriteNotes(draft, aiArgs) {
  const result = spawnSync(process.execPath, [path.join(root, 'scripts', 'release-notes.mjs'), '-', ...aiArgs], {
    cwd: root,
    encoding: 'utf8',
    input: draft,
    stdio: ['pipe', 'pipe', 'inherit']
  })
  if (result.error || result.status !== 0) {
    fail('Could not rewrite the release notes. Nothing was released. Try again, or use the draft as it is with --no-ai.')
  }
  return result.stdout.trim()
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
  let noAi = false
  const aiArgs = []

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
    if (arg === '--no-ai') {
      noAi = true
      continue
    }
    const aiOption = arg.match(/^(--(?:ai|model|ai-command))(?:=(.*))?$/s)
    if (aiOption) {
      const value = aiOption[2] ?? argv[++i]
      if (!value) fail(`Missing value for ${aiOption[1]}.\n${USAGE}`)
      aiArgs.push(`${aiOption[1]}=${value}`)
      continue
    }
    if (arg.startsWith('-')) fail(`Unknown option: ${arg}\n${USAGE}`)
    if (rawTag !== null) fail(`Unexpected argument: ${arg}\n${USAGE}`)
    rawTag = arg
  }

  if (!rawTag) fail(`Missing version or bump argument.\n${USAGE}`)
  if (notes !== null && notesFile !== null) fail('Cannot use both --notes and --notes-file.')
  if (aiArgs.length > 0) {
    if (noAi) fail('Cannot use --no-ai with other AI options.')
    if (notes !== null || notesFile !== null) fail('Cannot use AI options with --notes or --notes-file.')
    if (yes) fail('Cannot use AI options with --yes, because nobody would check the notes. Review them first, then pass them with --notes-file.')
  }

  return { rawTag, dryRun, yes, notes, notesFile, noAi, aiArgs }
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

function resolveReleaseNotes({ notes, notesFile, yes, dryRun, noAi, aiArgs, prevTag, tag }) {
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

  let draft = buildDraftNotes(prevTag, tag, 'HEAD')
  if (yes) return draft
  if (aiArgs.length > 0 || (!noAi && (process.env.RELEASE_NOTES_AI || process.env.RELEASE_NOTES_AI_COMMAND))) {
    draft = rewriteNotes(draft, aiArgs)
  } else if (!noAi) {
    console.log('Tip: --ai claude or --ai agy rewrites these notes into a readable form. Set RELEASE_NOTES_AI to make it the default.')
  }
  return dryRun ? draft : editReleaseNotes(draft, tag)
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

const { rawTag, dryRun, yes, notes, notesFile, noAi, aiArgs } = parseArgs(process.argv.slice(2))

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

const prevTag = findPreviousTag('HEAD')
const releaseNotes = resolveReleaseNotes({ notes, notesFile, yes, dryRun, noAi, aiArgs, prevTag, tag })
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
