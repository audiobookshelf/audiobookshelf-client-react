import { getClientHeaders } from './clientHeaders'

export function getLoginHeaders(headers: Headers): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'x-return-tokens': 'true',
    ...getClientHeaders(headers)
  }
}
