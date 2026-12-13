'use server'

import * as api from '@/lib/api'
import { apiPath } from '@/lib/backendPath'
import type { PlaybackSession, StartSessionPayload } from '@/types/api'
import { headers } from 'next/headers'

interface SessionSyncData {
  currentTime: number
  timeListened: number
}

/**
 * Start a playback session for a library item
 * @param libraryItemId
 * @param payload - Session configuration
 * @param episodeId - Optional episode ID for podcasts
 */
export async function startPlaybackSession(libraryItemId: string, payload: StartSessionPayload, episodeId?: string): Promise<PlaybackSession> {
  const path = episodeId ? apiPath`/api/items/${libraryItemId}/play/${episodeId}` : apiPath`/api/items/${libraryItemId}/play`

  const headersList = await headers()
  const userAgent = headersList.get('user-agent') || ''

  const session = await api.apiRequest<PlaybackSession>(path, {
    method: 'POST',
    body: JSON.stringify(payload),
    headers: {
      'User-Agent': userAgent
    }
  })
  // An empty response stays empty, so the caller still sees that no session started
  if (!session) return session
  // The server embeds the whole expanded library item (every podcast episode), which the player never reads.
  // Drop it here so it is not serialized to the browser.
  return { ...session, libraryItem: null }
}

/**
 * Sync playback progress with the server
 * @param sessionId
 * @param syncData - Current time and listening time data
 */
export async function syncPlaybackSession(sessionId: string, syncData: SessionSyncData): Promise<void> {
  const headersList = await headers()
  const userAgent = headersList.get('user-agent') || ''

  await api.apiRequest<void>(apiPath`/api/session/${sessionId}/sync`, {
    method: 'POST',
    body: JSON.stringify(syncData),
    headers: {
      'User-Agent': userAgent
    }
  })
}

/**
 * Close a playback session
 * @param sessionId
 * @param syncData - Optional final sync data (null if no progress to save)
 */
export async function closePlaybackSession(sessionId: string, syncData: SessionSyncData | null): Promise<void> {
  const headersList = await headers()
  const userAgent = headersList.get('user-agent') || ''

  await api.apiRequest<void>(apiPath`/api/session/${sessionId}/close`, {
    method: 'POST',
    body: syncData ? JSON.stringify(syncData) : undefined,
    headers: {
      'User-Agent': userAgent
    }
  })
}

export async function createBookmarkAction(libraryItemId: string, payload: { time: number; title: string }) {
  return api.createBookmark(libraryItemId, payload)
}

export async function updateBookmarkAction(libraryItemId: string, payload: { time: number; title: string }) {
  return api.updateBookmark(libraryItemId, payload)
}

export async function removeBookmarkAction(libraryItemId: string, time: number) {
  return api.removeBookmark(libraryItemId, time)
}
