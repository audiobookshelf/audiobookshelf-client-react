import { ToastProvider } from '@/contexts/ToastContext'
import { usePlaybackSession, type PlaybackSessionActions } from '@/hooks/usePlaybackSession'
import type { AudioTrack } from '@/lib/player/AudioTrack'
import type { LibraryItem, PlaybackSession } from '@/types/api'
import { PlayMethod } from '@/types/api'
import type { MutableRefObject } from 'react'

type SessionHook = ReturnType<typeof usePlaybackSession>

interface ReadyCall {
  sessionId: string
  trackUrls: string[]
}

function makeItem(id: string): LibraryItem {
  return { id } as LibraryItem
}

function makeSession(itemId: string): PlaybackSession {
  return {
    id: `session-${itemId}`,
    libraryItemId: itemId,
    playMethod: PlayMethod.DIRECT_PLAY,
    currentTime: 0,
    audioTracks: [{ index: 1, startOffset: 0, duration: 100, title: `Track of ${itemId}`, contentUrl: `/api/items/${itemId}/file`, mimeType: 'audio/mpeg' }]
  } as unknown as PlaybackSession
}

/** Fake server: every start request stays pending until the test resolves it, so the test controls the arrival order. */
function createFakeServer() {
  const pendingStarts = new Map<string, () => void>()
  const closedSessionIds: string[] = []

  const actions: PlaybackSessionActions = {
    startPlaybackSession: (libraryItemId) =>
      new Promise((resolve) => {
        pendingStarts.set(libraryItemId, () => resolve(makeSession(libraryItemId)))
      }),
    syncPlaybackSession: () => Promise.resolve(),
    closePlaybackSession: (sessionId) => {
      closedSessionIds.push(sessionId)
      return Promise.resolve()
    }
  }

  return {
    actions,
    closedSessionIds,
    /** Let the server answer the start request for this item, then flush the hook's continuation */
    async resolveStart(libraryItemId: string) {
      const resolve = pendingStarts.get(libraryItemId)
      if (!resolve) throw new Error(`No pending start for ${libraryItemId}`)
      pendingStarts.delete(libraryItemId)
      resolve()
      for (let i = 0; i < 5; i++) await Promise.resolve()
    }
  }
}

function PlaybackSessionProbe({
  actions,
  hookRef,
  onReady
}: {
  actions: PlaybackSessionActions
  hookRef: MutableRefObject<SessionHook | null>
  onReady: (call: ReadyCall) => void
}) {
  const hook = usePlaybackSession({
    actions,
    onSessionReady: (session: PlaybackSession, audioTracks: AudioTrack[]) => {
      onReady({ sessionId: session.id, trackUrls: audioTracks.map((track) => track.contentUrl) })
    }
  })
  hookRef.current = hook
  return <div data-cy="probe" />
}

function mountProbe() {
  const server = createFakeServer()
  const hookRef: MutableRefObject<SessionHook | null> = { current: null }
  const readyCalls: ReadyCall[] = []

  cy.mount(
    <ToastProvider>
      <PlaybackSessionProbe actions={server.actions} hookRef={hookRef} onReady={(call) => readyCalls.push(call)} />
    </ToastProvider>
  )
  // mount() can resolve before React has rendered; wait so hookRef is populated before the test uses it
  cy.get('[data-cy="probe"]').should('exist')

  const startSession = (itemId: string) => {
    void hookRef.current!.startSession(makeItem(itemId), ['audio/mpeg'])
  }

  return { server, hookRef, readyCalls, startSession }
}

describe('usePlaybackSession - switching books quickly', () => {
  it('ignores the result of book A when book B was requested after it (A answers last)', () => {
    const { server, hookRef, readyCalls, startSession } = mountProbe()

    cy.then(() => startSession('A'))
    cy.wait(1000)
    cy.then(() => startSession('B'))

    cy.then(() => server.resolveStart('B'))
    cy.then(() => server.resolveStart('A'))

    cy.then(() => {
      // Only B's session is applied
      expect(readyCalls.map((call) => call.sessionId)).to.deep.equal(['session-B'])
      expect(readyCalls[0].trackUrls).to.deep.equal(['/api/items/B/file'])
      expect(hookRef.current!.getSessionId()).to.equal('session-B')
      // A's session was started on the server but never used, so it must be closed
      expect(server.closedSessionIds).to.deep.equal(['session-A'])
    })
  })

  it('ignores the result of book A when book B was requested after it (A answers first)', () => {
    const { server, hookRef, readyCalls, startSession } = mountProbe()

    cy.then(() => startSession('A'))
    cy.wait(1000)
    cy.then(() => startSession('B'))

    cy.then(() => server.resolveStart('A'))
    cy.then(() => server.resolveStart('B'))

    cy.then(() => {
      expect(readyCalls.map((call) => call.sessionId)).to.deep.equal(['session-B'])
      expect(hookRef.current!.getSessionId()).to.equal('session-B')
      expect(server.closedSessionIds).to.deep.equal(['session-A'])
    })
  })
})
