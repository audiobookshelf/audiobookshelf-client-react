import { getServerBaseUrl } from '@/lib/api'
import { rejectCrossOriginRequest } from '@/lib/sameOriginRequest'
import { attachRefreshedSessionCookies, fetchBackendWithCookieRefresh, respondProxyFailure } from '@/lib/serverBackendProxy'
import { cookies } from 'next/headers'
import { NextRequest, NextResponse } from 'next/server'

/**
 * Mints a short-lived socket ticket for the browser.
 *
 * The access token lives in an httpOnly cookie, so page scripts cannot authenticate the socket
 * with it. The backend signs a ticket that only the socket `auth` event accepts (the REST API
 * rejects it), and it expires within a minute. A route handler rather than a server action so
 * reconnects do not wait in the server action queue.
 */
export async function POST(request: NextRequest) {
  const rejected = rejectCrossOriginRequest(request)
  if (rejected) return rejected

  try {
    const cookieStore = await cookies()
    const result = await fetchBackendWithCookieRefresh(`${getServerBaseUrl()}/api/socket-ticket`, cookieStore, { method: 'POST' })
    if (!result.ok) {
      return respondProxyFailure(request, result)
    }

    const { ticket } = (await result.upstream.json()) as { ticket?: unknown }
    if (typeof ticket !== 'string' || !ticket) {
      return attachRefreshedSessionCookies(NextResponse.json({ error: 'Backend returned no socket ticket' }, { status: 502 }), result.refreshedTokens)
    }

    const response = NextResponse.json({ ticket }, { headers: { 'Cache-Control': 'no-store' } })
    return attachRefreshedSessionCookies(response, result.refreshedTokens)
  } catch (error) {
    console.error('[SocketTicket] Error fetching socket ticket:', error)
    return NextResponse.json({ error: 'Failed to get socket ticket' }, { status: 500 })
  }
}
