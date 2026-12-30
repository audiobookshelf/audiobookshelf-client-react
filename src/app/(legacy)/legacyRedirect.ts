import { notFound, redirect } from 'next/navigation'

/**
 * Pages in this route group handle Vue client URLs that have no library id. Each looks up the
 * entity and redirects to its page under /library/:libraryId. Vue URLs that need no lookup are
 * redirected by the proxy (see src/lib/legacyRoutes.ts).
 */

export type LegacySearchParams = Promise<Record<string, string | string[] | undefined>>

/** Redirect to a React path, keeping the query string of the Vue URL. No path means not found. */
export async function redirectWithQuery(path: string | null | undefined, searchParams: LegacySearchParams): Promise<never> {
  if (!path) notFound()
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(await searchParams)) {
    const values = Array.isArray(value) ? value : value === undefined ? [] : [value]
    for (const v of values) query.append(key, v)
  }
  const queryString = query.toString()
  redirect(queryString ? `${path}?${queryString}` : path)
}
