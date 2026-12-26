export function getClientHeaders(headers: Headers): Record<string, string> {
  return { 'User-Agent': headers.get('user-agent') || '' }
}
