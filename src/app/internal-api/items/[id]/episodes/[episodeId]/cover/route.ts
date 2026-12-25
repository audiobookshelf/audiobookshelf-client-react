import { getPlaceholderCoverUrl } from '@/lib/coverUtils'
import { getProxiedFileSecurityHeaders } from '@/lib/proxyFileSecurity'
import { attachRefreshedSessionCookies, buildBackendUrl, fetchBackendWithCookieRefresh, invalidPathParamResponse } from '@/lib/serverBackendProxy'
import { cookies } from 'next/headers'
import { NextRequest, NextResponse } from 'next/server'

/** Authenticate the episode image without exposing RSS URLs or tokens in the browser. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string; episodeId: string }> }) {
  const { id, episodeId } = await params
  const backendUrl = buildBackendUrl`/api/items/${id}/episodes/${episodeId}/cover`
  if (!backendUrl) return invalidPathParamResponse()

  const result = await fetchBackendWithCookieRefresh(backendUrl, await cookies())
  if (!result.ok) {
    // The server already tried the show cover. Avoid a broken image if neither exists.
    const response =
      result.status === 404
        ? new NextResponse(null, { status: 307, headers: { Location: getPlaceholderCoverUrl(), 'Cache-Control': 'no-store' } })
        : new NextResponse(null, { status: result.status })
    return attachRefreshedSessionCookies(response, result.refreshedTokens)
  }

  const { upstream, refreshedTokens } = result
  const secured = getProxiedFileSecurityHeaders(upstream.headers.get('content-type'))
  return attachRefreshedSessionCookies(
    new NextResponse(upstream.body, { headers: { ...secured.headers, 'Cache-Control': upstream.headers.get('cache-control') ?? 'private, no-store' } }),
    refreshedTokens
  )
}
