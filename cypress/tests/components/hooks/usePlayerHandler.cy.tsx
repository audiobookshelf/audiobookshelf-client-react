import { closePlaybackSession, startPlaybackSession, syncPlaybackSession } from '@/app/actions/playbackActions'
import { SocketContext, type SocketContextType } from '@/contexts/SocketContext'
import { ToastProvider } from '@/contexts/ToastContext'
import { usePlayerHandler, type UsePlayerHandlerReturn } from '@/hooks/usePlayerHandler'
import { getPlayerProgress } from '@/lib/player/playerProgressStore'
import type { LibraryItem, PlaybackSession, StartSessionPayload } from '@/types/api'
import { PlayerState, PlayMethod } from '@/types/api'
import type { CyHttpMessages } from 'cypress/types/net-stubbing'
import { useEffect } from 'react'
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
/** Outlasts the first few delays with which hls.js retries a segment (1, 2 and 4 seconds) */
const RETRY_TIMEOUT = { timeout: 20000 }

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
  /** The browser can't play the book directly */
  transcodeOnly: false,
  /** While down, connections are refused, requests get no answer, or a reverse proxy answers 404 for everything */
  down: null as 'refused' | 'hanging' | 'proxy404' | null,
  failStarts: false,
  /** New streams are gone as soon as they are created */
  deadStreams: false,
  /** Segments that are not transcoded yet */
  pendingSegments: new Set<number>(),
  /** The segment on which every transcode breaks. The server then closes the stream. */
  breakingSegment: null as number | null,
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
    this.transcodeOnly = false
    this.down = null
    this.failStarts = false
    this.deadStreams = false
    this.pendingSegments.clear()
    this.breakingSegment = null
  }
}

let sessionCount = 0

function makeSession(itemId: string, payload: StartSessionPayload): PlaybackSession {
  // Unique across tests, so that the browser never answers from its cache
  const id = `session-${++sessionCount}`
  if (!server.deadStreams) server.validSessions.add(id)
  const isTranscode = payload.forceTranscode || server.transcodeOnly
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
    playMethod: isTranscode ? PlayMethod.TRANSCODE : PlayMethod.DIRECT_PLAY,
    currentTime: server.progress,
    duration,
    audioTracks: isTranscode ? hlsTracks : directTracks
  } as unknown as PlaybackSession
}

function stubPlaybackActions() {
  stubServerAction(startPlaybackSession, async (itemId, payload) => {
    server.starts.push({ itemId, payload })
    if (server.failStarts || server.down) throw new Error('Failed to start session')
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
  /** Answers for a server that is down. Returns whether it did. */
  const replyDown = (req: CyHttpMessages.IncomingHttpRequest) => {
    if (server.down === 'refused') req.destroy()
    else if (server.down === 'hanging') req.reply({ delay: 30000, statusCode: 504 })
    else if (server.down === 'proxy404') req.reply({ statusCode: 404 })
    else return false
    return true
  }
  cy.intercept('GET', '**/public/session/*/track/*', (req) => {
    if (replyDown(req)) return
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
  /** The same, and also for a stream that the server no longer has */
  const replyUnavailable = (req: CyHttpMessages.IncomingHttpRequest) => {
    if (replyDown(req)) return true
    if (!server.validSessions.has(/hls\/([^/]+)\//.exec(req.url)![1])) req.reply({ statusCode: 404 })
    else return false
    return true
  }
  // Also answers HEAD
  cy.intercept('**/hls/*/output.m3u8', (req) => {
    if (replyUnavailable(req)) return
    const duration = server.trackDurations.reduce((total, trackDuration) => total + trackDuration, 0)
    const segments = Array.from({ length: Math.ceil(duration / HLS_SEGMENT_SECONDS) }, (_, i) => `#EXTINF:${HLS_SEGMENT_SECONDS},\noutput-${i}.aac`)
    const lines = ['#EXTM3U', '#EXT-X-VERSION:3', `#EXT-X-TARGETDURATION:${HLS_SEGMENT_SECONDS}`, '#EXT-X-PLAYLIST-TYPE:VOD', ...segments, '#EXT-X-ENDLIST']
    req.reply({ headers: { 'content-type': 'application/vnd.apple.mpegurl' }, body: lines.join('\n') })
  })
  cy.intercept('GET', '**/hls/*/*.aac', (req) => {
    if (replyUnavailable(req)) return
    const [, sessionId, segment] = /hls\/([^/]+)\/output-(\d+)/.exec(req.url)!
    if (Number(segment) === server.breakingSegment) server.validSessions.delete(sessionId)
    if (Number(segment) === server.breakingSegment || server.pendingSegments.has(Number(segment))) req.reply({ statusCode: 404 })
    else req.reply({ headers: { 'content-type': 'audio/aac' }, body: aacSegment() })
  })
  cy.intercept('GET', '**/healthcheck', (req) => {
    if (!replyDown(req)) req.reply({ statusCode: 200, body: '' })
  })
}

describe('usePlayerHandler', () => {
  let handler: UsePlayerHandlerReturn
  /** Every state shown so far */
  let shownStates: PlayerState[]

  beforeEach(() => {
    server.reset()
    shownStates = []
    stubPlaybackActions()
    interceptAudio()

    function Probe() {
      handler = usePlayerHandler()
      const { playerState } = handler.state
      useEffect(() => void shownStates.push(playerState), [playerState])
      return (
        <>
          <div data-cy="state">{playerState}</div>
          <div data-cy="buffering">{String(handler.state.isBuffering)}</div>
        </>
      )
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
  const shouldBeBuffering = (isBuffering: boolean) => cy.get('[data-cy="buffering"]').should('have.text', String(isBuffering))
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

  describe('direct play while the server is down', () => {
    const goDown = (down: typeof server.down) =>
      cy.then(() => {
        server.restart()
        server.down = down
      })
    /** Stopped, also when the server is back, until play is pressed */
    const shouldPlayOnlyWhenPressed = (time: number) => {
      cy.get('[data-cy="state"]', RETRY_TIMEOUT).should('have.text', PlayerState.ERROR)
      cy.then(() => (server.down = null))
      cy.wait(1500)
      shouldBeState(PlayerState.ERROR)
      cy.then(() => expect(server.starts, 'started sessions').to.have.length(1))
      cy.then(() => handler.controls.playPause())
      shouldHaveStarts(2)
      shouldPlay()
      shouldBeAt(time)
    }
    beforeEach(() => {
      cy.then(() => (server.trackDurations = [1800, 1800]))
      load('book', 100)
      shouldPlay()
    })

    for (const down of ['refused', 'proxy404'] as const) {
      it(`stops when the next audio fails to load (${down})`, () => {
        goDown(down)
        cy.then(() => handler.controls.seek(3000))
        shouldPlayOnlyWhenPressed(3000)
      })
    }

    it('stops after a minute without an answer', () => {
      cy.clock(null, ['setInterval', 'clearInterval'])
      goDown('hanging')
      cy.then(() => handler.controls.seek(3000))
      shouldBeBuffering(true)
      cy.wait(500)
      shouldBeState(PlayerState.PLAYING)
      cy.tick(61000)
      cy.get('[data-cy="state"]', RETRY_TIMEOUT).should('have.text', PlayerState.ERROR)
      cy.clock().invoke('restore')
      shouldPlayOnlyWhenPressed(3000)
    })

    it('can be paused while another file loads', () => {
      goDown('hanging')
      cy.then(() => handler.controls.seek(3000))
      shouldBeBuffering(true)
      cy.then(() => handler.controls.playPause())
      shouldBeState(PlayerState.PAUSED)
      shouldBeBuffering(false)
      shouldBeAt(3000)
    })

    it('stays stopped when it is moved after the server is back', () => {
      goDown('refused')
      cy.then(() => handler.controls.seek(3000))
      shouldBeState(PlayerState.ERROR)
      cy.then(() => (server.down = null))
      cy.then(() => handler.controls.seek(1000))
      shouldHaveStarts(2)
      shouldStayPaused()
      shouldBeAt(1000)
    })
  })

  describe('transcoded stream that is gone', () => {
    const loadTranscoded = (startTime = 100) => {
      cy.then(() => (server.transcodeOnly = true))
      load('book', startTime)
      shouldPlay()
      audio().should(($audio) => expect($audio[0].currentTime, 'playing from the start position').to.be.greaterThan(startTime))
    }
    const seek = (time: number) => cy.then(() => handler.controls.seek(time))
    const shouldHaveStartsAfterRetries = (count: number) =>
      cy.wrap(server, RETRY_TIMEOUT).should((current) => expect(current.starts, 'started sessions').to.have.length(count))
    /** In the error state with silent audio, and no further attempt a moment later */
    const shouldHaveGivenUp = (starts: number) => {
      shouldBeState(PlayerState.ERROR)
      cy.wait(1500)
      shouldBeState(PlayerState.ERROR)
      audio().should(($audio) => expect($audio[0].paused, 'audio paused').to.equal(true))
      cy.then(() => expect(server.starts, 'started sessions').to.have.length(starts))
    }

    it('goes on from its own position when the loaded audio runs low', () => {
      loadTranscoded()
      cy.then(() => server.restart())
      // Reaches the first segment that is not loaded yet sooner
      audio().then(($audio) => void ($audio[0].playbackRate = 8))
      shouldHaveStartsAfterRetries(2)
      cy.then(() => expect(server.starts[1].payload.forceTranscode).to.equal(true))
      shouldPlay()
      cy.then(() => {
        expect(server.progress, 'position saved on the server').to.equal(0)
        expect(handler.controls.getCurrentTime(), 'position').to.be.within(100, 150)
      })
    })

    it('recovers from every restart, also after switching from direct play', () => {
      load('book', 100)
      shouldPlay()
      for (const [i, time] of [1000, 2000, 3000].entries()) {
        cy.then(() => {
          server.restart()
          shownStates = []
        })
        seek(time)
        shouldHaveStarts(i + 2)
        shouldPlay()
        shouldBeAt(time)
        audio().should(($audio) => expect($audio[0].currentTime, 'playing').to.be.greaterThan(time))
        // Not a play button, which would suggest that playback has stopped
        cy.then(() => expect(shownStates, 'shown states').to.deep.equal([PlayerState.LOADING, PlayerState.PLAYING]))
      }
    })

    it('stays paused at the position it was moved to', () => {
      loadTranscoded()
      pauseByUser()
      cy.then(() => server.restart())
      seek(3000)
      shouldHaveStarts(2)
      shouldStayPaused()
      shouldBeAt(3000)
    })

    it('follows a seek made while the new session starts', () => {
      loadTranscoded()
      cy.then(() => {
        server.restart()
        server.holdStarts = true
      })
      seek(3000)
      shouldHaveStarts(2)
      seek(2000)
      cy.then(() => server.releaseStart!())
      shouldPlay()
      shouldBeAt(2000)
    })

    it('waits for a segment that is not transcoded yet', () => {
      loadTranscoded()
      shouldBeBuffering(false)
      cy.then(() => server.pendingSegments.add(300))
      seek(3000)
      cy.wait(2000)
      // Still playing, so that it can be paused, but shown as waiting
      shouldBeState(PlayerState.PLAYING)
      shouldBeBuffering(true)
      cy.then(() => server.pendingSegments.clear())
      cy.get<HTMLAudioElement>('#audio-player', RETRY_TIMEOUT).should(($audio) => expect($audio[0].currentTime, 'playing').to.be.greaterThan(3000.2))
      shouldPlay()
      shouldBeBuffering(false)
      cy.then(() => expect(server.starts, 'started sessions').to.have.length(1))
    })

    for (const down of ['refused', 'proxy404'] as const) {
      it(`waits while the server is down (${down}), then starts one session`, () => {
        loadTranscoded()
        cy.then(() => {
          server.restart()
          server.down = down
        })
        seek(3000)
        cy.wait(2500)
        cy.then(() => {
          expect(server.starts, 'started sessions while down').to.have.length(1)
          server.down = null
        })
        shouldHaveStartsAfterRetries(2)
        shouldPlay()
        shouldBeAt(3000)
        cy.then(() => expect(server.starts, 'started sessions').to.have.length(2))
      })
    }

    it('stays paused when pause is pressed while the server is down', () => {
      loadTranscoded()
      cy.then(() => {
        server.restart()
        server.down = 'refused'
      })
      seek(3000)
      shouldBeBuffering(true)
      pauseByUser()
      shouldBeBuffering(false)
      cy.then(() => (server.down = null))
      shouldHaveStartsAfterRetries(2)
      shouldStayPaused()
      shouldBeAt(3000)
      cy.then(() => handler.controls.playPause())
      shouldPlay()
      shouldBeAt(3000)
    })

    for (const down of ['refused', 'proxy404'] as const) {
      it(`does not start by itself after giving up on a server that is down (${down})`, () => {
        cy.then(() => {
          server.transcodeOnly = true
          server.holdStarts = true
        })
        load('book', 100)
        shouldHaveStarts(1)
        // hls.js gives up on a playlist much sooner than on a segment
        cy.then(() => {
          server.down = down
          server.holdStarts = false
          server.releaseStart!()
        })
        shouldBeState(PlayerState.ERROR)
        cy.then(() => (server.down = null))
        shouldHaveGivenUp(1)

        cy.then(() => handler.controls.playPause())
        shouldHaveStarts(2)
        shouldPlay()
        shouldBeAt(100)
      })
    }

    it('does not start another item that was chosen while the server was down', () => {
      loadTranscoded()
      cy.then(() => {
        server.restart()
        server.down = 'refused'
      })
      seek(3000)
      load('other')
      shouldHaveStarts(2)
      shouldBeState(PlayerState.ERROR)
      cy.then(() => (server.down = null))
      // Longer than the retries of the old stream
      cy.wait(6000)
      shouldBeState(PlayerState.ERROR)
      cy.then(() => expect(server.starts, 'started sessions').to.have.length(2))
    })

    it('stops when no new session can start, and tries again when play is pressed', () => {
      loadTranscoded()
      cy.then(() => {
        server.restart()
        server.failStarts = true
      })
      seek(3000)
      shouldHaveStarts(2)
      shouldHaveGivenUp(2)

      cy.then(() => handler.controls.playPause())
      shouldHaveStarts(3)
      shouldHaveGivenUp(3)

      cy.then(() => {
        server.failStarts = false
        handler.controls.playPause()
      })
      shouldHaveStarts(4)
      shouldPlay()
      shouldBeAt(3000)
    })

    it('stops when the new stream is gone too', () => {
      loadTranscoded()
      cy.then(() => {
        server.restart()
        server.deadStreams = true
      })
      seek(3000)
      shouldHaveStarts(2)
      shouldHaveGivenUp(2)
    })

    it('stops when every stream breaks at the same spot, although each loads some audio', () => {
      cy.then(() => (server.breakingSegment = 12))
      loadTranscoded()
      shouldHaveStarts(2)
      shouldHaveGivenUp(2)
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
