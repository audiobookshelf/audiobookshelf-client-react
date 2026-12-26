export function getLoginHeaders(headers: Headers): Record<string, string> {
  const userAgent = headers.get('user-agent')
  const forwardedFor = headers.get('x-forwarded-for')

  return {
    'Content-Type': 'application/json',
    'x-return-tokens': 'true',
    ...(userAgent ? { 'User-Agent': userAgent } : {}),
    ...(forwardedFor ? { 'X-Forwarded-For': forwardedFor } : {})
  }
}
