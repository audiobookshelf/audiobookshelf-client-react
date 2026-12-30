import { withBasePath } from '@/lib/basePath'

const HEALTHCHECK_TIMEOUT_MS = 5000

/** Whether the server itself answers. Some reverse proxies answer 404 or 502 for it, or nothing at all, while it is down. */
export async function isServerUp(): Promise<boolean> {
  try {
    const response = await fetch(withBasePath('/healthcheck'), { cache: 'no-store', signal: AbortSignal.timeout(HEALTHCHECK_TIMEOUT_MS) })
    return response.ok
  } catch {
    return false
  }
}
