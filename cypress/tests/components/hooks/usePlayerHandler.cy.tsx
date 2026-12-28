import { closePlaybackSession, startPlaybackSession, syncPlaybackSession } from '@/app/actions/playbackActions'
import { SocketContext, type SocketContextType } from '@/contexts/SocketContext'
import { ToastProvider } from '@/contexts/ToastContext'
import { usePlayerHandler, type UsePlayerHandlerReturn } from '@/hooks/usePlayerHandler'
import { getPlayerProgress } from '@/lib/player/playerProgressStore'
import type { LibraryItem, PlaybackSession, StartSessionPayload } from '@/types/api'
import { PlayerState, PlayMethod } from '@/types/api'
import { stubServerAction } from '../../../support/stubServerAction'

/*
 * Runs the real hook and the real LocalAudioPlayer on real (silent) audio.
 * Only the server is fake: its actions, its audio files and the socket connection.
 */

const SAMPLE_RATE = 8000
const WAV_HEADER_BYTES = 44
const RESPONSE_BYTES = 1024 * 1024
const HLS_SEGMENT_SECONDS = 10
const CLOSE_SESSION_MS = 100

const noSocket: SocketContextType = {
  socket: null,
  isConnected: false,
  connectionError: null,
  usersOnline: [],
  getOnlineUser: () => undefined,
  getIsUserOnline: () => false
}

interface StartCall {
  itemId: string
  payload: StartSessionPayload
}

/** Fake server. Restarting it forgets every session, so their audio files answer 404 like the real one. */
const server = {
  progress: 0,
  trackDurations: [3600],
  starts: [] as StartCall[],
  syncs: [] as number[],
  validSessions: new Set<string>(),
  holdStarts: false,
  releaseStart: null as (() => void) | null,
  restart() {
    this.validSessions.clear()
  },
  reset() {
    this.progress = 0
    this.trackDurations = [3600]
    this.starts = []
    this.syncs = []
    this.validSessions.clear()
    this.holdStarts = false
    this.releaseStart = null
  }
}

let sessionCount = 0

function makeSession(itemId: string, payload: StartSessionPayload): PlaybackSession {
  // Unique across tests, so that the browser never answers from its cache
  const id = `session-${++sessionCount}`
  server.validSessions.add(id)
  const duration = server.trackDurations.reduce((total, trackDuration) => total + trackDuration, 0)
  let startOffset = 0
  const directTracks = server.trackDurations.map((trackDuration, i) => {
    const track = { index: i + 1, startOffset, duration: trackDuration, title: `Track ${i + 1}`, contentUrl: '/file', mimeType: 'audio/wav' }
    startOffset += trackDuration
    return track
  })
  const hlsTracks = [{ index: 1, startOffset: 0, duration, title: 'HLS', contentUrl: `/hls/${id}/output.m3u8`, mimeType: 'application/vnd.apple.mpegurl' }]

  return {
    id,
    libraryItemId: itemId,
    displayTitle: itemId,
    displayAuthor: '',
    chapters: [],
    playMethod: payload.forceTranscode ? PlayMethod.TRANSCODE : PlayMethod.DIRECT_PLAY,
    currentTime: server.progress,
    duration,
    audioTracks: payload.forceTranscode ? hlsTracks : directTracks
  } as unknown as PlaybackSession
}

function stubPlaybackActions() {
  stubServerAction(startPlaybackSession, async (itemId, payload) => {
    server.starts.push({ itemId, payload })
    const session = makeSession(itemId, payload)
    if (server.holdStarts) await new Promise<void>((resolve) => (server.releaseStart = resolve))
    return session
  })
  stubServerAction(syncPlaybackSession, async (_sessionId, data) => {
    server.syncs.push(data.currentTime)
  })
  // Takes a moment, like the real one. When playing audio fails, the browser's own pause arrives in the meantime.
  stubServerAction(closePlaybackSession, () => new Promise<void>((resolve) => setTimeout(resolve, CLOSE_SESSION_MS)))
}

function wavHeader(dataBytes: number): Uint8Array {
  const view = new DataView(new ArrayBuffer(WAV_HEADER_BYTES))
  const text = (offset: number, value: string) => [...value].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)))
  text(0, 'RIFF')
  view.setUint32(4, 36 + dataBytes, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, SAMPLE_RATE, true)
  view.setUint32(28, SAMPLE_RATE, true)
  view.setUint16(32, 1, true)
  view.setUint16(34, 8, true)
  text(36, 'data')
  view.setUint32(40, dataBytes, true)
  return new Uint8Array(view.buffer)
}

function wavRange(durationSeconds: number, start: number): { body: ArrayBuffer; end: number; total: number } {
  const dataBytes = durationSeconds * SAMPLE_RATE
  const total = WAV_HEADER_BYTES + dataBytes
  const end = Math.min(start + RESPONSE_BYTES, total)
  const body = new Uint8Array(end - start).fill(128)
  if (start < WAV_HEADER_BYTES) body.set(wavHeader(dataBytes).subarray(start))
  return { body: body.buffer, end: end - 1, total }
}

/** Silent mono AAC in ADTS frames. Like the server's own segments, hls.js repackages it as MP4. */
function aacSegment(): ArrayBuffer {
  const frame = [0xff, 0xf1, 0x50, 0x40, 0x01, 0xbf, 0xfc, 0x00, 0xc8, 0x00, 0x80, 0x23, 0x80]
  const frames = Math.round((HLS_SEGMENT_SECONDS * 44100) / 1024)
  const bytes = new Uint8Array(frames * frame.length)
  for (let i = 0; i < frames; i++) bytes.set(frame, i * frame.length)
  return bytes.buffer
}

function interceptAudio() {
  cy.intercept('GET', '**/public/session/*/track/*', (req) => {
    const [, sessionId, trackIndex] = /session\/([^/]+)\/track\/(\d+)/.exec(req.url)!
    if (!server.validSessions.has(sessionId)) {
      req.reply({ statusCode: 404 })
      return
    }
    const start = Number(/bytes=(\d+)/.exec(String(req.headers.range ?? ''))?.[1] ?? 0)
    const { body, end, total } = wavRange(server.trackDurations[Number(trackIndex) - 1], start)
    req.reply({
      statusCode: 206,
      headers: { 'content-type': 'audio/wav', 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${total}` },
      body
    })
  })
  cy.intercept('GET', '**/hls/*/output.m3u8', (req) => {
    const duration = server.trackDurations.reduce((total, trackDuration) => total + trackDuration, 0)
    const segments = Array.from({ length: Math.ceil(duration / HLS_SEGMENT_SECONDS) }, (_, i) => `#EXTINF:${HLS_SEGMENT_SECONDS},\noutput-${i}.aac`)
    const lines = ['#EXTM3U', '#EXT-X-VERSION:3', `#EXT-X-TARGETDURATION:${HLS_SEGMENT_SECONDS}`, '#EXT-X-PLAYLIST-TYPE:VOD', ...segments, '#EXT-X-ENDLIST']
    req.reply({ headers: { 'content-type': 'application/vnd.apple.mpegurl' }, body: lines.join('\n') })
  })
  cy.intercept('GET', '**/hls/*/*.aac', (req) => req.reply({ headers: { 'content-type': 'audio/aac' }, body: aacSegment() }))
}

describe('usePlayerHandler', () => {
  let handler: UsePlayerHandlerReturn

  beforeEach(() => {
    server.reset()
    stubPlaybackActions()
    interceptAudio()

    function Probe() {
      handler = usePlayerHandler()
      return <div data-cy="state">{handler.state.playerState}</div>
    }
    cy.mount(
      <SocketContext.Provider value={noSocket}>
        <ToastProvider>
          <Probe />
        </ToastProvider>
      </SocketContext.Provider>
    )
    cy.get('[data-cy="state"]').should('have.text', PlayerState.IDLE)
  })

  const item = (id: string) => ({ id, mediaType: 'book', updatedAt: 1, media: { metadata: { title: id }, tracks: [] } }) as unknown as LibraryItem
  const load = (id = 'book', startTime?: number) => cy.then(() => void handler.controls.load(item(id), null, startTime))
  const audio = () => cy.get<HTMLAudioElement>('#audio-player')
  const shouldBeState = (state: PlayerState) => cy.get('[data-cy="state"]').should('have.text', state)
  const shouldPlay = () => {
    audio().should(($audio) => expect($audio[0].paused, 'audio paused').to.equal(false))
    shouldBeState(PlayerState.PLAYING)
  }
  const shouldHaveStarts = (count: number) => cy.wrap(server).should((current) => expect(current.starts, 'started sessions').to.have.length(count))
  const shouldBeAt = (time: number) =>
    cy.wrap(null).should(() => {
      expect(handler.controls.getCurrentTime(), 'position').to.be.closeTo(time, 2)
    })
  const pauseByUser = () => {
    cy.then(() => handler.controls.pause())
    shouldBeState(PlayerState.PAUSED)
  }
  /** The new session is loaded and nothing has started, now or a moment later */
  const shouldStayPaused = () => {
    shouldBeState(PlayerState.LOADED)
    cy.wait(1000)
    audio().should(($audio) => expect($audio[0].paused, 'audio paused').to.equal(true))
    shouldBeState(PlayerState.LOADED)
  }
  /** What MediaContext does when another device moves the progress of the loaded item */
  const otherDeviceMovesTo = (time: number) =>
    cy.then(() => {
      server.progress = time
      handler.controls.seek(time, false)
    })

  describe('paused player whose session is re-created', () => {
    it('stays paused at the position of the other device and syncs nothing', () => {
      load('book', 100)
      shouldPlay()
      pauseByUser()
      cy.then(() => server.restart())
      otherDeviceMovesTo(3000)
      shouldHaveStarts(2)
      cy.then(() => expect(server.starts[1].payload.forceTranscode).to.equal(true))
      shouldStayPaused()
      shouldBeAt(3000)
      cy.then(() => expect(server.syncs).to.deep.equal([]))

      // Later moves are still followed silently
      otherDeviceMovesTo(3300)
      shouldBeAt(3300)
      cy.wait(500)
      audio().should(($audio) => expect($audio[0].paused).to.equal(true))

      // Play still works, from that position
      cy.then(() => handler.controls.playPause())
      shouldPlay()
      shouldBeAt(3300)
    })

    it('shows the position of the other device, not 0:00', () => {
      load('book', 100)
      shouldPlay()
      pauseByUser()
      cy.then(() => server.restart())
      otherDeviceMovesTo(3000)
      shouldHaveStarts(2)
      shouldBeState(PlayerState.LOADED)
      cy.then(() => expect(getPlayerProgress().currentTime, 'time shown in the player').to.be.closeTo(3000, 2))
    })

    it('stays paused when the browser, not the app, paused the audio', () => {
      load('book', 100)
      shouldPlay()
      audio().then(($audio) => $audio[0].pause())
      shouldBeState(PlayerState.PAUSED)
      cy.then(() => server.restart())
      otherDeviceMovesTo(3000)
      shouldHaveStarts(2)
      shouldStayPaused()
    })

    it('follows a move that arrives while the session is being re-created', () => {
      load('book', 100)
      shouldPlay()
      pauseByUser()
      cy.then(() => {
        server.restart()
        server.holdStarts = true
      })
      otherDeviceMovesTo(3000)
      shouldHaveStarts(2)
      otherDeviceMovesTo(2500)
      cy.then(() => server.releaseStart!())
      shouldStayPaused()
      shouldBeAt(2500)
    })

    it('jumps from the position of the other device when that is in another file', () => {
      cy.then(() => (server.trackDurations = [1800, 1800]))
      load('book', 100)
      shouldPlay()
      pauseByUser()
      cy.then(() => {
        server.restart()
        server.holdStarts = true
      })
      otherDeviceMovesTo(3000)
      shouldHaveStarts(2)
      cy.then(() => {
        const { jumpForwardAmount } = handler.state.settings
        handler.controls.jumpForward()
        handler.controls.jumpForward()
        server.releaseStart!()
        shouldStayPaused()
        shouldBeAt(3000 + 2 * jumpForwardAmount)
      })
    })

    it('plays when play is pressed while the session is being re-created', () => {
      load('book', 100)
      shouldPlay()
      pauseByUser()
      cy.then(() => {
        server.restart()
        server.holdStarts = true
      })
      otherDeviceMovesTo(3000)
      shouldHaveStarts(2)
      cy.then(() => handler.controls.play())
      cy.then(() => server.releaseStart!())
      shouldPlay()
      shouldBeAt(3000)
    })

    it('plays when play is pressed just before the new track fails to load', () => {
      cy.then(() => (server.trackDurations = [60, 60]))
      load()
      shouldPlay()
      pauseByUser()
      cy.then(() => {
        server.restart()
        handler.controls.seek(90, false)
        handler.controls.playPause()
      })
      shouldHaveStarts(2)
      shouldPlay()
    })
  })

  describe('playing player whose session is re-created', () => {
    for (const savedTime of [144, 0]) {
      it(`keeps an unbuffered seek after restart when the server still reports ${savedTime}s`, () => {
        cy.then(() => {
          server.trackDurations = [7200]
          server.progress = savedTime
        })
        load()
        shouldPlay()
        pauseByUser()
        cy.then(() => server.restart())
        cy.then(() => handler.controls.play())
        shouldPlay()

        cy.then(() => handler.controls.seek(4898))
        shouldHaveStarts(2)
        cy.then(() => expect(server.starts[1].payload.forceTranscode).to.equal(true))
        shouldPlay()
        shouldBeAt(4898)
      })
    }

    it('keeps playing, although the browser pauses the failed audio', () => {
      load('book', 100)
      shouldPlay()
      cy.then(() => {
        server.restart()
        server.progress = 3000
        handler.controls.seek(3000)
      })
      shouldHaveStarts(2)
      shouldPlay()
      shouldBeAt(3000)
    })

    it('keeps playing when the next file of a book fails to load', () => {
      cy.then(() => (server.trackDurations = [5, 60]))
      load('book', 2)
      shouldPlay()
      cy.then(() => {
        server.restart()
        server.progress = 5
      })
      shouldHaveStarts(2)
      shouldPlay()
      shouldBeAt(5)
    })

    it('stays paused when pause is pressed meanwhile', () => {
      load('book', 100)
      shouldPlay()
      cy.then(() => {
        server.restart()
        server.holdStarts = true
        handler.controls.seek(3000)
      })
      shouldHaveStarts(2)
      cy.then(() => handler.controls.pause())
      cy.then(() => server.releaseStart!())
      shouldStayPaused()
    })
  })

  describe('replaying a finished transcoded item', () => {
    it('shows 0:00, not the old start position, while the first segment loads', () => {
      cy.then(() => (server.trackDurations = [600]))
      load('book', 100)
      shouldPlay()
      pauseByUser()
      cy.then(() => server.restart())
      otherDeviceMovesTo(300)
      shouldHaveStarts(2)
      shouldBeState(PlayerState.LOADED)
      audio().should(($audio) => expect($audio[0].currentTime).to.be.closeTo(300, 2))
      // Moved on the element, as playback itself would, so that the start position stays 300
      audio().then(($audio) => void ($audio[0].currentTime = 598))
      cy.then(() => handler.controls.playPause())
      cy.get('[data-cy="state"]', { timeout: 20000 }).should('have.text', PlayerState.FINISHED)

      cy.intercept('GET', '**/hls/*/output-0.aac', (req) => req.reply({ delay: 3000, headers: { 'content-type': 'audio/aac' }, body: aacSegment() }))
      cy.then(() => handler.controls.playPause())
      shouldPlay()
      cy.wait(500)
      audio().then(($audio) => {
        expect($audio[0].currentTime, 'still waiting for the first segment').to.equal(0)
        expect(handler.controls.getCurrentTime(), 'position').to.equal(0)
        expect(getPlayerProgress().currentTime, 'time shown in the player').to.equal(0)
      })
    })
  })

  describe('starting an item', () => {
    it('plays a new item at the requested time, also after the previous one was paused', () => {
      load('first')
      shouldPlay()
      pauseByUser()
      load('second', 1200)
      shouldHaveStarts(2)
      shouldPlay()
      shouldBeAt(1200)
    })

    it('plays the next item when the previous one finishes, as the queue does', () => {
      cy.then(() => {
        server.trackDurations = [3]
        handler.setOnPlaybackFinished(() => {
          handler.setOnPlaybackFinished(undefined)
          server.trackDurations = [3600]
          void handler.controls.load(item('next'))
        })
      })
      load('first')
      shouldHaveStarts(2)
      shouldPlay()
      cy.then(() => expect(handler.state.displayTitle).to.equal('next'))
    })

    it('plays a new item when the previous one ends while the new one is loading', () => {
      cy.then(() => (server.trackDurations = [3]))
      load('first')
      shouldPlay()
      cy.then(() => {
        server.trackDurations = [3600]
        server.holdStarts = true
      })
      load('second')
      shouldHaveStarts(2)
      audio().should(($audio) => expect($audio[0].ended).to.equal(true))
      cy.then(() => server.releaseStart!())
      shouldPlay()
      cy.then(() => expect(handler.state.displayTitle).to.equal('second'))
    })

    it('goes on to the next file of a book', () => {
      cy.then(() => (server.trackDurations = [3, 60]))
      load()
      shouldPlay()
      audio().should('have.prop', 'src').and('include', '/track/2')
      shouldPlay()
      cy.then(() => expect(server.starts).to.have.length(1))
    })
  })
})
