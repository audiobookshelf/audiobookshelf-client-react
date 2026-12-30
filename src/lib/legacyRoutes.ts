/**
 * Redirects for URLs of the Vue web client (server v2), so bookmarks and links saved elsewhere,
 * such as the website link of an RSS feed, keep working.
 *
 * The paths mapped here need no lookup. Vue paths without the library id (`/item/:id`,
 * `/author/:id`, `/collection/:id`, `/playlist/:id`, `/audiobook/:id/...`) are pages under
 * `src/app/(legacy)` that look the entity up and redirect.
 */

const SETTINGS_PAGES = ['users', 'api-keys', 'authentication', 'backups', 'email', 'item-metadata-utils', 'libraries', 'notifications', 'rss-feeds']

const LEGACY_ROUTES: [RegExp, (...groups: string[]) => string][] = [
  [/^\/config$/, () => '/settings/general'],
  [/^\/config\/users\/([^/]+)\/sessions$/, (userId) => `/settings/listening-sessions/${userId}`],
  [/^\/config\/sessions$/, () => '/settings/listening-sessions'],
  [/^\/config\/log$/, () => '/settings/logs'],
  [/^\/config\/stats$/, () => '/account/stats'],
  [new RegExp(`^/config/(${SETTINGS_PAGES.join('|')})((?:/[^/]+)*)$`), (page, rest) => `/settings/${page}${rest}`],
  [/^\/library\/([^/]+)\/bookshelf$/, (libraryId) => `/library/${libraryId}/items`],
  [/^\/library\/([^/]+)\/bookshelf\/(series|collections|playlists|authors)$/, (libraryId, entityType) => `/library/${libraryId}/${entityType}`],
  [/^\/library\/([^/]+)\/podcast\/latest$/, (libraryId) => `/library/${libraryId}/latest`],
  [/^\/library\/([^/]+)\/podcast\/download-queue$/, (libraryId) => `/library/${libraryId}/download-queue`],
  [/^\/library\/([^/]+)\/podcast\/search$/, (libraryId) => `/library/${libraryId}/add-podcast`],
  // The Vue batch edit and upload pages have no library in the URL, and the batch selection is lost
  [/^\/(batch|upload|oops)$/, () => '/library']
]

/**
 * The React path for a Vue client path, or null when the path is not a Vue-only path.
 * The query string is not part of `pathname`; the caller keeps it.
 */
export function getLegacyRedirectPath(pathname: string): string | null {
  // A loop rather than /\/+$/, which is quadratic on a long run of slashes
  let end = pathname.length
  while (end > 1 && pathname[end - 1] === '/') end--
  const path = pathname.slice(0, end)
  for (const [pattern, toPath] of LEGACY_ROUTES) {
    const match = pattern.exec(path)
    if (match) return toPath(...match.slice(1))
  }
  return null
}
