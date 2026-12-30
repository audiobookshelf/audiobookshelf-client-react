import { BASE_PATH_ATTRIBUTE } from '@/lib/basePath'
import { createSocketAuthenticator, fetchSocketTicket, type AuthSocket, type SocketTicketResult } from '@/lib/socketAuth'

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void }

function defer<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

/** Let pending promise callbacks run. */
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

function makeSocket(connected = true) {
  const emitted: string[] = []
  const socket: AuthSocket = {
    connected,
    emit: (_event, ticket) => {
      emitted.push(ticket)
    }
  }
  return { socket, emitted }
}

/** Timers the test fires by hand, recording the delay each one was scheduled with. */
function makeManualTimers() {
  const pending = new Map<number, { callback: () => void; delayMs: number }>()
  const delays: number[] = []
  let nextHandle = 1
  return {
    delays,
    setTimeoutFn: (callback: () => void, delayMs: number) => {
      const handle = nextHandle++
      pending.set(handle, { callback, delayMs })
      delays.push(delayMs)
      return handle
    },
    clearTimeoutFn: (handle: unknown) => {
      pending.delete(handle as number)
    },
    pendingCount: () => pending.size,
    fireAll: () => {
      const timers = [...pending.values()]
      pending.clear()
      timers.forEach((timer) => timer.callback())
    }
  }
}

const ok = (ticket: string): SocketTicketResult => ({ kind: 'ok', ticket })

describe('createSocketAuthenticator', () => {
  it('sends the ticket on connect', async () => {
    const { socket, emitted } = makeSocket()
    const authenticator = createSocketAuthenticator({ socket, onSessionExpired: () => {}, fetchTicket: () => Promise.resolve(ok('ticket-1')) })

    authenticator.authenticate()
    await flush()

    expect(emitted).to.deep.equal(['ticket-1'])
  })

  it('drops a ticket from an older connection when the socket reconnected while it was in flight', async () => {
    const { socket, emitted } = makeSocket()
    const firstRequest = defer<SocketTicketResult>()
    const secondRequest = defer<SocketTicketResult>()
    const requests = [firstRequest, secondRequest]
    const authenticator = createSocketAuthenticator({ socket, onSessionExpired: () => {}, fetchTicket: () => requests.shift()!.promise })

    authenticator.authenticate()
    // The socket drops and comes back before the first request returns.
    socket.connected = false
    socket.connected = true
    authenticator.authenticate()

    firstRequest.resolve(ok('stale-ticket'))
    await flush()
    expect(emitted).to.deep.equal([])

    secondRequest.resolve(ok('current-ticket'))
    await flush()
    expect(emitted).to.deep.equal(['current-ticket'])
  })

  it('sends nothing when the socket disconnected while the ticket was in flight', async () => {
    const { socket, emitted } = makeSocket()
    const request = defer<SocketTicketResult>()
    const authenticator = createSocketAuthenticator({ socket, onSessionExpired: () => {}, fetchTicket: () => request.promise })

    authenticator.authenticate()
    socket.connected = false
    request.resolve(ok('ticket-1'))
    await flush()

    expect(emitted).to.deep.equal([])
  })

  it('reports an expired session and sends nothing when the ticket request is unauthorized', async () => {
    const { socket, emitted } = makeSocket()
    const onSessionExpired = Cypress.sinon.spy()
    const authenticator = createSocketAuthenticator({ socket, onSessionExpired, fetchTicket: () => Promise.resolve({ kind: 'unauthorized' }) })

    authenticator.authenticate()
    await flush()

    expect(onSessionExpired.callCount).to.equal(1)
    expect(emitted).to.deep.equal([])
  })

  it('retries with growing delays after errors, then sends the ticket', async () => {
    const { socket, emitted } = makeSocket()
    const timers = makeManualTimers()
    const results: SocketTicketResult[] = [{ kind: 'error' }, { kind: 'error' }, ok('ticket-3')]
    const onSessionExpired = Cypress.sinon.spy()
    const authenticator = createSocketAuthenticator({
      socket,
      onSessionExpired,
      fetchTicket: () => Promise.resolve(results.shift()!),
      setTimeoutFn: timers.setTimeoutFn,
      clearTimeoutFn: timers.clearTimeoutFn
    })

    authenticator.authenticate()
    await flush()
    expect(timers.delays).to.deep.equal([1000])

    timers.fireAll()
    await flush()
    expect(timers.delays).to.deep.equal([1000, 2000])

    timers.fireAll()
    await flush()
    expect(emitted).to.deep.equal(['ticket-3'])
    expect(onSessionExpired.callCount).to.equal(0)
    expect(timers.pendingCount()).to.equal(0)
  })

  it('stops growing the retry delay at the last step', async () => {
    const { socket } = makeSocket()
    const timers = makeManualTimers()
    const authenticator = createSocketAuthenticator({
      socket,
      onSessionExpired: () => {},
      fetchTicket: () => Promise.resolve({ kind: 'error' }),
      setTimeoutFn: timers.setTimeoutFn,
      clearTimeoutFn: timers.clearTimeoutFn
    })

    authenticator.authenticate()
    for (let i = 0; i < 7; i++) {
      await flush()
      timers.fireAll()
    }
    await flush()

    expect(timers.delays.slice(0, 5)).to.deep.equal([1000, 2000, 5000, 10000, 30000])
    expect(timers.delays.slice(5).every((delayMs) => delayMs === 30000)).to.equal(true)
  })

  it('does not retry for a socket that dropped, and a new connection starts over', async () => {
    const { socket, emitted } = makeSocket()
    const timers = makeManualTimers()
    const results: SocketTicketResult[] = [{ kind: 'error' }, ok('after-reconnect')]
    const authenticator = createSocketAuthenticator({
      socket,
      onSessionExpired: () => {},
      fetchTicket: () => Promise.resolve(results.shift()!),
      setTimeoutFn: timers.setTimeoutFn,
      clearTimeoutFn: timers.clearTimeoutFn
    })

    authenticator.authenticate()
    await flush()
    expect(timers.pendingCount()).to.equal(1)

    socket.connected = false
    socket.connected = true
    authenticator.authenticate()
    await flush()

    expect(timers.pendingCount()).to.equal(0)
    expect(emitted).to.deep.equal(['after-reconnect'])
  })

  it('asks for a new ticket once on auth_failed, then treats the session as expired', async () => {
    const { socket, emitted } = makeSocket()
    const tickets = ['ticket-1', 'ticket-2', 'ticket-3']
    const onSessionExpired = Cypress.sinon.spy()
    const authenticator = createSocketAuthenticator({ socket, onSessionExpired, fetchTicket: () => Promise.resolve(ok(tickets.shift()!)) })

    authenticator.authenticate()
    await flush()
    authenticator.handleAuthFailed()
    await flush()
    expect(emitted).to.deep.equal(['ticket-1', 'ticket-2'])
    expect(onSessionExpired.callCount).to.equal(0)

    authenticator.handleAuthFailed()
    await flush()
    expect(emitted).to.deep.equal(['ticket-1', 'ticket-2'])
    expect(onSessionExpired.callCount).to.equal(1)
  })

  it('allows another auth_failed retry after the server accepted a ticket', async () => {
    const { socket, emitted } = makeSocket()
    const onSessionExpired = Cypress.sinon.spy()
    let count = 0
    const authenticator = createSocketAuthenticator({ socket, onSessionExpired, fetchTicket: () => Promise.resolve(ok(`ticket-${++count}`)) })

    authenticator.authenticate()
    await flush()
    authenticator.handleAuthFailed()
    await flush()
    authenticator.handleAuthenticated()
    authenticator.handleAuthFailed()
    await flush()

    expect(emitted).to.deep.equal(['ticket-1', 'ticket-2', 'ticket-3'])
    expect(onSessionExpired.callCount).to.equal(0)
  })

  it('dispose drops an in-flight ticket and cancels a pending retry', async () => {
    const { socket, emitted } = makeSocket()
    const timers = makeManualTimers()
    const request = defer<SocketTicketResult>()
    const results = [Promise.resolve<SocketTicketResult>({ kind: 'error' }), request.promise]
    const authenticator = createSocketAuthenticator({
      socket,
      onSessionExpired: () => {},
      fetchTicket: () => results.shift()!,
      setTimeoutFn: timers.setTimeoutFn,
      clearTimeoutFn: timers.clearTimeoutFn
    })

    authenticator.authenticate()
    await flush()
    expect(timers.pendingCount()).to.equal(1)

    timers.fireAll()
    authenticator.dispose()
    request.resolve(ok('late-ticket'))
    await flush()

    expect(emitted).to.deep.equal([])
    expect(timers.pendingCount()).to.equal(0)
  })
})

describe('fetchSocketTicket', () => {
  let fetchStub: sinon.SinonStub

  beforeEach(() => {
    fetchStub = Cypress.sinon.stub(window, 'fetch')
  })

  afterEach(() => {
    fetchStub.restore()
    document.documentElement.removeAttribute(BASE_PATH_ATTRIBUTE)
  })

  it('POSTs to the internal route under the base path without caching', async () => {
    document.documentElement.setAttribute(BASE_PATH_ATTRIBUTE, '/abs')
    fetchStub.resolves(new Response(JSON.stringify({ ticket: 'ticket-1' }), { status: 200 }))

    const result = await fetchSocketTicket()

    expect(result).to.deep.equal({ kind: 'ok', ticket: 'ticket-1' })
    const [url, init] = fetchStub.firstCall.args
    expect(url).to.equal('/abs/internal-api/socket-ticket')
    expect(init.method).to.equal('POST')
    expect(init.cache).to.equal('no-store')
  })

  it('maps 401 to unauthorized', async () => {
    fetchStub.resolves(new Response('{}', { status: 401 }))
    expect(await fetchSocketTicket()).to.deep.equal({ kind: 'unauthorized' })
  })

  it('maps other failures, network errors and malformed bodies to error', async () => {
    fetchStub.onCall(0).resolves(new Response('{}', { status: 503 }))
    fetchStub.onCall(1).rejects(new Error('offline'))
    fetchStub.onCall(2).resolves(new Response(JSON.stringify({ ticket: 42 }), { status: 200 }))
    fetchStub.onCall(3).resolves(new Response('not json', { status: 200 }))

    expect(await fetchSocketTicket()).to.deep.equal({ kind: 'error' })
    expect(await fetchSocketTicket()).to.deep.equal({ kind: 'error' })
    expect(await fetchSocketTicket()).to.deep.equal({ kind: 'error' })
    expect(await fetchSocketTicket()).to.deep.equal({ kind: 'error' })
  })
})
