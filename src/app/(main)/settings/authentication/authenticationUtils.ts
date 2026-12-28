import type { TranslationKey } from '@/types/translations'
import { AuthenticationSettings } from '@/types/api'

export function applyAuthSettingsDefaults(settings: AuthenticationSettings, routerBasePath: string): AuthenticationSettings {
  return {
    ...settings,
    authOpenIDMobileRedirectURIs: settings.authOpenIDMobileRedirectURIs ?? [],
    authOpenIDSubfolderForRedirectURLs: settings.authOpenIDSubfolderForRedirectURLs === undefined ? routerBasePath : settings.authOpenIDSubfolderForRedirectURLs
  }
}

function isValidRedirectURI(uri: string): boolean {
  const pattern = /^\w+:\/\/[\w.-]+(\/[\w.-]*)*$/i
  return pattern.test(uri)
}

function isValidClaim(claim: string | null | undefined): boolean {
  if (!claim || claim === '') return true
  const pattern = /^[a-zA-Z][a-zA-Z0-9_-]*$/i
  return pattern.test(claim)
}

export function validateOpenIdSettings(settings: AuthenticationSettings, onError?: (key: TranslationKey, values?: Record<string, string>) => void): string[] {
  const errors: string[] = []

  if (!settings.authOpenIDIssuerURL) {
    errors.push('Issuer URL required')
    onError?.('ToastIssuerUrlRequired')
  }
  if (!settings.authOpenIDAuthorizationURL) {
    errors.push('Authorize URL required')
    onError?.('ToastAuthorizeUrlRequired')
  }
  if (!settings.authOpenIDTokenURL) {
    errors.push('Token URL required')
    onError?.('ToastTokenUrlRequired')
  }
  if (!settings.authOpenIDUserInfoURL) {
    errors.push('Userinfo URL required')
    onError?.('ToastUserinfoUrlRequired')
  }
  if (!settings.authOpenIDJwksURL) {
    errors.push('JWKS URL required')
    onError?.('ToastJwksUrlRequired')
  }
  if (!settings.authOpenIDClientID) {
    errors.push('Client ID required')
    onError?.('ToastClientIdRequired')
  }
  if (!settings.authOpenIDClientSecret) {
    errors.push('Client Secret required')
    onError?.('ToastClientSecretRequired')
  }
  if (!settings.authOpenIDTokenSigningAlgorithm) {
    errors.push('Signing Algorithm required')
    onError?.('ToastSigningAlgorithmRequired')
  }

  const uris = settings.authOpenIDMobileRedirectURIs ?? []
  if (uris.includes('*') && uris.length > 1) {
    errors.push('Mobile Redirect URIs: Asterisk (*) must be the only entry if used')
    onError?.('ToastMobileRedirectWildcard')
  } else {
    uris.forEach((uri) => {
      if (uri !== '*' && !isValidRedirectURI(uri)) {
        errors.push(`Mobile Redirect URIs: Invalid URI ${uri}`)
        onError?.('ToastInvalidMobileRedirectUri', { uri })
      }
    })
  }

  if (!isValidClaim(settings.authOpenIDGroupClaim)) {
    errors.push('Group Claim: Invalid claim name')
    onError?.('ToastInvalidGroupClaim')
  }
  if (!isValidClaim(settings.authOpenIDAdvancedPermsClaim)) {
    errors.push('Advanced Permission Claim: Invalid claim name')
    onError?.('ToastInvalidAdvancedPermissionClaim')
  }

  return errors
}

export function normalizeIssuerUrl(issuerUrl: string): string {
  let normalized = issuerUrl
  if (normalized.endsWith('/')) {
    normalized = normalized.slice(0, -1)
  }
  if (normalized.endsWith('/.well-known/openid-configuration')) {
    normalized = normalized.replace('/.well-known/openid-configuration', '')
  }
  return normalized
}

export function getWebCallbackUrl(subfolder: string | undefined): string {
  return `https://<your.server.com>${subfolder || ''}/auth/openid/callback`
}

export function getMobileAppCallbackUrl(subfolder: string | undefined): string {
  return `https://<your.server.com>${subfolder || ''}/auth/openid/mobile-redirect`
}
