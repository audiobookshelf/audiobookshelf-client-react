import { Agent, fetch as undiciFetch, type RequestInit as UndiciRequestInit } from 'undici'
import { toV3ApiUrl } from './apiVersion'

const UNIX_SOCKET_PREFIX = 'unix/'

let cachedSocketPath: string | null = null
let cachedAgent: Agent | null = null

export function getUnixSocketPath(hostEnv = process.env.HOST): string | null {
  const host = hostEnv?.trim()
  if (!host?.startsWith(UNIX_SOCKET_PREFIX)) return null
  const socketPath = host.slice(UNIX_SOCKET_PREFIX.length)
  if (!socketPath) {
    throw new Error('HOST with unix/ prefix must include a socket path')
  }
  return socketPath
}

export function getServerBaseUrl(hostEnv = process.env.HOST, portEnv = process.env.PORT): string {
  if (getUnixSocketPath(hostEnv)) {
    // Placeholder origin for fetch(); serverFetch dials the Unix socket directly via Undici.
    return 'http://localhost'
  }
  const port = portEnv?.trim()
  if (!port) {
    throw new Error('PORT environment variable is required')
  }
  let host = (hostEnv || 'localhost').trim() || 'localhost'
  if (host === '0.0.0.0') {
    // Bind-all IPv4 only listens on IPv4; use 127.0.0.1 instead of localhost to avoid IPv6 mismatch
    host = '127.0.0.1'
  } else if (host === '::' || host === '[::]') {
    host = '[::1]'
  } else if (host.includes(':') && !host.startsWith('[')) {
    host = `[${host}]`
  }
  return `http://${host}:${port}`
}

function getUnixSocketAgent(socketPath: string): Agent {
  if (cachedAgent && cachedSocketPath === socketPath) {
    return cachedAgent
  }
  void cachedAgent?.close()
  cachedSocketPath = socketPath
  cachedAgent = new Agent({ connect: { socketPath } })
  return cachedAgent
}

/**
 * Fetch from the audiobookshelf server. `/api/...` URLs are sent to the server's `/v3/api/...` routes (see {@link toV3ApiUrl}).
 */
export async function serverFetch(requestUrl: string, init?: RequestInit & { duplex?: 'half' }): Promise<Response> {
  const url = toV3ApiUrl(requestUrl)
  const socketPath = getUnixSocketPath()
  if (!socketPath) {
    return fetch(url, init)
  }

  const dispatcher = getUnixSocketAgent(socketPath)
  const undiciInit: UndiciRequestInit = { ...(init as UndiciRequestInit), dispatcher }

  // Global FormData comes from Node's bundled Undici and is not recognized as FormData by npm undici;
  // serialize it with Response so multipart boundaries and File metadata stay intact.
  if (init?.body instanceof FormData) {
    const serialized = new Response(init.body)
    const headers = new Headers(init.headers)
    if (!headers.has('Content-Type')) {
      const contentType = serialized.headers.get('content-type')
      if (contentType) headers.set('Content-Type', contentType)
    }
    undiciInit.headers = headers
    undiciInit.body = await serialized.arrayBuffer()
  }

  const response = await undiciFetch(url, undiciInit)
  return response as unknown as Response
}
