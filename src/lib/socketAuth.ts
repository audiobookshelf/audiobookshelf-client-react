import { withBasePath } from '@/lib/basePath'

export type SocketTicketResult = { kind: 'ok'; ticket: string } | { kind: 'unauthorized' } | { kind: 'error' }

/** Waits before retrying a failed ticket request. The last step repeats. */
const TICKET_RETRY_DELAYS_MS = [1000, 2000, 5000, 10000, 30000]

/**
 * Ask the Next server for a socket ticket. The access token stays in its httpOnly cookie,
 * so the page never sees anything that works against the REST API.
 */
export async function fetchSocketTicket(): Promise<SocketTicketResult> {
  try {
    const response = await fetch(withBasePath('/internal-api/socket-ticket'), {
      method: 'POST',
      headers: { Accept: 'application/json' },
      cache: 'no-store'
    })
    if (response.status === 401) return { kind: 'unauthorized' }
    if (!response.ok) return { kind: 'error' }

    const data = (await response.json()) as { ticket?: unknown }
    return typeof data.ticket === 'string' && data.ticket ? { kind: 'ok', ticket: data.ticket } : { kind: 'error' }
  } catch {
    return { kind: 'error' }
  }
}

/** The part of a socket.io client the authenticator needs. */
export type AuthSocket = {
  connected: boolean
  emit(event: 'auth', ticket: string): unknown
}

export type SocketAuthenticatorOptions = {
  socket: AuthSocket
  /** The session is gone (the refresh token was rejected). The caller decides how to leave. */
  onSessionExpired: () => void
  fetchTicket?: () => Promise<SocketTicketResult>
  setTimeoutFn?: (callback: () => void, delayMs: number) => unknown
  clearTimeoutFn?: (handle: unknown) => void
}

export type SocketAuthenticator = {
  /** Call on every socket `connect`. */
  authenticate: () => void
  /** Call on the socket `auth_failed` event. One new ticket is tried before the session is treated as expired. */
  handleAuthFailed: () => void
  /** Call on the socket `init` event, which means the server accepted the ticket. */
  handleAuthenticated: () => void
  /** Drop any request or retry that is still waiting. */
  dispose: () => void
}

/**
 * Authenticates a socket with a fresh ticket each time it connects.
 *
 * A ticket request can still be in flight when the socket drops and reconnects. Each call to
 * `authenticate` starts a new attempt, and the result of an older attempt is thrown away, so
 * `auth` is only ever sent from the latest attempt on a socket that is currently connected.
 */
export function createSocketAuthenticator({
  socket,
  onSessionExpired,
  fetchTicket = fetchSocketTicket,
  setTimeoutFn = (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimeoutFn = (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>)
}: SocketAuthenticatorOptions): SocketAuthenticator {
  let attempt = 0
  let failedRetries = 0
  let retryHandle: unknown = null
  let disposed = false

  const cancelRetry = () => {
    if (retryHandle !== null) {
      clearTimeoutFn(retryHandle)
      retryHandle = null
    }
  }

  const run = async (errorCount: number) => {
    cancelRetry()
    const thisAttempt = ++attempt
    const result = await fetchTicket()
    if (disposed || thisAttempt !== attempt || !socket.connected) return

    if (result.kind === 'ok') {
      socket.emit('auth', result.ticket)
    } else if (result.kind === 'unauthorized') {
      onSessionExpired()
    } else {
      // The server or network is having a moment. Keep the socket and try again.
      const delayMs = TICKET_RETRY_DELAYS_MS[Math.min(errorCount, TICKET_RETRY_DELAYS_MS.length - 1)]
      retryHandle = setTimeoutFn(() => {
        retryHandle = null
        // A reconnect starts its own attempt, so a retry for a dropped socket is not needed.
        if (!socket.connected) return
        void run(errorCount + 1)
      }, delayMs)
    }
  }

  return {
    authenticate() {
      failedRetries = 0
      void run(0)
    },
    handleAuthFailed() {
      if (failedRetries >= 1) {
        onSessionExpired()
        return
      }
      failedRetries++
      void run(0)
    },
    handleAuthenticated() {
      failedRetries = 0
    },
    dispose() {
      disposed = true
      attempt++
      cancelRetry()
    }
  }
}
