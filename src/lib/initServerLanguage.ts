/**
 * Carries the language picked on the server init form to the first login, which saves it as the
 * server default (POST /init takes no language). sessionStorage is per origin and per tab, so
 * unlike the language cookie no other site, sibling subdomain or port can set it.
 */
const INIT_SERVER_LANGUAGE_KEY = 'abs_init_server_language'

export function storeInitServerLanguage(language: string) {
  try {
    sessionStorage.setItem(INIT_SERVER_LANGUAGE_KEY, language)
  } catch {
    // Storage unavailable: the server keeps its default language
  }
}

export function readInitServerLanguage(): string | undefined {
  try {
    return sessionStorage.getItem(INIT_SERVER_LANGUAGE_KEY) ?? undefined
  } catch {
    return undefined
  }
}

export function clearInitServerLanguage() {
  try {
    sessionStorage.removeItem(INIT_SERVER_LANGUAGE_KEY)
  } catch {
    // Nothing to clear
  }
}
