export function getLoginHeaders(headers: Headers): Record<string, string> {
  const userAgent = headers.get('user-agent')

  return {
    'Content-Type': 'application/json',
    'x-return-tokens': 'true',
    ...(userAgent ? { 'User-Agent': userAgent } : {})
  }
}
