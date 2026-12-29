/**
 * Drafts release notes from the commits and PRs since the previous `v*` tag. Shared by release.mjs and
 * release-notes.mjs, so that both start from the same list of changes.
 */
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const TARGET_BRANCH = 'master'
export const REMOTE = 'origin'
// Weblate commits one translator's work per language; these become the "More strings translated" credits.
const WEBLATE_COMMIT_PATTERN = /^(?:Translated|Added translation) using Weblate \((?<language>.+)\)$/
const WEBLATE_FORK_OWNER = 'weblate'
// Maintainers are not listed as translators (same defaults as audiobookshelf/get-translator-credits).
const TRANSLATION_CREDIT_EXCLUDED_LOGINS = new Set(['advplyr', 'nichwall'])

export const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

export function fail(message) {
  console.error(`Error: ${message}`)
  process.exit(1)
}

export function git(args, { inherit = false, input } = {}) {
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

export function refExists(ref) {
  try {
    execFileSync('git', ['rev-parse', '--verify', '--quiet', ref], { cwd: root, stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

/** The last release tag at or before `ref`. */
export function findPreviousTag(ref) {
  try {
    return execFileSync('git', ['describe', '--tags', '--abbrev=0', '--match', 'v*', ref], {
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

function fetchGithubAuthors(repoSlug, prevTag, ref) {
  const logins = new Map()
  if (!repoSlug || !prevTag) return logins
  try {
    const headSha = git(['rev-parse', `${ref}^{commit}`])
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

/** Lists the PRs and commits in `ref` since `prevTag`. `newTag` is only used in the changelog link. */
export function buildDraftNotes(prevTag, newTag, ref) {
  const repoUrl = getRepoWebUrl()
  const repoSlug = getGithubRepoSlug(repoUrl)
  const repoOwner = repoSlug ? repoSlug.split('/')[0].toLowerCase() : null
  const githubAuthors = fetchGithubAuthors(repoSlug, prevTag, ref)

  const range = prevTag ? `${prevTag}..${ref}` : ref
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
