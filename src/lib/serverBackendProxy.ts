import { getServerBaseUrl, redirectToLogin, refreshSessionWithToken, serverFetch, SessionRefreshResult, SessionRefreshTokens, setTokenCookies } from '@/lib/api'
import { backendPath } from '@/lib/backendPath'
import { isTokenExpired, shouldRefreshAccessToken } from '@/lib/jwt'
import { getDownloadContentDisposition, getProxiedFileSecurityHeaders } from '@/lib/proxyFileSecurity'
import { cookies } from 'next/headers'
import { NextRequest, NextResponse } from 'next/server'
import Logger from './Logger'

type CookieStore = Awaited<ReturnType<typeof cookies>>

type ResolvedProxyAuth =
  | {
      ok: true
      accessToken: string
      refreshedTokens: SessionRefreshTokens | null
    }
  | {
      ok: false
      status: number
      error: string
      refreshedTokens: SessionRefreshTokens | null
      retryAfter: string | null
    }

function isReadableStreamBody(body: BodyInit | null | undefined): body is ReadableStream<Uint8Array> {
  return typeof ReadableStream !== 'undefined' && body instanceof ReadableStream
}

export function attachRefreshedSessionCookies(response: NextResponse, refreshedTokens: SessionRefreshTokens | null): NextResponse {
  if (refreshedTokens) {
    setTokenCookies(response, refreshedTokens.accessToken, refreshedTokens.refreshToken)
  }
  return response
}

export type BackendProxyFetchResult =
  | {
      ok: true
      upstream: Response
      /** When set, access/refresh changed this request — call setTokenCookies on the NextResponse. */
      refreshedTokens: SessionRefreshTokens | null
    }
  | {
      ok: false
      status: number
      error: string
      refreshedTokens: SessionRefreshTokens | null
      retryAfter: string | null
    }

async function readUpstreamError(upstream: Response): Promise<string> {
  try {
    const text = await upstream.text()
    if (text?.trim()) {
      return text.trim()
    }
  } catch {
    // ignore
  }
  return `Backend error: ${upstream.statusText}`
}

function refreshedTokensIfDirty(
  tokens: { access: string | null; refresh: string | null },
  initial: { access: string | null; refresh: string | null }
): SessionRefreshTokens | null {
  if (!tokens.access) return null
  if (tokens.access === initial.access && tokens.refresh === initial.refresh) return null
  return { accessToken: tokens.access, refreshToken: tokens.refresh }
}

/**
 * Resolve cookie auth for an upstream request.
 * A missing or already-expired access token is refreshed before the upstream call.
 * When proactiveRefresh is true, also refresh inside the expiry buffer so a single-use
 * body stream is not sent with a token that is about to expire.
 */
async function resolveProxyAuth(cookieStore: CookieStore, options?: { proactiveRefresh?: boolean }): Promise<ResolvedProxyAuth> {
  const tokens = {
    access: cookieStore.get('access_token')?.value ?? null,
    refresh: cookieStore.get('refresh_token')?.value ?? null
  }
  const initial = { access: tokens.access, refresh: tokens.refresh }

  const dirtyTokens = () => refreshedTokensIfDirty(tokens, initial)

  if (!tokens.access && !tokens.refresh) {
    return { ok: false, status: 401, error: 'Unauthorized', refreshedTokens: null, retryAfter: null }
  }

  const applySession = (session: SessionRefreshResult) => {
    tokens.access = session.accessToken
    if (session.refreshToken) {
      tokens.refresh = session.refreshToken
    }
  }

  // null means the refresh succeeded. A transient status must not be reported as 401, or the proxy will clear cookies.
  const tryRefresh = async (): Promise<{ status: number; error: string; retryAfter: string | null } | null> => {
    if (!tokens.refresh) {
      return { status: 401, error: 'Unauthorized', retryAfter: null }
    }
    const outcome = await refreshSessionWithToken(tokens.refresh)
    if (outcome.kind === 'ok') {
      applySession(outcome.session)
      return null
    }
    if (outcome.kind === 'unauthorized') {
      return { status: 401, error: 'Unauthorized', retryAfter: null }
    }
    return { status: outcome.httpStatus, error: 'Token refresh failed', retryAfter: outcome.retryAfter }
  }

  // Buffered requests only retry after an upstream 401, so an expired access cookie has to be refreshed first.
  if (!tokens.access || isTokenExpired(tokens.access)) {
    if (tokens.access) {
      Logger.debug('[resolveProxyAuth] access token is expired')
    }
    const failure = await tryRefresh()
    if (failure) {
      return {
        ok: false,
        status: failure.status,
        error: failure.error,
        refreshedTokens: null,
        retryAfter: failure.retryAfter
      }
    }
  }

  // Early refresh while the access token still works. A failure only matters if that token is already expired.
  let proactiveFailure: { status: number; error: string; retryAfter: string | null } | null = null
  if (options?.proactiveRefresh && tokens.access && tokens.refresh && shouldRefreshAccessToken(tokens.access)) {
    proactiveFailure = await tryRefresh()
  }

  if (!tokens.access || isTokenExpired(tokens.access)) {
    return {
      ok: false,
      status: proactiveFailure?.status ?? 401,
      error: proactiveFailure?.error ?? 'Unauthorized - token may be expired',
      refreshedTokens: dirtyTokens(),
      retryAfter: proactiveFailure?.retryAfter ?? null
    }
  }

  return { ok: true, accessToken: tokens.access, refreshedTokens: dirtyTokens() }
}

function upstreamFetchWithAuth(accessToken: string, backendUrl: string, init?: RequestInit) {
  const headers = new Headers(init?.headers)
  headers.set('Authorization', `Bearer ${accessToken}`)
  const streaming = isReadableStreamBody(init?.body)
  if (streaming) {
    return serverFetch(backendUrl, {
      ...init,
      headers,
      duplex: 'half'
    })
  }
  return serverFetch(backendUrl, { ...init, headers })
}

async function toBackendProxyFetchResult(upstream: Response, refreshedTokens: SessionRefreshTokens | null): Promise<BackendProxyFetchResult> {
  if (upstream.status === 401) {
    return {
      ok: false,
      status: 401,
      error: 'Unauthorized - token may be expired',
      refreshedTokens,
      retryAfter: null
    }
  }

  if (!upstream.ok) {
    return {
      ok: false,
      status: upstream.status,
      error: await readUpstreamError(upstream),
      refreshedTokens,
      retryAfter: upstream.headers.get('retry-after')
    }
  }

  return { ok: true, upstream, refreshedTokens }
}

/**
 * Call the backend with cookie auth.
 *
 * A locally expired access token is refreshed before the upstream call. Buffered bodies
 * and GET requests may also retry once on 401. ReadableStream bodies are refreshed
 * proactively and piped with duplex: 'half' (single-use, no retry).
 */
export async function fetchBackendWithCookieRefresh(backendUrl: string, cookieStore: CookieStore, init?: RequestInit): Promise<BackendProxyFetchResult> {
  const streaming = isReadableStreamBody(init?.body)
  Logger.debug(
    `[fetchBackendWithCookieRefresh] has access: ${cookieStore.get('access_token')?.value != null}, has refresh: ${cookieStore.get('refresh_token')?.value != null}, streaming: ${streaming}`
  )

  const auth = await resolveProxyAuth(cookieStore, { proactiveRefresh: streaming })
  if (!auth.ok) {
    return auth
  }

  const upstream = await upstreamFetchWithAuth(auth.accessToken, backendUrl, init)
  Logger.debug(`[fetchBackendWithCookieRefresh] fetch: upstream: ${upstream.status}`)

  // This request already exchanged the refresh token. The upstream 401 was for the new access token.
  if (!streaming && upstream.status === 401 && !auth.refreshedTokens) {
    const refreshToken = cookieStore.get('refresh_token')?.value ?? null
    if (refreshToken) {
      const outcome = await refreshSessionWithToken(refreshToken)
      if (outcome.kind === 'ok') {
        const retried = await upstreamFetchWithAuth(outcome.session.accessToken, backendUrl, init)
        return toBackendProxyFetchResult(retried, {
          accessToken: outcome.session.accessToken,
          refreshToken: outcome.session.refreshToken
        })
      }
      if (outcome.kind === 'transient') {
        return {
          ok: false,
          status: outcome.httpStatus,
          error: 'Token refresh failed',
          refreshedTokens: auth.refreshedTokens,
          retryAfter: outcome.retryAfter
        }
      }
    }
  }

  return toBackendProxyFetchResult(upstream, auth.refreshedTokens)
}

/**
 * For browser navigation (`<a href>` downloads), 401 → redirect to login like internal-api/refresh.
 * Clients that send `Accept: application/json` keep a JSON body (e.g. programmatic use).
 */
export function respondProxyFailure(request: NextRequest, result: Extract<BackendProxyFetchResult, { ok: false }>): NextResponse {
  if (result.status === 401 && request.headers.get('accept') !== 'application/json') {
    return redirectToLogin(request, 'Session expired')
  }
  const response = NextResponse.json({ error: result.error }, { status: result.status })
  if (result.retryAfter) {
    response.headers.set('Retry-After', result.retryAfter)
  }
  return attachRefreshedSessionCookies(response, result.refreshedTokens)
}

type ProxyBackendResponseOptions = {
  logLabel: string
  errorMessage: string
}

type ProxyBackendStreamingOptions = ProxyBackendResponseOptions & {
  emptyBodyError?: string
  /** Fixed Content-Type. When omitted, uses the upstream type (the response is always an attachment). */
  contentType?: string
  cacheControl?: string
}

type ProxyBackendBufferedOptions = ProxyBackendResponseOptions & {
  defaultContentType?: string
  cacheControl: string
}

/**
 * Proxy a backend response stream through internal-api (cookie auth + token refresh).
 */
export async function proxyBackendStreamingResponse(
  request: NextRequest,
  cookieStore: CookieStore,
  backendUrl: string,
  options: ProxyBackendStreamingOptions,
  init?: RequestInit
): Promise<NextResponse> {
  try {
    const result = await fetchBackendWithCookieRefresh(backendUrl, cookieStore, init)
    if (!result.ok) {
      return respondProxyFailure(request, result)
    }

    const { upstream: response, refreshedTokens } = result

    if (!response.body) {
      return attachRefreshedSessionCookies(
        NextResponse.json({ error: options.emptyBodyError ?? 'Backend returned empty response stream' }, { status: 502 }),
        refreshedTokens
      )
    }

    const contentType = options.contentType || response.headers.get('content-type') || 'application/octet-stream'
    // Always an attachment, so an upstream HTML or SVG body never renders on the client origin.
    const contentDisposition = getDownloadContentDisposition(response.headers.get('content-disposition'))
    const contentLength = response.headers.get('content-length')

    return attachRefreshedSessionCookies(
      new NextResponse(response.body, {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'Content-Disposition': contentDisposition,
          ...(contentLength ? { 'Content-Length': contentLength } : {}),
          'Cache-Control': options.cacheControl ?? 'no-cache',
          'X-Content-Type-Options': 'nosniff'
        }
      }),
      refreshedTokens
    )
  } catch (error) {
    console.error(`[${options.logLabel}] Error fetching response:`, error)
    return NextResponse.json({ error: options.errorMessage }, { status: 500 })
  }
}

/**
 * Proxy a backend download stream through internal-api (cookie auth + token refresh).
 * Used by `<a href>` download routes so browsers keep working when the access token expires.
 */
export async function proxyBackendStreamingDownload(
  request: NextRequest,
  cookieStore: CookieStore,
  backendUrl: string,
  options: ProxyBackendResponseOptions,
  init?: RequestInit
): Promise<NextResponse> {
  return proxyBackendStreamingResponse(
    request,
    cookieStore,
    backendUrl,
    {
      ...options,
      emptyBodyError: 'Backend returned empty download stream'
    },
    init
  )
}

/**
 * Proxy a backend response buffered in memory (cookie auth + token refresh).
 * Used for smaller assets like ebook previews and file thumbnails.
 */
export async function proxyBackendBufferedResponse(
  request: NextRequest,
  cookieStore: CookieStore,
  backendUrl: string,
  options: ProxyBackendBufferedOptions
): Promise<NextResponse> {
  try {
    const result = await fetchBackendWithCookieRefresh(backendUrl, cookieStore)
    if (!result.ok) {
      return respondProxyFailure(request, result)
    }

    const { upstream: response, refreshedTokens } = result
    const body = await response.arrayBuffer()
    const secured = getProxiedFileSecurityHeaders(response.headers.get('content-type') || options.defaultContentType)

    return attachRefreshedSessionCookies(
      new NextResponse(body, {
        status: 200,
        headers: {
          ...secured.headers,
          'Cache-Control': options.cacheControl
        }
      }),
      refreshedTokens
    )
  } catch (error) {
    console.error(`[${options.logLabel}] Error fetching response:`, error)
    return NextResponse.json({ error: options.errorMessage }, { status: 500 })
  }
}

/**
 * Tagged template for a full backend URL. Each interpolated value is encoded as one path segment (see `backendPath`).
 * Returns null if any value is not a valid segment; answer that with `invalidPathParamResponse()`.
 *
 * @example buildBackendUrl`/api/items/${id}/file/${fileId}`
 */
export function buildBackendUrl(strings: TemplateStringsArray, ...values: string[]): string | null {
  const path = backendPath(strings, ...values)
  return path === null ? null : `${getServerBaseUrl()}${path}`
}

/** 400 for a route parameter that cannot be a backend path segment (see `buildBackendUrl`). */
export function invalidPathParamResponse(): NextResponse {
  return NextResponse.json({ error: 'Invalid path parameter' }, { status: 400 })
}
