/**
 * Point the `post_logout_redirect_uri` of an end-session URL at `loginUrl`.
 *
 * The server builds that parameter from the request it receives, which is not the public address
 * behind a reverse proxy. Only its origin can be wrong, so a value with another path was set by the
 * admin in the OpenID logout URL and is kept. A URL without the parameter is returned as is.
 */
export function replacePostLogoutRedirectUri(endSessionUrl: string, loginUrl: string): string {
  try {
    const url = new URL(endSessionUrl)
    const current = url.searchParams.get('post_logout_redirect_uri')
    if (!current || new URL(current).pathname !== new URL(loginUrl).pathname) return endSessionUrl

    url.searchParams.set('post_logout_redirect_uri', loginUrl)
    return url.toString()
  } catch {
    // One of the addresses is not an absolute URL
    return endSessionUrl
  }
}
