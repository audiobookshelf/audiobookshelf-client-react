/**
 * The server serves the same API routes under two prefixes:
 * - `/api`: legacy clients (mobile apps, third-party clients). Response shapes never change.
 * - `/v3/api`: this web client. Responses may diverge from `/api`.
 *
 * Code in this client builds `/api/...` URLs. {@link toV3ApiUrl} sends them to `/v3/api/...` instead.
 */

/**
 * Socket.IO path for this web client (before {@link withBasePath}).
 * The server's v3 sockets may send event payloads that differ from the legacy `/socket.io`.
 */
export const V3_SOCKET_IO_PATH = '/v3/socket.io'

const API_PATH_REGEX = /^(https?:\/\/[^/]+)\/api(\/|\?|$)/

/**
 * Rewrites an absolute backend URL from the legacy `/api` prefix to `/v3/api`.
 * Other URLs (e.g. `/auth/refresh`, `/login`, `/status`) are returned unchanged.
 * Only the prefix is changed; the rest of the URL (path encoding, query) is kept as is.
 *
 * @example toV3ApiUrl('http://127.0.0.1:3333/api/libraries') // 'http://127.0.0.1:3333/v3/api/libraries'
 */
export function toV3ApiUrl(url: string): string {
  return url.replace(API_PATH_REGEX, '$1/v3/api$2')
}
