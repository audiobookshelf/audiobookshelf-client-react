import { ApiError } from './apiErrors'

/**
 * Encode one value from a route parameter for use as a single backend URL path segment.
 * Returns null for an empty value or a dot segment, which `fetch` would resolve against the path.
 * Next decodes `%2F` and `%3F` in route params, so an unencoded value can steer the request to another endpoint.
 */
export function encodeBackendPathSegment(value: string): string | null {
  if (typeof value !== 'string' || value === '' || value === '.' || value === '..') return null
  return encodeURIComponent(value)
}

/**
 * Tagged template that builds a backend path, encoding each interpolated value as one path segment.
 * Returns null if any value is not a valid segment.
 *
 * @example backendPath`/api/items/${id}/file/${fileId}`
 */
export function backendPath(strings: TemplateStringsArray, ...values: string[]): string | null {
  let path = strings[0]
  for (let i = 0; i < values.length; i++) {
    const segment = encodeBackendPathSegment(values[i])
    if (segment === null) return null
    path += segment + strings[i + 1]
  }
  return path
}

/**
 * Tagged template for a backend API path. Each interpolated value is encoded as one path segment
 * (see `backendPath`), so an id from a decoded route param or a server action argument cannot
 * steer the request to another endpoint. Put any query string after the tagged part.
 * Throws a 404 ApiError for a value that is not a valid segment (empty, `.` or `..`).
 *
 * @example `${apiPath`/api/items/${itemId}`}?${params.toString()}`
 */
export function apiPath(strings: TemplateStringsArray, ...values: Array<string | number>): string {
  const path = backendPath(strings, ...values.map(String))
  if (path === null) throw new ApiError('Not Found', 404, 'Not Found')
  return path
}
