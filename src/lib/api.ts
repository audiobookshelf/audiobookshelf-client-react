import { cookies, headers } from 'next/headers'
import { COOKIE_NAMES, PreferenceCookieOptions, setPreferenceCookie } from '@/lib/cookies'
import { getClientOriginFromHeaders } from '@/lib/sameOriginRequest'
import { redirect } from 'next/navigation'
import { NextResponse } from 'next/server'
import { cache } from 'react'
import {
  AudibleChapterSearchResult,
  AudioBookmark,
  AuthenticationSettings,
  AuthenticationSettingsPatch,
  Author,
  AuthorImagePayload,
  AuthorQuickMatchPayload,
  AuthorResponse,
  AuthorUpdateResponse,
  BatchDeletePodcastEpisodesResponse,
  BatchGetLibraryItemsResponse,
  BatchGetPodcastEpisodesItem,
  BatchGetPodcastEpisodesResponse,
  BatchUpdateLibraryItemPayload,
  BatchUpdateLibraryItemsResponse,
  BatchUpdatePodcastEpisodePayload,
  BookSearchResult,
  Chapter,
  Collection,
  CreateApiKeyPayload,
  CreateCustomMetadataProviderPayload,
  CreateCustomMetadataProviderResponse,
  CreatePodcastPayload,
  CreatePodcastsFromOpmlPayload,
  CreateUpdateApiKeyResponse,
  CreateUserResponse,
  EmailSettingsFormFields,
  EReaderDevice,
  FetchPodcastFeedResponse,
  FFProbeData,
  GetApiKeysResponse,
  GetAuthSessionsResponse,
  GetAuthorsResponse,
  GetBackupsResponse,
  GetCollectionsResponse,
  GetCustomMetadataProvidersResponse,
  GetEmailSettingsResponse,
  GetEpisodeDownloadQueueResponse,
  GetFilesystemPathsResponse,
  GetLibrariesResponse,
  GetLibraryItemsResponse,
  GetListeningSessionsResponse,
  GetLoggerDataResponse,
  GetNarratorsResponse,
  GetNotificationsResponse,
  GetOpenListeningSessionsResponse,
  GetPlaylistsResponse,
  GetPodcastTitlesResponse,
  GetRecentEpisodesResponse,
  GetRssFeedsResponse,
  GetSeriesResponse,
  GetUsersResponse,
  Library,
  LibraryFilterData,
  LibraryItem,
  LibraryStatsResponse,
  ListeningStats,
  M4bEncodeOptions,
  MediaItemShare,
  MetadataObject,
  MetadataProvidersResponse,
  MutateBackupsResponse,
  NotificationFormPayload,
  NotificationSettings,
  NotificationSettingsPatch,
  NotificationUpdatePayload,
  OpenMediaItemSharePayload,
  OpenRssFeedPayload,
  OpenRssFeedResponse,
  OrderedTrackFileData,
  ParseOpmlFeedsResponse,
  PersonalizedShelf,
  Playlist,
  PlaylistItemPayload,
  PodcastEpisode,
  PodcastLibraryItem,
  PodcastSearchResult,
  RssPodcastEpisode,
  SaveLibraryOrderApiResponse,
  SearchLibraryResponse,
  SearchPodcastEpisodeResponse,
  SearchPodcastEpisodeResult,
  Series,
  ServerStatus,
  ServerYearStats,
  TasksResponse,
  UpdateAuthorPayload,
  UpdateAuthSettingsResponse,
  UpdateChaptersResponse,
  UpdateEmailSettingsResponse,
  UpdateEReaderDevicesResponse,
  UpdateLibraryItemMediaPayload,
  UpdateLibraryItemMediaResponse,
  UpdatePodcastEpisodePayload,
  UpdateUserResponse,
  UploadCoverResponse,
  User,
  UserAccountPayload,
  UserLoginResponse,
  UserYearStats
} from '../types/api'

import { ApiError, NetworkError, UnauthorizedError } from './apiErrors'
import { apiPath } from './backendPath'
import { getBasePath, getSafeRedirectPath, withBasePath } from './basePath'
import { isNextRedirectError } from './nextErrors'
import { getServerBaseUrl, serverFetch } from './serverFetch'
import { getUserDefaultUrlPath } from './userPermissions'

export { getServerBaseUrl, serverFetch }

const PUBLIC_ENDPOINTS = ['/status']
const refreshTokenExpiry = parseInt(process.env.REFRESH_TOKEN_EXPIRY || '') || 7 * 24 * 60 * 60 // 7 days
const accessTokenExpiry = parseInt(process.env.ACCESS_TOKEN_EXPIRY || '') || 12 * 60 * 60 // 12 hours

export function getClientBaseUrlFromRequest(request: Request): string {
  return getClientOriginFromHeaders(request.headers)
}

/**
 * Browser-facing app base URL (origin + ROUTER_BASE_PATH), e.g. for OIDC callback URLs.
 * Parallels the server's getRequestOrigin() plus global.RouterBasePath (see OidcAuthStrategy).
 */
export function getClientBaseUrlFromHeaders(headerStore: { get(name: string): string | null }): string {
  return `${getClientOriginFromHeaders(headerStore)}${getBasePath()}`
}

export async function getClientBaseUrl(): Promise<string> {
  return getClientBaseUrlFromHeaders(await headers())
}

/**
 * Drop session cookies so a wiped/rotated server cannot reuse them.
 * Includes OIDC leftovers — a stale auth_method=openid from another DB will crash ABS logout
 * when OpenID is not configured.
 */
export function clearSessionCookies(response: NextResponse) {
  response.cookies.delete('access_token')
  response.cookies.delete('refresh_token')
  response.cookies.delete('auth_method')
  response.cookies.delete('openid_id_token')
}

/**
 * Send the browser to /login with an error hint and drop session cookies (session cannot continue).
 * Must clear access_token too — proxy only checks JWT expiry, so a stale token after a DB wipe
 * would otherwise bounce /login → /library forever.
 */
export function redirectToLogin(request: Request, errorMessage: string): NextResponse {
  // Route handler redirects are sent verbatim, so the base path has to be added here.
  const login = new URL(withBasePath('/login'), getClientBaseUrlFromRequest(request))
  login.searchParams.set('error', errorMessage)
  const response = NextResponse.redirect(login)
  clearSessionCookies(response)
  return response
}

/**
 * Shared shape for `response.cookies` and `cookies()` from `next/headers` (both expose `.set`).
 * maxAgeSeconds is the env JWT lifetime; cookie maxAge is slightly shorter so the cookie expires
 * before the token is rejected (5 second buffer).
 */
function sessionCookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    secure: false,
    sameSite: 'lax' as const,
    path: '/',
    maxAge: Math.max(maxAgeSeconds - 5, 5)
  }
}

type SessionCookieSetter = {
  set(name: string, value: string, options: ReturnType<typeof sessionCookieOptions> | PreferenceCookieOptions): void
}

function writeSessionCookies(store: SessionCookieSetter, accessToken: string, refreshToken: string | null) {
  store.set('access_token', accessToken, sessionCookieOptions(accessTokenExpiry))
  if (refreshToken) {
    store.set('refresh_token', refreshToken, sessionCookieOptions(refreshTokenExpiry))
  }
}

export function setLanguageCookie(store: SessionCookieSetter, language: string | null | undefined) {
  if (language) {
    setPreferenceCookie(store, COOKIE_NAMES.language, language)
  }
}

/**
 * The NextJS server sets its own cookies separate from the Audiobookshelf server
 * because the Abs Server cookies are not available to NextJS for server-side rendering.
 */
export function setTokenCookies(response: NextResponse, accessToken: string, refreshToken: string | null) {
  writeSessionCookies(response.cookies, accessToken, refreshToken)
}

/** New tokens from POST /auth/refresh */
export type SessionRefreshTokens = {
  accessToken: string
  refreshToken: string | null
}

/** Full `/auth/refresh` payload used by internal-api/refresh for redirects. */
export type SessionRefreshResult = SessionRefreshTokens & {
  userDefaultLibraryId: string | null
  userType: string
}

/**
 * Outcome of POST /auth/refresh.
 * Only `unauthorized` (HTTP 401) means the refresh token was rejected.
 * Rate limits, server errors, network failures, and a 200 without an access token are `transient` and must not clear cookies.
 */
export type SessionRefreshOutcome =
  { kind: 'ok'; session: SessionRefreshResult } | { kind: 'unauthorized' } | { kind: 'transient'; httpStatus: number; retryAfter: string | null }

/**
 * Exchange a refresh token for new session tokens (server-side).
 * Used by internal-api/refresh and download proxies that cannot rely on a redirect.
 */
export async function refreshSessionWithToken(refreshToken: string): Promise<SessionRefreshOutcome> {
  const baseUrl = getServerBaseUrl()
  let refreshResponse: Response
  try {
    refreshResponse = await serverFetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-refresh-token': refreshToken
      }
    })
  } catch (error) {
    console.error('Token refresh request failed:', error)
    return { kind: 'transient', httpStatus: 503, retryAfter: null }
  }

  if (refreshResponse.status === 401) {
    return { kind: 'unauthorized' }
  }

  if (!refreshResponse.ok) {
    return {
      kind: 'transient',
      httpStatus: refreshResponse.status,
      retryAfter: refreshResponse.headers.get('retry-after')
    }
  }

  let data: {
    userDefaultLibraryId?: string | null
    user?: { accessToken?: string; refreshToken?: string; type?: string }
  }
  try {
    data = (await refreshResponse.json()) as typeof data
  } catch (error) {
    console.error('Token refresh response was not JSON:', error)
    return { kind: 'transient', httpStatus: 502, retryAfter: null }
  }

  const accessToken = data.user?.accessToken
  if (!accessToken) {
    return { kind: 'transient', httpStatus: 502, retryAfter: null }
  }

  return {
    kind: 'ok',
    session: {
      accessToken,
      refreshToken: data.user?.refreshToken ?? null,
      userDefaultLibraryId: data.userDefaultLibraryId ?? null,
      userType: data.user?.type ?? 'user'
    }
  }
}

export async function getAccessToken() {
  return (await cookies()).get('access_token')?.value || null
}

export async function persistAccessTokenInCookies(accessToken: string) {
  const cookieStore = await cookies()
  const refreshToken = cookieStore.get('refresh_token')?.value ?? null
  writeSessionCookies(cookieStore, accessToken, refreshToken)
}

async function redirectToSessionRefreshRoute() {
  const currentPath = (await headers()).get('x-current-path') ?? ''
  redirect(`/internal-api/refresh?redirect=${encodeURIComponent(currentPath || '')}`)
}

/**
 * Refresh via ABS, write Next.js cookies for this request (so server actions return Set-Cookie).
 * If cookies cannot be mutated (e.g. Server Component render), redirect to `/internal-api/refresh` like {@link getData}.
 */
async function applyRefreshedSessionOrRedirect(cookieStore: Awaited<ReturnType<typeof cookies>>, refreshToken: string): Promise<SessionRefreshTokens> {
  const outcome = await refreshSessionWithToken(refreshToken)
  if (outcome.kind === 'unauthorized') {
    throw new UnauthorizedError('Unauthorized')
  }
  if (outcome.kind === 'transient') {
    throw new ApiError('Token refresh failed', outcome.httpStatus, 'Token refresh failed')
  }
  const session = outcome.session
  try {
    writeSessionCookies(cookieStore, session.accessToken, session.refreshToken)
  } catch {
    await redirectToSessionRefreshRoute()
  }
  return {
    accessToken: session.accessToken,
    refreshToken: session.refreshToken
  }
}

async function parseApiResponseBody<T>(response: Response): Promise<T> {
  const contentType = response.headers.get('content-type')
  const contentLength = response.headers.get('content-length')

  if (response.status === 204 || contentLength === '0') {
    return undefined as T
  }

  if (contentType?.includes('application/json')) {
    const data = await response.json()
    return data as T
  }

  const text = await response.text()
  if (!text || text.trim() === '') {
    return undefined as T
  }

  try {
    const data = JSON.parse(text)
    return data as T
  } catch {
    return undefined as T
  }
}

type ApiRequestInit = RequestInit & {
  /** Send the current refresh token as `x-refresh-token` so the server can identify this session. */
  forwardRefreshToken?: boolean
}

/**
 * Make an authenticated API request to the server
 * Throws UnauthorizedError, ApiError, or NetworkError on failure
 *
 * On 401 (or missing access token with a refresh cookie), exchanges the refresh token for new
 * session tokens, updates Next.js cookies when possible, and retries once. Server actions return updated cookies to the browser.
 */
export async function apiRequest<T = unknown>(endpoint: string, options: ApiRequestInit = {}): Promise<T> {
  const { forwardRefreshToken = false, ...requestInit } = options

  try {
    const isPublic = PUBLIC_ENDPOINTS.includes(endpoint)
    const cookieStore = await cookies()
    const baseUrl = getServerBaseUrl()
    const url = `${baseUrl}${endpoint}`

    const isFormData = requestInit.body instanceof FormData

    const fetchHeaders = new Headers(requestInit.headers as Record<string, string>)

    if (!isFormData && !fetchHeaders.has('Content-Type')) {
      fetchHeaders.set('Content-Type', 'application/json')
    }

    let accessToken: string | null = null
    let refreshToken: string | null = null
    let didProactiveRefresh = false

    if (!isPublic) {
      accessToken = cookieStore.get('access_token')?.value ?? null
      refreshToken = cookieStore.get('refresh_token')?.value ?? null

      if (!accessToken && refreshToken) {
        const session = await applyRefreshedSessionOrRedirect(cookieStore, refreshToken)
        accessToken = session.accessToken
        refreshToken = session.refreshToken ?? cookieStore.get('refresh_token')?.value ?? null
        didProactiveRefresh = true
      }

      if (!accessToken) {
        throw new UnauthorizedError('No authentication token found')
      }

      if (forwardRefreshToken && refreshToken) {
        fetchHeaders.set('x-refresh-token', refreshToken)
      }

      fetchHeaders.set('Authorization', `Bearer ${accessToken}`)
    }

    let response = await serverFetch(url, {
      ...requestInit,
      headers: fetchHeaders
    })

    if (!isPublic && response.status === 401 && refreshToken && !didProactiveRefresh) {
      const session = await applyRefreshedSessionOrRedirect(cookieStore, refreshToken)
      fetchHeaders.set('Authorization', `Bearer ${session.accessToken}`)
      if (forwardRefreshToken && session.refreshToken) {
        fetchHeaders.set('x-refresh-token', session.refreshToken)
      }
      response = await serverFetch(url, {
        ...requestInit,
        headers: fetchHeaders
      })
    }

    if (!response.ok) {
      if (response.status === 401) {
        throw new UnauthorizedError('Unauthorized')
      }

      const errorMessage = await response.text()
      throw new ApiError(errorMessage || `HTTP ${response.status}: ${response.statusText}`, response.status, response.statusText)
    }

    return parseApiResponseBody<T>(response)
  } catch (error) {
    if (isNextRedirectError(error)) {
      throw error
    }
    if (error instanceof UnauthorizedError || error instanceof ApiError) {
      throw error
    }
    console.error('API request failed:', error)
    throw new NetworkError('Network error', error)
  }
}

/**
 * Batch multiple API requests and handle token refresh if needed.
 * If any request throws UnauthorizedError, redirects to the refresh endpoint.
 *
 * The function preserves the type of each promise, so:
 * const [user, libraries] = await getData(getCurrentUser(), getLibraries())
 * will correctly infer the type of 'user' and 'libraries'.
 */
export const getData = cache(async <T extends Promise<unknown>[]>(...promises: T): Promise<{ [K in keyof T]: Awaited<T[K]> }> => {
  try {
    const responses = await Promise.all(promises)
    return responses as { [K in keyof T]: Awaited<T[K]> }
  } catch (error) {
    // If any request is unauthorized, redirect to refresh token endpoint
    if (error instanceof UnauthorizedError) {
      const currentPath = (await headers()).get('x-current-path')
      return redirect(`/internal-api/refresh?redirect=${encodeURIComponent(currentPath || '')}`)
    }
    // Let other errors propagate (Next.js error boundaries will handle them)
    throw error
  }
})

/**
 * Current user response data
 *
 * call updateTag('current-user') when server settings change or user is updated
 */
export const getCurrentUser = cache(async (): Promise<UserLoginResponse> => {
  return apiRequest<UserLoginResponse>('/api/authorize', {
    method: 'POST',
    next: { tags: ['current-user'] }
  })
})

/**
 * Exchange an OIDC access token (from the Express post-login redirect) into Next.js session cookies.
 * Returns the in-app path to redirect to, or null if authorization failed.
 */
export async function completeOidcLogin(accessToken: string, redirectParam?: string | null): Promise<string | null> {
  try {
    await persistAccessTokenInCookies(accessToken)
    const data = await getCurrentUser()
    setLanguageCookie(await cookies(), data.serverSettings?.language)

    const safeRedirect = getSafeRedirectPath(redirectParam)
    return safeRedirect || getUserDefaultUrlPath(data.userDefaultLibraryId ?? null)
  } catch (error) {
    console.error('[completeOidcLogin] Error:', error)
    return null
  }
}

export const getListeningStats = cache(async (): Promise<ListeningStats> => {
  return apiRequest<ListeningStats>('/api/me/listening-stats')
})

/** Active auth sessions for the current user. The refresh token marks which row is this browser. */
export async function getAuthSessions(page = 0, itemsPerPage = 10): Promise<GetAuthSessionsResponse> {
  const params = new URLSearchParams({
    page: String(page),
    itemsPerPage: String(itemsPerPage)
  })
  return apiRequest<GetAuthSessionsResponse>(`/api/me/sessions?${params.toString()}`, {
    forwardRefreshToken: true
  })
}

export async function deleteAuthSession(sessionId: string): Promise<void> {
  return apiRequest<void>(apiPath`/api/me/sessions/${sessionId}`, {
    method: 'DELETE'
  })
}

export async function getUserYearStats(year: number): Promise<UserYearStats> {
  return apiRequest<UserYearStats>(apiPath`/api/me/stats/year/${year}`)
}

export async function getServerYearStats(year: number): Promise<ServerYearStats> {
  return apiRequest<ServerYearStats>(apiPath`/api/stats/year/${year}`)
}

export const getServerStatus = cache(async (): Promise<ServerStatus> => {
  return apiRequest<ServerStatus>('/status')
})

export const getLibraries = cache(async (): Promise<GetLibrariesResponse> => {
  return apiRequest<GetLibrariesResponse>('/api/libraries')
})

export const getLibrary = cache(async (libraryId: string): Promise<Library> => {
  return apiRequest<Library>(apiPath`/api/libraries/${libraryId}`)
})

export const getLibraryPersonalized = cache(async (libraryId: string): Promise<PersonalizedShelf[]> => {
  return apiRequest<PersonalizedShelf[]>(`${apiPath`/api/libraries/${libraryId}/personalized`}?include=rssfeed,share`)
})

export const getLibraryItems = cache(async (libraryId: string, queryParams?: string): Promise<GetLibraryItemsResponse> => {
  return apiRequest<GetLibraryItemsResponse>(`${apiPath`/api/libraries/${libraryId}/items`}${queryParams ? `?${queryParams}` : ''}`)
})

/**
 * Get filter data for a library (genres, tags, authors, series, etc.)
 * Used for populating filter dropdown menus
 */
export async function getLibraryFilterData(libraryId: string): Promise<LibraryFilterData> {
  return apiRequest<LibraryFilterData>(apiPath`/api/libraries/${libraryId}/filterdata`)
}

/**
 * Get a single library item by ID.
 * @param itemId - Library item ID
 * @param expanded - If true, returns expanded item with full media/chapters etc.
 * @param include - Optional comma-separated includes: rssfeed, share, downloads
 */
export const getLibraryItem = cache(async (itemId: string, expanded?: boolean, include?: string): Promise<LibraryItem> => {
  const params = new URLSearchParams()
  params.set('expanded', expanded ? '1' : '0')
  if (include) params.set('include', include)
  return apiRequest<LibraryItem>(`${apiPath`/api/items/${itemId}`}?${params.toString()}`)
})

/**
 * Update chapters for a library item
 */
export async function updateChapters(libraryItemId: string, chapters: Chapter[]): Promise<UpdateChaptersResponse> {
  return apiRequest<UpdateChaptersResponse>(apiPath`/api/items/${libraryItemId}/chapters`, {
    method: 'POST',
    body: JSON.stringify({ chapters })
  })
}

/**
 * Update track order and exclude flags for a library item
 */
export async function updateTracks(libraryItemId: string, orderedFileData: OrderedTrackFileData[]): Promise<void> {
  await apiRequest(apiPath`/api/items/${libraryItemId}/tracks`, {
    method: 'PATCH',
    body: JSON.stringify({ orderedFileData })
  })
}

/**
 * Search Audible chapters by ASIN and region
 */
export async function searchChapters(asin: string, region: string): Promise<AudibleChapterSearchResult> {
  const params = new URLSearchParams({ asin, region })
  return apiRequest<AudibleChapterSearchResult>(`/api/search/chapters?${params.toString()}`)
}

/**
 * Get FFProbe data for an audio file
 * Admin-only endpoint that returns raw ffprobe output
 * @param itemId - Library item ID
 * @param fileIno - Audio file inode
 * Returns: FFProbe data object
 */
export async function getAudioFileFFProbeData(itemId: string, fileIno: string): Promise<FFProbeData> {
  return apiRequest<FFProbeData>(apiPath`/api/items/${itemId}/ffprobe/${fileIno}`)
}

export const getUsers = cache(async (queryParams?: string): Promise<GetUsersResponse> => {
  return apiRequest<GetUsersResponse>(`/api/users${queryParams ? `?${queryParams}` : ''}`)
})

export const getUser = cache(async (userId: string): Promise<User> => {
  return apiRequest<User>(apiPath`/api/users/${userId}`)
})

export const deleteUser = cache(async (userId: string): Promise<void> => {
  return apiRequest<void>(apiPath`/api/users/${userId}`, {
    method: 'DELETE'
  })
})

export async function createUser(payload: UserAccountPayload): Promise<CreateUserResponse> {
  return apiRequest<CreateUserResponse>('/api/users', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function updateUser(userId: string, payload: UserAccountPayload): Promise<UpdateUserResponse> {
  return apiRequest<UpdateUserResponse>(apiPath`/api/users/${userId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload)
  })
}

export async function unlinkUserOpenId(userId: string): Promise<void> {
  return apiRequest<void>(apiPath`/api/users/${userId}/openid-unlink`, {
    method: 'PATCH'
  })
}

export async function getUserListeningStats(userId: string): Promise<ListeningStats> {
  return apiRequest<ListeningStats>(apiPath`/api/users/${userId}/listening-stats`)
}

export async function getUserListeningSessions(userId: string, queryParams?: string): Promise<GetListeningSessionsResponse> {
  return apiRequest<GetListeningSessionsResponse>(`${apiPath`/api/users/${userId}/listening-sessions`}${queryParams ? `?${queryParams}` : ''}`)
}

/**
 * Upload a cover image file for a library item
 * Returns: { success: true, cover: coverPath }
 */
export async function uploadCover(libraryItemId: string, file: File): Promise<UploadCoverResponse> {
  const formData = new FormData()
  formData.append('cover', file, file.name)

  return apiRequest<UploadCoverResponse>(apiPath`/api/items/${libraryItemId}/cover`, {
    method: 'POST',
    body: formData
  })
}

/**
 * Remove the current cover from a library item
 * Returns: 200 status with no body
 */
export async function removeCover(libraryItemId: string): Promise<void> {
  return apiRequest<void>(apiPath`/api/items/${libraryItemId}/cover`, {
    method: 'DELETE'
  })
}

/**
 * Delete a library file from a library item
 * Returns: 200 status with no body
 */
export async function deleteLibraryFile(libraryItemId: string, fileIno: string): Promise<void> {
  return apiRequest<void>(apiPath`/api/items/${libraryItemId}/file/${fileIno}`, {
    method: 'DELETE'
  })
}

/**
 * Update cover from a URL
 * Returns: { success: true, cover: coverPath }
 */
export async function updateCoverFromUrl(libraryItemId: string, coverUrl: string): Promise<UploadCoverResponse> {
  if (!coverUrl.startsWith('http:') && !coverUrl.startsWith('https:')) {
    throw new ApiError('Invalid URL', 400, 'Bad Request')
  }

  return apiRequest<UploadCoverResponse>(apiPath`/api/items/${libraryItemId}/cover`, {
    method: 'POST',
    body: JSON.stringify({ url: coverUrl })
  })
}

/**
 * Set cover from a local file in the library
 * Returns: { success: true, cover: coverPath }
 */
export async function setCoverFromLocalFile(libraryItemId: string, filePath: string): Promise<UploadCoverResponse> {
  return apiRequest<UploadCoverResponse>(apiPath`/api/items/${libraryItemId}/cover`, {
    method: 'PATCH',
    body: JSON.stringify({ cover: filePath })
  })
}

/**
 * Search library for books, authors, series, etc.
 * @param libraryId - The library to search
 * @param query - Search query string
 * @param limit - Maximum number of results per category (default 12)
 * Returns: Search results grouped by category (books, authors, series, etc.)
 */
export async function searchLibrary(libraryId: string, query: string, limit?: number): Promise<SearchLibraryResponse> {
  if (!query || !query.trim()) {
    throw new ApiError('Search query is required', 400, 'Bad Request')
  }

  const params = new URLSearchParams({ q: query.trim() })
  if (limit) {
    params.set('limit', limit.toString())
  }

  return apiRequest<SearchLibraryResponse>(`${apiPath`/api/libraries/${libraryId}/search`}?${params.toString()}`)
}

//
// Search Provider endpoints
//

/**
 * Get all available metadata search providers
 * Returns: Object with providers for books, book covers, and podcasts
 */
export const getMetadataProviders = cache(async (): Promise<MetadataProvidersResponse> => {
  return apiRequest<MetadataProvidersResponse>('/api/search/providers')
})

export const getTags = cache(async () => {
  return apiRequest<{ tags: string[] }>('/api/tags')
})

export const getGenres = cache(async () => {
  return apiRequest<{ genres: string[] }>('/api/genres')
})

export const getNarrators = cache(async (libraryId: string) => {
  return apiRequest<GetNarratorsResponse>(apiPath`/api/libraries/${libraryId}/narrators`)
})

export const getAuthor = cache(async (authorId: string, queryParams?: string): Promise<Author> => {
  return apiRequest<Author>(`${apiPath`/api/authors/${authorId}`}${queryParams ? `?${queryParams}` : ''}`)
})

export const getPlaylist = cache(async (playlistId: string): Promise<Playlist> => {
  return apiRequest<Playlist>(apiPath`/api/playlists/${playlistId}`)
})

export const getCollection = cache(async (collectionId: string): Promise<Collection> => {
  return apiRequest<Collection>(`${apiPath`/api/collections/${collectionId}`}?include=rssfeed`)
})

export const getSeries = cache(async (libraryId: string, seriesId: string): Promise<Series> => {
  return apiRequest<Series>(`${apiPath`/api/libraries/${libraryId}/series/${seriesId}`}?include=progress,rssfeed`)
})

// Paginated entity list functions for bookshelf views
export const getLibrarySeries = cache(async (libraryId: string, queryParams?: string): Promise<GetSeriesResponse> => {
  return apiRequest<GetSeriesResponse>(`${apiPath`/api/libraries/${libraryId}/series`}${queryParams ? `?${queryParams}` : ''}`)
})

export const getLibraryAuthors = cache(async (libraryId: string, queryParams?: string): Promise<GetAuthorsResponse> => {
  return apiRequest<GetAuthorsResponse>(`${apiPath`/api/libraries/${libraryId}/authors`}${queryParams ? `?${queryParams}` : ''}`)
})

export const getLibraryCollections = cache(async (libraryId: string, queryParams?: string): Promise<GetCollectionsResponse> => {
  return apiRequest<GetCollectionsResponse>(`${apiPath`/api/libraries/${libraryId}/collections`}${queryParams ? `?${queryParams}` : ''}`)
})

export const getLibraryPlaylists = cache(async (libraryId: string, queryParams?: string): Promise<GetPlaylistsResponse> => {
  return apiRequest<GetPlaylistsResponse>(`${apiPath`/api/libraries/${libraryId}/playlists`}${queryParams ? `?${queryParams}` : ''}`)
})

export const getRecentEpisodes = cache(async (libraryId: string, limit = 50, page = 0): Promise<GetRecentEpisodesResponse> => {
  return apiRequest<GetRecentEpisodesResponse>(`${apiPath`/api/libraries/${libraryId}/recent-episodes`}?limit=${limit}&page=${page}`)
})

export const getEpisodeDownloadQueue = cache(async (libraryId: string): Promise<GetEpisodeDownloadQueueResponse> => {
  return apiRequest<GetEpisodeDownloadQueueResponse>(apiPath`/api/libraries/${libraryId}/episode-downloads`)
})

export const getApiKeys = cache(async (): Promise<GetApiKeysResponse> => {
  return apiRequest<GetApiKeysResponse>('/api/api-keys')
})

export const deleteApiKey = cache(async (apiKeyId: string): Promise<void> => {
  return apiRequest<void>(apiPath`/api/api-keys/${apiKeyId}`, {
    method: 'DELETE'
  })
})

export async function createApiKey(payload: CreateApiKeyPayload): Promise<CreateUpdateApiKeyResponse> {
  return apiRequest<CreateUpdateApiKeyResponse>('/api/api-keys', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function updateApiKey(apiKeyId: string, payload: CreateApiKeyPayload): Promise<CreateUpdateApiKeyResponse> {
  return apiRequest<CreateUpdateApiKeyResponse>(apiPath`/api/api-keys/${apiKeyId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload)
  })
}

export const getRssFeeds = cache(async (): Promise<GetRssFeedsResponse> => {
  return apiRequest<GetRssFeedsResponse>('/api/feeds')
})

export const getCustomMetadataProviders = cache(async (): Promise<GetCustomMetadataProvidersResponse> => {
  return apiRequest<GetCustomMetadataProvidersResponse>('/api/custom-metadata-providers')
})

export const deleteCustomMetadataProvider = cache(async (providerId: string): Promise<void> => {
  return apiRequest<void>(apiPath`/api/custom-metadata-providers/${providerId}`, {
    method: 'DELETE'
  })
})

export async function createCustomMetadataProvider(payload: CreateCustomMetadataProviderPayload): Promise<CreateCustomMetadataProviderResponse> {
  return apiRequest<CreateCustomMetadataProviderResponse>('/api/custom-metadata-providers', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export const closeRssFeed = cache(async (feedId: string): Promise<void> => {
  return apiRequest<void>(apiPath`/api/feeds/${feedId}/close`, {
    method: 'POST'
  })
})

/** open an rss feed for library item, series or collection */
export async function openEntityRssFeed(
  entityType: 'item' | 'collection' | 'series',
  entityId: string,
  payload: OpenRssFeedPayload
): Promise<OpenRssFeedResponse> {
  return apiRequest<OpenRssFeedResponse>(apiPath`/api/feeds/${entityType}/${entityId}/open`, {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function openMediaItemShare(payload: OpenMediaItemSharePayload): Promise<MediaItemShare> {
  return apiRequest<MediaItemShare>('/api/share/mediaitem', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function closeMediaItemShare(shareId: string): Promise<void> {
  return apiRequest<void>(apiPath`/api/share/mediaitem/${shareId}`, {
    method: 'DELETE'
  })
}

export const getBackups = cache(async (): Promise<GetBackupsResponse> => {
  return apiRequest<GetBackupsResponse>('/api/backups')
})

export async function createBackup(): Promise<MutateBackupsResponse> {
  return apiRequest<MutateBackupsResponse>('/api/backups', {
    method: 'POST'
  })
}

export async function deleteBackup(backupId: string): Promise<MutateBackupsResponse> {
  return apiRequest<MutateBackupsResponse>(apiPath`/api/backups/${backupId}`, {
    method: 'DELETE'
  })
}

export async function applyBackup(backupId: string): Promise<void> {
  await apiRequest<void>(apiPath`/api/backups/${backupId}/apply`, {
    method: 'GET'
  })
}

export const getListeningSessions = cache(async (queryParams?: string): Promise<GetListeningSessionsResponse> => {
  return apiRequest<GetListeningSessionsResponse>(`/api/sessions${queryParams ? `?${queryParams}` : ''}`)
})

export const getOpenListeningSessions = cache(async (): Promise<GetOpenListeningSessionsResponse> => {
  return apiRequest<GetOpenListeningSessionsResponse>('/api/sessions/open')
})

export async function deleteListeningSession(sessionId: string): Promise<void> {
  return apiRequest<void>(apiPath`/api/sessions/${sessionId}`, {
    method: 'DELETE'
  })
}

export async function closeListeningSession(sessionId: string): Promise<void> {
  return apiRequest<void>(apiPath`/api/session/${sessionId}/close`, {
    method: 'POST'
  })
}

export async function batchDeleteListeningSessions(sessionIds: string[]): Promise<void> {
  return apiRequest<void>('/api/sessions/batch/delete', {
    method: 'POST',
    body: JSON.stringify({ sessions: sessionIds })
  })
}

export const getLoggerData = cache(async (): Promise<GetLoggerDataResponse> => {
  return apiRequest<GetLoggerDataResponse>('/api/logger-data')
})

/**
 * Search for books using a metadata provider
 * @param provider - The metadata provider to use (e.g., 'google', 'audible', etc.)
 * @param title - Book title to search for
 * @param author - Optional author name
 * @param libraryItemId - Optional library item ID for context
 * Returns: Array of book match results
 */
export async function searchBooks(provider: string, title: string, author?: string, libraryItemId?: string): Promise<BookSearchResult[]> {
  const params = new URLSearchParams({
    provider,
    fallbackTitleOnly: '1',
    title: title.trim()
  })

  if (author) {
    params.set('author', author.trim())
  }

  if (libraryItemId) {
    params.set('id', libraryItemId)
  }

  return apiRequest<BookSearchResult[]>(`/api/search/books?${params.toString()}`)
}

/**
 * Search for podcasts
 * @param term - Search term or RSS feed URL
 * Returns: Array of podcast match results
 */
export async function searchPodcasts(term: string, country = 'us'): Promise<PodcastSearchResult[]> {
  const params = new URLSearchParams({
    term: term.trim(),
    country
  })

  return apiRequest<PodcastSearchResult[]>(`/api/search/podcast?${params.toString()}`)
}

/**
 * Get podcast titles in a library (for add-podcast duplicate detection)
 */
export async function getPodcastTitles(libraryId: string): Promise<GetPodcastTitlesResponse> {
  return apiRequest<GetPodcastTitlesResponse>(apiPath`/api/libraries/${libraryId}/podcast-titles`)
}

/**
 * Parse OPML text into RSS feed entries
 */
export async function parseOpmlFeeds(opmlText: string): Promise<ParseOpmlFeedsResponse> {
  return apiRequest<ParseOpmlFeedsResponse>(`/api/podcasts/opml/parse`, {
    method: 'POST',
    body: JSON.stringify({ opmlText })
  })
}

/**
 * Bulk create podcasts from OPML feed URLs (runs as a background task on the server)
 */
export async function createPodcastsFromOpml(payload: CreatePodcastsFromOpmlPayload): Promise<void> {
  return apiRequest<void>(`/api/podcasts/opml/create`, {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

/**
 * Update library item media (metadata, tags, cover)
 * @param libraryItemId - Library item ID
 * @param updatePayload - Update payload with metadata, tags, and optionally url for cover
 * Returns: { updated: boolean, libraryItem?: LibraryItem }
 */
export async function updateLibraryItemMedia(libraryItemId: string, updatePayload: UpdateLibraryItemMediaPayload): Promise<UpdateLibraryItemMediaResponse> {
  return apiRequest<UpdateLibraryItemMediaResponse>(apiPath`/api/items/${libraryItemId}/media`, {
    method: 'PATCH',
    body: JSON.stringify(updatePayload)
  })
}

export async function batchGetLibraryItems(libraryItemIds: string[]): Promise<BatchGetLibraryItemsResponse> {
  return apiRequest<BatchGetLibraryItemsResponse>('/api/items/batch/get', {
    method: 'POST',
    body: JSON.stringify({ libraryItemIds })
  })
}

export async function batchUpdateLibraryItems(payload: BatchUpdateLibraryItemPayload[]): Promise<BatchUpdateLibraryItemsResponse> {
  return apiRequest<BatchUpdateLibraryItemsResponse>('/api/items/batch/update', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

/**
 * Update media finished state for a library item (and optional episode)
 */
export async function updateMediaFinished(libraryItemId: string, payload: { isFinished: boolean; episodeId?: string }): Promise<void> {
  const endpoint = payload.episodeId ? apiPath`/api/me/progress/${libraryItemId}/${payload.episodeId}` : apiPath`/api/me/progress/${libraryItemId}`

  return apiRequest<void>(endpoint, {
    method: 'PATCH',
    body: JSON.stringify({ isFinished: payload.isFinished })
  })
}

/**
 * Toggle primary/supplementary status for an ebook file
 */
export async function updateEbookFileStatus(libraryItemId: string, fileIno: string): Promise<void> {
  return apiRequest<void>(apiPath`/api/items/${libraryItemId}/ebook/${fileIno}/status`, {
    method: 'PATCH'
  })
}

/**
 * Update ebook reading progress for a library item
 */
export async function updateEbookProgress(libraryItemId: string, payload: { ebookLocation?: string | number; ebookProgress?: number }): Promise<void> {
  return apiRequest<void>(apiPath`/api/me/progress/${libraryItemId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload)
  })
}

/**
 * Remove media progress for the current user (reset progress)
 */
export async function deleteMediaProgress(progressId: string): Promise<void> {
  return apiRequest<void>(apiPath`/api/me/progress/${progressId}`, {
    method: 'DELETE'
  })
}

/**
 * Batch update media finished state for multiple items or episodes
 */
export async function batchUpdateMediaFinished(payload: { libraryItemId: string; episodeId?: string; isFinished: boolean }[]): Promise<void> {
  return apiRequest<void>('/api/me/progress/batch/update', {
    method: 'PATCH',
    body: JSON.stringify(payload)
  })
}

export interface BatchQuickMatchOptions {
  provider?: string
  overrideCover?: boolean
  overrideDetails?: boolean
}

export async function batchDeleteLibraryItems(libraryItemIds: string[], hardDelete: boolean): Promise<void> {
  return apiRequest<void>(`/api/items/batch/delete?hard=${hardDelete ? 1 : 0}`, {
    method: 'POST',
    body: JSON.stringify({ libraryItemIds })
  })
}

export async function batchScanLibraryItems(libraryItemIds: string[]): Promise<void> {
  return apiRequest<void>('/api/items/batch/scan', {
    method: 'POST',
    body: JSON.stringify({ libraryItemIds })
  })
}

export async function batchQuickMatchLibraryItems(libraryItemIds: string[], options: BatchQuickMatchOptions): Promise<void> {
  return apiRequest<void>('/api/items/batch/quickmatch', {
    method: 'POST',
    body: JSON.stringify({ libraryItemIds, options })
  })
}

export async function batchEmbedMetadata(libraryItemIds: string[]): Promise<void> {
  return apiRequest<void>('/api/tools/batch/embed-metadata', {
    method: 'POST',
    body: JSON.stringify({ libraryItemIds })
  })
}

/**
 * Create a bookmark at a specific time for a library item
 */
export async function createBookmark(libraryItemId: string, payload: { time: number; title: string }): Promise<AudioBookmark> {
  return apiRequest<AudioBookmark>(apiPath`/api/me/item/${libraryItemId}/bookmark`, {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

/**
 * Update a bookmark title for a library item
 */
export async function updateBookmark(libraryItemId: string, payload: { time: number; title: string }): Promise<AudioBookmark> {
  return apiRequest<AudioBookmark>(apiPath`/api/me/item/${libraryItemId}/bookmark`, {
    method: 'PATCH',
    body: JSON.stringify(payload)
  })
}

/**
 * Remove a bookmark at a specific time for a library item
 */
export async function removeBookmark(libraryItemId: string, time: number): Promise<void> {
  return apiRequest<void>(apiPath`/api/me/item/${libraryItemId}/bookmark/${time}`, {
    method: 'DELETE'
  })
}

/**
 * Trigger a rescan for a library item
 */
export async function rescanLibraryItem(libraryItemId: string): Promise<{ result: 'UPDATED' | 'UPTODATE' | 'REMOVED' | null }> {
  return apiRequest<{ result: 'UPDATED' | 'UPTODATE' | 'REMOVED' | null }>(apiPath`/api/items/${libraryItemId}/scan`, {
    method: 'POST'
  })
}

/**
 * Send an ebook to a configured e-reader device
 */
export async function sendEbookToDevice(payload: { libraryItemId: string; deviceName: string }): Promise<void> {
  return apiRequest<void>('/api/emails/send-ebook-to-device', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export const getEmailSettings = cache(async (): Promise<GetEmailSettingsResponse> => {
  return apiRequest<GetEmailSettingsResponse>('/api/emails/settings')
})

export async function updateEmailSettings(payload: EmailSettingsFormFields): Promise<UpdateEmailSettingsResponse> {
  return apiRequest<UpdateEmailSettingsResponse>('/api/emails/settings', {
    method: 'PATCH',
    body: JSON.stringify(payload)
  })
}

export async function sendTestEmail(): Promise<void> {
  return apiRequest<void>('/api/emails/test', {
    method: 'POST'
  })
}

export async function updateEReaderDevices(ereaderDevices: EReaderDevice[]): Promise<UpdateEReaderDevicesResponse> {
  return apiRequest<UpdateEReaderDevicesResponse>('/api/emails/ereader-devices', {
    method: 'POST',
    body: JSON.stringify({ ereaderDevices })
  })
}

export async function updateMyEReaderDevices(ereaderDevices: EReaderDevice[]): Promise<UpdateEReaderDevicesResponse> {
  return apiRequest<UpdateEReaderDevicesResponse>('/api/me/ereader-devices', {
    method: 'POST',
    body: JSON.stringify({ ereaderDevices })
  })
}

export const getAuthSettings = cache(async (): Promise<AuthenticationSettings> => {
  return apiRequest<AuthenticationSettings>('/api/auth-settings')
})

export async function updateAuthSettings(payload: AuthenticationSettingsPatch): Promise<UpdateAuthSettingsResponse> {
  return apiRequest<UpdateAuthSettingsResponse>('/api/auth-settings', {
    method: 'PATCH',
    body: JSON.stringify(payload)
  })
}

export const getNotifications = cache(async (): Promise<GetNotificationsResponse> => {
  return apiRequest<GetNotificationsResponse>('/api/notifications')
})

export async function updateNotificationSettings(payload: NotificationSettingsPatch): Promise<void> {
  return apiRequest<void>('/api/notifications', {
    method: 'PATCH',
    body: JSON.stringify(payload)
  })
}

export async function createNotification(payload: NotificationFormPayload): Promise<NotificationSettings> {
  return apiRequest<NotificationSettings>('/api/notifications', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function updateNotification(id: string, payload: NotificationUpdatePayload): Promise<NotificationSettings> {
  return apiRequest<NotificationSettings>(apiPath`/api/notifications/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload)
  })
}

export async function deleteNotification(id: string): Promise<NotificationSettings> {
  return apiRequest<NotificationSettings>(apiPath`/api/notifications/${id}`, {
    method: 'DELETE'
  })
}

/** Send test data through a notification config */
export async function testNotification(id: string): Promise<void> {
  return apiRequest<void>(apiPath`/api/notifications/${id}/test`)
}

/** Trigger the onTest event (optional ?fail=1) */
export async function triggerOnTestEvent(fail = false): Promise<void> {
  return apiRequest<void>(`/api/notifications/test?fail=${fail ? 1 : 0}`)
}

/**
 * Remove a series from the "continue series" shelf
 */
export async function removeSeriesFromContinueListening(seriesId: string): Promise<void> {
  return apiRequest<void>(apiPath`/api/me/series/${seriesId}/remove-from-continue-listening`, {
    method: 'GET'
  })
}

/**
 * Re-add a series to the "continue series" shelf
 */
export async function readdSeriesToContinueListening(seriesId: string): Promise<void> {
  return apiRequest<void>(apiPath`/api/me/series/${seriesId}/readd-to-continue-listening`, {
    method: 'GET'
  })
}

/**
 * Remove a single progress entry from the continue listening/reading shelf
 */
export async function removeFromContinueListening(progressId: string): Promise<void> {
  return apiRequest<void>(apiPath`/api/me/progress/${progressId}/remove-from-continue-listening`, {
    method: 'GET'
  })
}

/**
 * Delete a library item, optionally deleting from the file system (hard delete)
 */
export async function deleteLibraryItem(libraryItemId: string, hardDelete: boolean): Promise<void> {
  const hard = hardDelete ? '1' : '0'
  return apiRequest<void>(`${apiPath`/api/items/${libraryItemId}`}?hard=${hard}`, {
    method: 'DELETE'
  })
}

/**
 * Delete an episode from a podcast library item.
 * @param hardDelete - If true, also deletes the audio file from the file system
 */
export async function deleteLibraryItemMediaEpisode(libraryItemId: string, episodeId: string, hardDelete = false): Promise<void> {
  const hard = hardDelete ? '?hard=1' : ''
  return apiRequest<void>(`${apiPath`/api/podcasts/${libraryItemId}/episode/${episodeId}`}${hard}`, {
    method: 'DELETE'
  })
}

/**
 * Fetch a single podcast episode with full details.
 */
export async function getPodcastEpisode(libraryItemId: string, episodeId: string): Promise<PodcastEpisode> {
  return apiRequest<PodcastEpisode>(apiPath`/api/podcasts/${libraryItemId}/episode/${episodeId}`)
}

/**
 * Update podcast episode metadata.
 */
export async function updatePodcastEpisode(libraryItemId: string, episodeId: string, payload: UpdatePodcastEpisodePayload): Promise<PodcastLibraryItem> {
  return apiRequest<PodcastLibraryItem>(apiPath`/api/podcasts/${libraryItemId}/episode/${episodeId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload)
  })
}

/**
 * Fetch specific podcast episodes in a single batch request.
 */
export async function batchGetPodcastEpisodes(episodes: BatchGetPodcastEpisodesItem[]): Promise<BatchGetPodcastEpisodesResponse> {
  return apiRequest<BatchGetPodcastEpisodesResponse>('/api/podcasts/episodes/batch/get', {
    method: 'POST',
    body: JSON.stringify({ episodes })
  })
}

/**
 * Batch update podcast episodes in a single request.
 */
export async function batchUpdatePodcastEpisodes(payload: BatchUpdatePodcastEpisodePayload[]): Promise<BatchUpdateLibraryItemsResponse> {
  return apiRequest<BatchUpdateLibraryItemsResponse>('/api/podcasts/episodes/batch/update', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

/**
 * Batch delete podcast episodes in a single request.
 */
export async function batchDeletePodcastEpisodes(episodes: BatchGetPodcastEpisodesItem[], hardDelete = false): Promise<BatchDeletePodcastEpisodesResponse> {
  return apiRequest<BatchDeletePodcastEpisodesResponse>(`/api/podcasts/episodes/batch/delete?hard=${hardDelete ? '1' : '0'}`, {
    method: 'POST',
    body: JSON.stringify({ episodes })
  })
}

/**
 * Search RSS feed for episodes matching a title.
 */
export async function searchPodcastEpisode(libraryItemId: string, title: string): Promise<{ episodes: SearchPodcastEpisodeResult[] }> {
  const params = new URLSearchParams({ title })
  const response = await apiRequest<SearchPodcastEpisodeResponse>(`${apiPath`/api/podcasts/${libraryItemId}/search-episode`}?${params.toString()}`)
  return {
    episodes: (response.episodes || []).map((item) => item.episode)
  }
}

/**
 * Fetch podcast feed using an RSS URL
 * @param rssFeed - RSS Feed URL
 */
export async function fetchPodcastFeed(rssFeed: string): Promise<FetchPodcastFeedResponse> {
  return apiRequest<FetchPodcastFeedResponse>(`/api/podcasts/feed`, {
    method: 'POST',
    body: JSON.stringify({ rssFeed })
  })
}

/**
 * Create a podcast library item
 */
export async function createPodcast(payload: CreatePodcastPayload): Promise<LibraryItem> {
  return apiRequest<LibraryItem>(`/api/podcasts`, {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

/**
 * Download selected podcast episodes
 * @param libraryItemId - Library item ID
 * @param episodes - Array of episodes to download
 */
export async function downloadPodcastEpisodes(libraryItemId: string, episodes: RssPodcastEpisode[]): Promise<void> {
  return apiRequest<void>(apiPath`/api/podcasts/${libraryItemId}/download-episodes`, {
    method: 'POST',
    body: JSON.stringify(episodes)
  })
}

/**
 * Clear queued podcast episode downloads for a library item.
 * @param libraryItemId - Library item ID
 */
export async function clearPodcastDownloadQueue(libraryItemId: string): Promise<void> {
  return apiRequest<void>(apiPath`/api/podcasts/${libraryItemId}/clear-queue`, {
    method: 'GET'
  })
}

/**
 * Check a podcast RSS feed for new episodes and queue downloads.
 * @param libraryItemId - Library item ID
 * @param limit - Max number of new episodes to download
 */
export async function checkPodcastNewEpisodes(libraryItemId: string, limit: number): Promise<{ episodes: RssPodcastEpisode[] }> {
  return apiRequest<{ episodes: RssPodcastEpisode[] }>(`${apiPath`/api/podcasts/${libraryItemId}/checknew`}?limit=${limit}`)
}

/**
 * Quick match all podcast episodes against the RSS feed.
 */
export async function quickMatchPodcastEpisodes(libraryItemId: string): Promise<{ numEpisodesUpdated: number }> {
  return apiRequest<{ numEpisodesUpdated: number }>(`${apiPath`/api/podcasts/${libraryItemId}/match-episodes`}?override=1`, {
    method: 'POST'
  })
}

/**
 * Quick embed metadata into audio files for a library item
 * @param libraryItemId - Library item ID
 * Returns: void (success) or throws error
 */
export async function embedMetadataQuick(libraryItemId: string): Promise<void> {
  return apiRequest<void>(apiPath`/api/tools/item/${libraryItemId}/embed-metadata`, {
    method: 'POST'
  })
}

/**
 * Get the metadata object that would be embedded into audio files
 * @param libraryItemId - Library item ID
 */
export async function getMetadataObject(libraryItemId: string): Promise<MetadataObject> {
  return apiRequest<MetadataObject>(apiPath`/api/items/${libraryItemId}/metadata-object`)
}

/**
 * Embed metadata into audio files with optional backup
 * @param libraryItemId - Library item ID
 * @param backup - Whether to backup audio files before embedding
 */
export async function embedMetadata(libraryItemId: string, backup: boolean): Promise<void> {
  return apiRequest<void>(`${apiPath`/api/tools/item/${libraryItemId}/embed-metadata`}?backup=${backup ? 1 : 0}`, {
    method: 'POST'
  })
}

/**
 * Start M4B encode for a library item
 * @param libraryItemId - Library item ID
 * @param options - Encoding options (bitrate, channels, codec)
 */
export async function encodeM4b(libraryItemId: string, options: M4bEncodeOptions): Promise<void> {
  const params = new URLSearchParams({
    bitrate: options.bitrate,
    channels: String(options.channels),
    codec: options.codec
  })
  return apiRequest<void>(`${apiPath`/api/tools/item/${libraryItemId}/encode-m4b`}?${params.toString()}`, {
    method: 'POST'
  })
}

/**
 * Cancel an in-progress M4B encode for a library item
 * @param libraryItemId - Library item ID
 */
export async function cancelM4bEncode(libraryItemId: string): Promise<void> {
  return apiRequest<void>(apiPath`/api/tools/item/${libraryItemId}/encode-m4b`, {
    method: 'DELETE'
  })
}

/**
 * Get all tasks with optional queue data
 * Returns: Tasks array and queued task data
 */
export async function getTasks(): Promise<TasksResponse> {
  return apiRequest<TasksResponse>('/api/tasks?include=queue')
}

//
// Library Action endpoints
//

/**
 * Create a library
 * @param newLibrary - New library object
 * Returns: Library object
 */
export async function createLibrary(newLibrary: Library): Promise<Library> {
  return apiRequest<Library>(`/api/libraries/`, {
    method: 'POST',
    body: JSON.stringify(newLibrary)
  })
}

/**
 * Update a library
 * @param libraryId - Library ID
 * @param newLibrary - New library object
 * Returns: Library object
 */
export async function updateLibrary(libraryId: string, updatedLibrary: Library): Promise<Library> {
  return apiRequest<Library>(apiPath`/api/libraries/${libraryId}`, {
    method: 'PATCH',
    body: JSON.stringify(updatedLibrary)
  })
}

/**
 * Delete a library
 * @param libraryId - Library ID
 * @param newLibrary - New library object
 * Returns: Library object
 */
export async function deleteLibrary(libraryId: string): Promise<Library> {
  return apiRequest<Library>(apiPath`/api/libraries/${libraryId}`, {
    method: 'DELETE'
  })
}

/**
 * Scan a library
 * @param libraryItemId - Library item ID
 * @param force - force a scan
 * Returns: void (success) or throws error
 */
export async function scanLibrary(libraryId: string, force: boolean = false): Promise<void> {
  return apiRequest<void>(`${apiPath`/api/libraries/${libraryId}/scan`}?force=${force ? 1 : 0}`, {
    method: 'POST'
  })
}

/**
 * Remove all library items that are missing or invalid
 */
export async function removeLibraryItemsWithIssues(libraryId: string): Promise<void> {
  return apiRequest<void>(apiPath`/api/libraries/${libraryId}/issues`, {
    method: 'DELETE'
  })
}

/**
 * Save the order of libraries
 * @param libraryItemId - Library item ID
 * Returns: void (success) or throws error TODO
 */
export async function saveLibraryOrder(reorderObjects: { id: string; newOrder: number }[]): Promise<SaveLibraryOrderApiResponse> {
  return apiRequest<SaveLibraryOrderApiResponse>('/api/libraries/order', {
    method: 'POST',
    body: JSON.stringify(reorderObjects)
  })
}

/**
 * Match all books in a library
 * @param libraryId - Library item ID
 * Returns: void (success) or throws error
 */
export async function matchAll(libraryId: string): Promise<void> {
  return apiRequest<void>(apiPath`/api/libraries/${libraryId}/matchall`, {
    method: 'GET'
  })
}

//
// Collection endpoints
//

/**
 * Create a collection w/ initial book library item IDs
 */
export async function createCollection(payload: { libraryId: string; name: string; description?: string | null; books?: string[] }): Promise<Collection> {
  return apiRequest<Collection>('/api/collections', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

/**
 * Add a book library item to a collection
 */
export async function addBookToCollection(collectionId: string, libraryItemId: string): Promise<Collection> {
  return apiRequest<Collection>(apiPath`/api/collections/${collectionId}/book`, {
    method: 'POST',
    body: JSON.stringify({ id: libraryItemId })
  })
}

/**
 * Remove a book library item from a collection
 */
export async function removeBookFromCollection(collectionId: string, libraryItemId: string): Promise<Collection> {
  return apiRequest<Collection>(apiPath`/api/collections/${collectionId}/book/${libraryItemId}`, {
    method: 'DELETE'
  })
}

export async function batchAddBooksToCollection(collectionId: string, books: string[]): Promise<Collection> {
  return apiRequest<Collection>(apiPath`/api/collections/${collectionId}/batch/add`, {
    method: 'POST',
    body: JSON.stringify({ books })
  })
}

export async function batchRemoveBooksFromCollection(collectionId: string, books: string[]): Promise<Collection> {
  return apiRequest<Collection>(apiPath`/api/collections/${collectionId}/batch/remove`, {
    method: 'POST',
    body: JSON.stringify({ books })
  })
}

/**
 * Update a collection
 * @param collectionId - Collection ID
 * @param payload - Update payload with name and/or description
 * Returns: Updated collection
 */
export async function updateCollection(collectionId: string, payload: { name?: string; description?: string | null; books?: string[] }): Promise<Collection> {
  return apiRequest<Collection>(apiPath`/api/collections/${collectionId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload)
  })
}

/**
 * Delete a collection
 * @param collectionId - Collection ID
 * Returns: void (success) or throws error
 */
export async function deleteCollection(collectionId: string): Promise<void> {
  return apiRequest<void>(apiPath`/api/collections/${collectionId}`, {
    method: 'DELETE'
  })
}

/**
 * Create a playlist from a collection
 * @param collectionId - Collection ID to create playlist from
 * Returns: The created playlist with id
 */
export async function createPlaylistFromCollection(collectionId: string): Promise<{ id: string }> {
  return apiRequest<{ id: string }>(apiPath`/api/playlists/collection/${collectionId}`, {
    method: 'POST'
  })
}

/**
 * Update a playlist (name, description, item order)
 */
export async function updatePlaylist(
  playlistId: string,
  payload: {
    name?: string
    description?: string | null
    items?: PlaylistItemPayload[]
  }
): Promise<Playlist> {
  return apiRequest<Playlist>(apiPath`/api/playlists/${playlistId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload)
  })
}

/**
 * Delete a playlist
 * @param playlistId - Playlist ID to delete
 * Returns: void (success) or throws error
 */
export async function deletePlaylist(playlistId: string): Promise<void> {
  return apiRequest<void>(apiPath`/api/playlists/${playlistId}`, {
    method: 'DELETE'
  })
}

/**
 * Create a playlist w/ initial items
 */
export async function createPlaylist(payload: {
  libraryId: string
  name: string
  description?: string | null
  items?: PlaylistItemPayload[]
}): Promise<Playlist> {
  return apiRequest<Playlist>('/api/playlists', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

/**
 * Batch add items to a playlist
 */
export async function batchAddToPlaylist(playlistId: string, items: PlaylistItemPayload[]): Promise<Playlist> {
  return apiRequest<Playlist>(apiPath`/api/playlists/${playlistId}/batch/add`, {
    method: 'POST',
    body: JSON.stringify({ items })
  })
}

/**
 * Batch remove items from a playlist
 */
export async function batchRemoveFromPlaylist(playlistId: string, items: PlaylistItemPayload[]): Promise<Playlist> {
  return apiRequest<Playlist>(apiPath`/api/playlists/${playlistId}/batch/remove`, {
    method: 'POST',
    body: JSON.stringify({ items })
  })
}

//
// Author endpoints
//

/**
 * Match an author by ID
 * @param authorId - Author ID to match
 * @param payload - Quick match payload with provider and optional search data
 * Returns: Updated author response
 */
export async function quickMatchAuthor(authorId: string, payload: AuthorQuickMatchPayload): Promise<AuthorUpdateResponse> {
  return apiRequest<AuthorUpdateResponse>(apiPath`/api/authors/${authorId}/match`, {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

/**
 * Update an author
 * @param authorId - Author ID
 * @param payload - Update payload with author data
 * Returns: Updated author response
 */
export async function updateAuthor(authorId: string, payload: UpdateAuthorPayload): Promise<AuthorUpdateResponse> {
  return apiRequest<AuthorUpdateResponse>(apiPath`/api/authors/${authorId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload)
  })
}

/**
 * Delete an author
 * @param authorId - Author ID to delete
 * Returns: void (success) or throws error
 */
export async function deleteAuthor(authorId: string): Promise<void> {
  return apiRequest<void>(apiPath`/api/authors/${authorId}`, {
    method: 'DELETE'
  })
}

/**
 * Get filesystem directories for folder browsing
 * Used by the folder chooser when creating/editing libraries
 * @param path - Directory path to list (empty string for root)
 * @param level - Depth level for the listing
 * Returns: { directories: Array<{ path, dirname, level }>, posix: boolean }
 */
export async function getFilesystemPaths(path: string, level: number): Promise<GetFilesystemPathsResponse> {
  return apiRequest(`/api/filesystem?path=${encodeURIComponent(path)}&level=${level}`)
}

export async function checkFilesystemPathExists(directory: string, folderPath: string): Promise<{ exists: boolean; libraryItemTitle?: string }> {
  return apiRequest(`/api/filesystem/pathexists`, {
    method: 'POST',
    body: JSON.stringify({ directory, folderPath })
  })
}

/**
 * Upload a cover image file for an author
 * Returns: @AuthorResponse
 */
export async function submitAuthorImage(authorId: string, payload: AuthorImagePayload): Promise<AuthorResponse> {
  return apiRequest<AuthorResponse>(apiPath`/api/authors/${authorId}/image`, {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

/**
 * Remove the current cover image from an author
 * Returns: @AuthorResponse
 */
export async function removeAuthorImage(authorId: string): Promise<AuthorResponse> {
  return apiRequest<AuthorResponse>(apiPath`/api/authors/${authorId}/image`, {
    method: 'DELETE'
  })
}

/**
 * Get library statistics for a given library ID
 * Returns: @LibraryStatsResponse with counts of items, authors, genres, etc.
 */
export async function getLibraryStats(libraryId: string): Promise<LibraryStatsResponse> {
  return apiRequest<LibraryStatsResponse>(apiPath`/api/libraries/${libraryId}/stats`)
}
