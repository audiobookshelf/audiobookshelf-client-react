import { buildBackendUrl, invalidPathParamResponse } from '@/lib/serverBackendProxy'
import { proxyMultipartUploadRoute } from '@/lib/proxyMultipartUpload'
import { cookies } from 'next/headers'
import { NextRequest } from 'next/server'
import { rejectCrossOriginRequest } from '@/lib/sameOriginRequest'

/**
 * Proxy endpoint for cover uploads.
 *
 * Uses httpOnly cookies for auth and pipes multipart data to the backend.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const rejected = rejectCrossOriginRequest(request)
  if (rejected) return rejected

  const { id } = await params
  const cookieStore = await cookies()
  const backendUrl = buildBackendUrl`/api/items/${id}/cover`
  if (!backendUrl) return invalidPathParamResponse()

  return proxyMultipartUploadRoute(request, backendUrl, cookieStore, {
    forwardJsonResponse: true,
    logLabel: 'CoverUploadProxy',
    errorMessage: 'Failed to upload cover'
  })
}
