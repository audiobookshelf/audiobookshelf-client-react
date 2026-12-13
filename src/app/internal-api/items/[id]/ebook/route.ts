import { buildBackendUrl, invalidPathParamResponse, proxyBackendBufferedResponse } from '@/lib/serverBackendProxy'
import { cookies } from 'next/headers'
import { NextRequest } from 'next/server'

/**
 * Proxy endpoint for primary ebook file requests.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const cookieStore = await cookies()
  const backendUrl = buildBackendUrl`/api/items/${id}/ebook`
  if (!backendUrl) return invalidPathParamResponse()

  return proxyBackendBufferedResponse(request, cookieStore, backendUrl, {
    logLabel: 'EbookProxy',
    errorMessage: 'Failed to fetch ebook',
    cacheControl: 'private, no-cache'
  })
}
