import { getServerBaseUrl } from '@/lib/api'
import { proxyBackendStreamingDownload } from '@/lib/serverBackendProxy'
import { cookies } from 'next/headers'
import { NextRequest, NextResponse } from 'next/server'
import { rejectCrossOriginRequest } from '@/lib/sameOriginRequest'

async function parseEpisodesFromRequest(request: NextRequest): Promise<unknown> {
  const contentType = request.headers.get('content-type') || ''
  if (contentType.includes('application/json')) {
    const body = await request.json()
    return body?.episodes
  }
  const formData = await request.formData()
  const raw = formData.get('episodes')
  if (typeof raw !== 'string') return null
  return JSON.parse(raw)
}

/**
 * Proxy endpoint for multi-episode podcast downloads (zip).
 * Accepts form-encoded `episodes` JSON (for native streaming form POST) or JSON `{ episodes }`.
 */
export async function POST(request: NextRequest) {
  const rejected = rejectCrossOriginRequest(request)
  if (rejected) return rejected

  let episodes: unknown
  try {
    episodes = await parseEpisodesFromRequest(request)
  } catch {
    return NextResponse.json({ error: 'Invalid episodes payload' }, { status: 400 })
  }

  if (!Array.isArray(episodes) || episodes.length === 0) {
    return NextResponse.json({ error: 'Missing episodes payload' }, { status: 400 })
  }

  const cookieStore = await cookies()
  const backendUrl = `${getServerBaseUrl()}/api/podcasts/episodes/batch/download`

  return proxyBackendStreamingDownload(
    request,
    cookieStore,
    backendUrl,
    {
      logLabel: 'PodcastEpisodesDownload',
      errorMessage: 'Failed to fetch podcast episodes download'
    },
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ episodes })
    }
  )
}
