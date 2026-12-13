import { buildBackendUrl, invalidPathParamResponse, proxyBackendStreamingResponse } from '@/lib/serverBackendProxy'
import { cookies } from 'next/headers'
import { NextRequest } from 'next/server'

/**
 * Proxy endpoint for podcast library OPML export.
 * Always a download with a fixed XML type, so the response can never render on the client origin.
 * No filename here: it would override the `download` attribute the client sets to the library name.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const cookieStore = await cookies()
  const backendUrl = buildBackendUrl`/api/libraries/${id}/opml`
  if (!backendUrl) return invalidPathParamResponse()

  return proxyBackendStreamingResponse(request, cookieStore, backendUrl, {
    logLabel: 'LibraryOpml',
    errorMessage: 'Failed to fetch library OPML',
    emptyBodyError: 'Backend returned empty OPML response',
    contentType: 'application/xml'
  })
}
