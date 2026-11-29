/**
 * Bumps `package.json` to the given semver version (or bump keyword), commits,
 * creates an annotated `v<version>` tag, and pushes both `master` and the tag
 * to `origin` so `.github/workflows/release-runtime.yml` builds and publishes
 * the GitHub Release.
 *
 * Usage: pnpm release <tag|major|minor|patch|...> [--dry-run]
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import semver from 'semver'

const TARGET_BRANCH = 'master'
const REMOTE = 'origin'
const BUMP_TYPES = ['major', 'minor', 'patch', 'premajor', 'preminor', 'prepatch', 'prerelease']
const USAGE = 'Usage: pnpm release <tag|major|minor|patch|...> [--dry-run]\nExample: pnpm release v0.3.0 | pnpm release patch'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const packageJsonPath = path.join(root, 'package.json')

function fail(message) {
  console.error(`Error: ${message}`)
  process.exit(1)
}

function git(args, { inherit = false } = {}) {
  try {
    const out = execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: inherit ? 'inherit' : ['ignore', 'pipe', 'pipe']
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

function parseArgs(argv) {
  let rawTag = null
  let dryRun = false

  for (const arg of argv) {
    if (arg === '--') continue
    if (arg === '-h' || arg === '--help') {
      console.log(USAGE)
      process.exit(0)
    }
    if (arg === '--dry-run') {
      dryRun = true
      continue
    }
    if (arg.startsWith('-')) fail(`Unknown option: ${arg}\n${USAGE}`)
    if (rawTag !== null) fail(`Unexpected argument: ${arg}\n${USAGE}`)
    rawTag = arg
  }

  if (!rawTag) fail(`Missing version or bump argument.\n${USAGE}`)

  return { rawTag, dryRun }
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

const { rawTag, dryRun } = parseArgs(process.argv.slice(2))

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

git(['fetch', REMOTE, TARGET_BRANCH, '--quiet'], { inherit: true })

const [behind, ahead] = git(['rev-list', '--left-right', '--count', `${REMOTE}/${TARGET_BRANCH}...HEAD`])
  .split('\t')
  .map(Number)

if (behind > 0) {
  fail(`Local ${TARGET_BRANCH} is behind ${REMOTE}/${TARGET_BRANCH} by ${behind} commit(s). Pull before releasing.`)
}
if (ahead > 0) {
  fail(`Local ${TARGET_BRANCH} has ${ahead} unpushed commit(s). Push ${TARGET_BRANCH} first so CI runs on them.`)
}

if (git(['ls-remote', '--tags', REMOTE, `refs/tags/${tag}`])) {
  fail(`Tag "${tag}" already exists on ${REMOTE}.`)
}

const commitMessage = `Release ${tag}`
const tagMessage = `Release ${tag}`

if (dryRun) {
  console.log('[dry-run] All checks passed. Planned actions:')
  console.log(`  1. Update package.json version: ${pkg.version} -> ${version}`)
  console.log(`  2. Commit package.json: "${commitMessage}"`)
  console.log(`  3. Create annotated tag: ${tag} ("${tagMessage}")`)
  console.log(`  4. Push ${TARGET_BRANCH} and ${tag} to ${REMOTE}`)
  process.exit(0)
}

pkg.version = version
fs.writeFileSync(packageJsonPath, `${JSON.stringify(pkg, null, 2)}\n`)

git(['add', 'package.json'])
git(['commit', '-m', commitMessage], { inherit: true })
git(['tag', '-a', tag, '-m', tagMessage])
git(['push', '--atomic', REMOTE, TARGET_BRANCH, tag], { inherit: true })

console.log(`Pushed ${tag} (package.json updated to ${version}). GitHub Actions will publish the release.`)
