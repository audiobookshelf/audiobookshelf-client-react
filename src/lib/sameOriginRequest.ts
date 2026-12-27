import { NextResponse } from 'next/server'

type HeaderGetter = { get(name: string): string | null }

/**
 * Origin the browser used to reach the client (scheme://host[:port]).
 * The server may use an internal hostname; the browser must be sent to the URL it used.
 */
export function getClientOriginFromHeaders(headerStore: HeaderGetter, fallbackHost = 'localhost'): string {
  const host = headerStore.get('x-forwarded-host') || headerStore.get('host') || fallbackHost
  const protocols = headerStore
    .get('x-forwarded-proto')
    ?.toLowerCase()
    .split(',')
    .map((value) => value.trim())
  if (protocols?.includes('https')) return `https://${host}`
  if (protocols?.includes('http')) return `http://${host}`

  const protocol = host.includes('localhost') || host.includes('127.0.0.1') ? 'http' : 'https'
  return `${protocol}://${host}`
}

function normalizeOrigin(value: string): string | null {
  try {
    return new URL(value).origin
  } catch {
    return null
  }
}

/**
 * Whether a request was sent by a page on the client's own origin.
 *
 * Sec-Fetch-Site is preferred: the browser sets it, a page cannot, and it does not depend on the
 * reverse proxy forwarding the right host and scheme. A sibling subdomain or another port on the
 * same host is 'same-site', not 'same-origin', and is refused: SameSite=Lax cookies reach it.
 * Browsers without fetch metadata send Origin on every cross-origin POST, so it is compared next.
 * With neither header the sender is not a browser, so there is no session to ride on.
 */
export function isSameOriginRequest(headerStore: HeaderGetter): boolean {
  const fetchSite = headerStore.get('sec-fetch-site')
  if (fetchSite) return fetchSite === 'same-origin'

  const origin = headerStore.get('origin')
  if (origin) {
    const requestOrigin = normalizeOrigin(origin)
    return requestOrigin !== null && requestOrigin === normalizeOrigin(getClientOriginFromHeaders(headerStore))
  }

  return true
}

/**
 * Whether the body is declared as JSON. request.json() parses any body, and a cross-site
 * <form enctype="text/plain"> can send one that parses, without a CORS preflight.
 */
export function isJsonRequest(headerStore: HeaderGetter): boolean {
  const mediaType = headerStore.get('content-type')?.split(';')[0].trim().toLowerCase()
  return mediaType === 'application/json'
}

/**
 * CSRF guard for state-changing /internal-api route handlers. Next checks Origin only for Server
 * Actions, and the proxy does not run on /internal-api, so each POST handler calls this first.
 * Returns the error response to send, or null when the request may proceed.
 */
export function rejectCrossOriginRequest(request: Request, { requireJson = false }: { requireJson?: boolean } = {}): NextResponse | null {
  if (!isSameOriginRequest(request.headers)) {
    return NextResponse.json({ error: 'Cross-origin request refused' }, { status: 403 })
  }
  if (requireJson && !isJsonRequest(request.headers)) {
    return NextResponse.json({ error: 'Content-Type must be application/json' }, { status: 415 })
  }
  return null
}
