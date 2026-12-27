/**
 * Point the `post_logout_redirect_uri` of an end-session URL at `postLogoutRedirectUri`.
 *
 * The server builds that parameter from the request it receives, which is not the public address
 * behind a reverse proxy. A URL without the parameter, or one that is not absolute, is returned as is.
 */
export function replacePostLogoutRedirectUri(endSessionUrl: string, postLogoutRedirectUri: string): string {
  let url: URL
  try {
    url = new URL(endSessionUrl)
  } catch {
    return endSessionUrl
  }

  if (!url.searchParams.has('post_logout_redirect_uri')) return endSessionUrl

  url.searchParams.set('post_logout_redirect_uri', postLogoutRedirectUri)
  return url.toString()
}
