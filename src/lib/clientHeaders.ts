export function getClientHeaders(headers: Headers): Record<string, string> {
  const userAgent = headers.get('user-agent')
  const forwardedFor = headers.get('x-forwarded-for')

  return {
    ...(userAgent ? { 'User-Agent': userAgent } : {}),
    ...(forwardedFor ? { 'X-Forwarded-For': forwardedFor } : {})
  }
}
