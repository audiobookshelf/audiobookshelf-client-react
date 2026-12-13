import { NextResponse } from 'next/server'
import { getServerBaseUrl, serverFetch, setLanguageCookie, setTokenCookies } from '../../../lib/api'
import { getTypeSafeTranslations } from '../../../lib/getTypeSafeTranslations'
import { isSupportedLanguageCode } from '../../../lib/languages'
import { isUserAdminOrUp } from '../../../lib/userPermissions'
import { rejectCrossOriginRequest } from '@/lib/sameOriginRequest'
import { UpdateServerSettingsResponse, UserLoginWithTokensResponse } from '../../../types/api'

/**
 * The language picked on the init form, persisted with PATCH /api/settings on the first login
 * after init (POST /init takes no language). It comes only from the login request body, which the
 * init form fills in. Never from the language cookie: another site can set that cookie.
 */
async function applyInitServerLanguage(
  audiobookshelfServerUrl: string,
  accessToken: string,
  data: UserLoginWithTokensResponse,
  initServerLanguage: unknown
): Promise<string | undefined> {
  const serverLanguage = data.serverSettings?.language

  if (
    typeof initServerLanguage !== 'string' ||
    !isSupportedLanguageCode(initServerLanguage) ||
    initServerLanguage === serverLanguage ||
    !isUserAdminOrUp(data.user?.type ?? 'user')
  ) {
    return serverLanguage
  }

  const patchResponse = await serverFetch(`${audiobookshelfServerUrl}/api/settings`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`
    },
    body: JSON.stringify({ language: initServerLanguage })
  })

  if (!patchResponse.ok) {
    console.error('Failed to set server language from init:', patchResponse.status, patchResponse.statusText)
    return initServerLanguage
  }

  const patchData: UpdateServerSettingsResponse = await patchResponse.json()
  if (patchData.serverSettings) {
    data.serverSettings = patchData.serverSettings
  }

  return patchData.serverSettings?.language ?? initServerLanguage
}

export async function POST(request: Request) {
  const rejected = rejectCrossOriginRequest(request, { requireJson: true })
  if (rejected) return rejected

  const t = await getTypeSafeTranslations()

  try {
    const { username, password, initServerLanguage } = await request.json()

    const audiobookshelfServerUrl = getServerBaseUrl()
    // Pass through the browser's user agent so the Abs server can store it on the auth session at login.
    const userAgent = request.headers.get('user-agent')

    // Make login request to the Audiobookshelf server
    const loginResponse = await serverFetch(`${audiobookshelfServerUrl}/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        // Tells the Abs server to return the refresh token
        'x-return-tokens': 'true',
        ...(userAgent ? { 'User-Agent': userAgent } : {})
      },
      body: JSON.stringify({ username, password })
    })

    if (!loginResponse.ok) {
      if (loginResponse.status === 429) {
        const retryAfter = loginResponse.headers.get('retry-after')
        const response = NextResponse.json({ error: t('ErrorTooManyLoginAttempts') }, { status: 429 })
        if (retryAfter) {
          response.headers.set('Retry-After', retryAfter)
        }
        return response
      }
      return NextResponse.json({ error: t('ErrorLoginFailed') }, { status: 401 })
    }

    const data: UserLoginWithTokensResponse = await loginResponse.json()
    const newAccessToken = data.user.accessToken
    const newRefreshToken = data.user.refreshToken

    if (!newAccessToken) {
      return NextResponse.json({ error: t('ErrorNoAccessTokenFound') }, { status: 401 })
    }

    const effectiveLanguage = await applyInitServerLanguage(audiobookshelfServerUrl, newAccessToken, data, initServerLanguage)

    // Cookies are the only copy the browser should have
    delete data.user.accessToken
    delete data.user.refreshToken

    const response = NextResponse.json(data)
    setTokenCookies(response, newAccessToken, newRefreshToken ?? null)
    setLanguageCookie(response.cookies, effectiveLanguage)
    // Local login must overwrite a stale auth_method=openid from another DB / prior OIDC session
    response.cookies.set('auth_method', 'local', {
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/',
      maxAge: 365 * 24 * 60 * 60 * 10
    })
    response.cookies.delete('openid_id_token')

    return response
  } catch (error) {
    console.error('Login error:', error)
    return NextResponse.json({ error: t('ErrorInternalServerError') }, { status: 500 })
  }
}
