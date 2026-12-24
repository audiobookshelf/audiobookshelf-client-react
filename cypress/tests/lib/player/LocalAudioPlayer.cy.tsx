import { AudioTrack } from '@/lib/player/AudioTrack'
import { LocalAudioPlayer } from '@/lib/player/LocalAudioPlayer'

/** Two adjacent 100s tracks, so global time 100 is the boundary between them. */
function twoTracks(): AudioTrack[] {
  return [
    new AudioTrack({ index: 1, startOffset: 0, duration: 100, title: 'Track 1', contentUrl: '/track/1', mimeType: 'audio/mpeg' }),
    new AudioTrack({ index: 2, startOffset: 100, duration: 100, title: 'Track 2', contentUrl: '/track/2', mimeType: 'audio/mpeg' })
  ]
}

function stubElement($audio: HTMLAudioElement, { paused = false } = {}) {
  cy.stub($audio, 'load').callsFake(() => {
    Object.defineProperty($audio, 'readyState', { configurable: true, writable: true, value: HTMLMediaElement.HAVE_NOTHING })
  })
  const play = cy.stub($audio, 'play').resolves()
  Object.defineProperty($audio, 'currentTime', { configurable: true, writable: true, value: 0 })
  Object.defineProperty($audio, 'paused', { configurable: true, writable: true, value: paused })
  Object.defineProperty($audio, 'readyState', { configurable: true, writable: true, value: HTMLMediaElement.HAVE_NOTHING })
  return play
}

function emitLoadedMetadata(audio: HTMLAudioElement) {
  Object.defineProperty(audio, 'readyState', { configurable: true, writable: true, value: HTMLMediaElement.HAVE_METADATA })
  audio.dispatchEvent(new Event('loadedmetadata'))
}

describe('LocalAudioPlayer', () => {
  let player: LocalAudioPlayer

  beforeEach(() => {
    cy.mount(<div />)
    cy.then(() => {
      player = new LocalAudioPlayer()
    })
  })

  afterEach(() => {
    cy.then(() => {
      player.destroy()
    })
  })

  it('applies a quadratic curve to the audio element volume', () => {
    cy.then(() => player.setVolume(0))
    cy.get<HTMLAudioElement>('#audio-player').should('have.prop', 'volume', 0)

    cy.then(() => player.setVolume(0.5))
    cy.get<HTMLAudioElement>('#audio-player').should('have.prop', 'volume', 0.25)

    cy.then(() => player.setVolume(1))
    cy.get<HTMLAudioElement>('#audio-player').should('have.prop', 'volume', 1)
  })

  it('keeps the requested global time while a track change is loading', () => {
    const tracks = twoTracks()

    cy.get<HTMLAudioElement>('#audio-player').then(($audio) => {
      stubElement($audio[0])

      player.set(null, tracks, false, 105)
      emitLoadedMetadata($audio[0])

      player.seek(95, false)

      expect(player.getCurrentTime()).to.equal(95)
    })
  })

  it('loads the next track when seeking to an exact track boundary', () => {
    const tracks = twoTracks()

    cy.get<HTMLAudioElement>('#audio-player').then(($audio) => {
      stubElement($audio[0])

      player.set(null, tracks, false, 50)
      emitLoadedMetadata($audio[0])

      player.seek(100, false)

      expect($audio[0].src).to.include('/track/2')
      expect(player.getCurrentTime()).to.equal(100)
    })
  })

  it('does not start playback when seeking across tracks while paused', () => {
    const tracks = twoTracks()

    cy.get<HTMLAudioElement>('#audio-player').then(($audio) => {
      const playStub = stubElement($audio[0], { paused: true })

      player.set(null, tracks, false, 150, true)
      emitLoadedMetadata($audio[0])
      $audio[0].dispatchEvent(new Event('seeked'))
      playStub.resetHistory()

      // Now paused, seek back into track 1: playback must not resume
      player.seek(50, false)
      emitLoadedMetadata($audio[0])
      $audio[0].dispatchEvent(new Event('seeked'))

      expect(playStub.called).to.equal(false)
    })
  })

  it('seeks to the end of the book within the final track', () => {
    const tracks = twoTracks()

    cy.get<HTMLAudioElement>('#audio-player').then(($audio) => {
      stubElement($audio[0])

      player.set(null, tracks, false, 50)
      emitLoadedMetadata($audio[0])

      // The very end of the book is inside no track's half-open range
      player.seek(200, false)

      expect($audio[0].src).to.include('/track/2')
      expect(player.getCurrentTime()).to.equal(200)

      player.seek(250, false)
      expect(player.getCurrentTime()).to.equal(200)
    })
  })

  it('does not touch the element when play is pressed during a cross-track load', () => {
    const tracks = twoTracks()

    cy.get<HTMLAudioElement>('#audio-player').then(($audio) => {
      const playStub = stubElement($audio[0])

      player.set(null, tracks, false, 150)
      playStub.resetHistory()

      // Metadata has not arrived yet, so the load is still in flight
      player.play()
      expect(playStub.called).to.equal(false)

      // Once the load completes and the seek lands, playback resumes
      emitLoadedMetadata($audio[0])
      $audio[0].dispatchEvent(new Event('seeked'))
      expect(playStub.called).to.equal(true)
    })
  })

  it('plays once the load finishes when play is pressed during a paused cross-track seek', () => {
    const tracks = twoTracks()

    cy.get<HTMLAudioElement>('#audio-player').then(($audio) => {
      const playStub = stubElement($audio[0], { paused: true })

      // Paused cross-track load whose post-load seek has not landed yet
      player.set(null, tracks, false, 150)
      emitLoadedMetadata($audio[0])
      playStub.resetHistory()

      // The user presses play while the load is still in flight
      player.play()
      expect(playStub.called).to.equal(false)

      $audio[0].dispatchEvent(new Event('seeked'))
      expect(playStub.called).to.equal(true)
    })
  })

  it('keeps playing into the next track when one finishes naturally', () => {
    cy.get<HTMLAudioElement>('#audio-player').then(($audio) => {
      const playStub = stubElement($audio[0])
      const tracks = twoTracks()

      player.set(null, tracks, false, 0, true)
      emitLoadedMetadata($audio[0])
      playStub.resetHistory()

      // The element reports paused before firing 'ended', so intent must come from playWhenReady
      Object.defineProperty($audio[0], 'paused', { configurable: true, writable: true, value: true })
      $audio[0].dispatchEvent(new Event('ended'))
      emitLoadedMetadata($audio[0])

      expect($audio[0].src).to.include('/track/2')
      expect(playStub.called).to.equal(true)
    })
  })

  it('stays paused when a track ends after the user paused', () => {
    cy.get<HTMLAudioElement>('#audio-player').then(($audio) => {
      const playStub = stubElement($audio[0], { paused: true })
      const tracks = twoTracks()

      player.set(null, tracks, false, 0, true)
      emitLoadedMetadata($audio[0])
      player.pause()
      playStub.resetHistory()

      $audio[0].dispatchEvent(new Event('ended'))
      emitLoadedMetadata($audio[0])

      expect($audio[0].src).to.include('/track/2')
      expect(playStub.called).to.equal(false)
    })
  })

  it('does not resolve a time between non-contiguous tracks to the final track', () => {
    const gappedTracks = [
      new AudioTrack({ index: 1, startOffset: 0, duration: 100, title: 'Track 1', contentUrl: '/track/1', mimeType: 'audio/mpeg' }),
      new AudioTrack({ index: 2, startOffset: 200, duration: 100, title: 'Track 2', contentUrl: '/track/2', mimeType: 'audio/mpeg' })
    ]

    cy.get<HTMLAudioElement>('#audio-player').then(($audio) => {
      stubElement($audio[0])

      player.set(null, gappedTracks, false, 50)
      emitLoadedMetadata($audio[0])

      // 150 falls in the gap, so it must not jump to the last track
      player.seek(150, false)

      expect($audio[0].src).to.include('/track/1')
    })
  })

  it('retargets a same-track seek issued while the track is still loading', () => {
    const tracks = twoTracks()

    cy.get<HTMLAudioElement>('#audio-player').then(($audio) => {
      stubElement($audio[0])

      player.set(null, tracks, false, 105)

      // Track 2 is still loading (no loadedmetadata yet); seek within it
      player.seek(110, false)
      expect(player.getCurrentTime()).to.equal(110)
      expect($audio[0].currentTime).to.equal(0)

      // Metadata arrives: the load must land on the retargeted position, not the original 105
      emitLoadedMetadata($audio[0])
      expect($audio[0].currentTime).to.equal(10)
      expect(player.getCurrentTime()).to.equal(110)
    })
  })

  for (const nextTime of [120, 220]) {
    for (const metadataArrived of [false, true]) {
      it(`preserves playback intent when retargeting to ${nextTime} ${metadataArrived ? 'after' : 'before'} metadata`, () => {
        cy.get<HTMLAudioElement>('#audio-player').then(($audio) => {
          const audio = $audio[0]
          const playStub = stubElement(audio, { paused: true })
          const tracks = [
            ...twoTracks(),
            new AudioTrack({ index: 3, startOffset: 200, duration: 100, title: 'Track 3', contentUrl: '/track/3', mimeType: 'audio/mpeg' })
          ]

          player.set(null, tracks, false, 0, true)
          emitLoadedMetadata(audio)
          playStub.resetHistory()

          player.seek(110, true)
          if (metadataArrived) emitLoadedMetadata(audio)

          // The hook observes PAUSED/LOADED during the load and supplies false.
          player.seek(nextTime, false)
          expect(player.getCurrentTime()).to.equal(nextTime)
          expect(playStub.called).to.equal(false)

          if (!metadataArrived || nextTime === 220) emitLoadedMetadata(audio)
          audio.dispatchEvent(new Event('seeked'))
          expect(player.getCurrentTime()).to.equal(nextTime)
          expect(playStub.calledOnce).to.equal(true)
        })
      })
    }
  }

  it('honors an explicit pause during a load even if a later seek supplies stale playing state', () => {
    cy.get<HTMLAudioElement>('#audio-player').then(($audio) => {
      const audio = $audio[0]
      const playStub = stubElement(audio, { paused: true })
      cy.stub(audio, 'pause')

      player.set(null, twoTracks(), false, 110, true)
      emitLoadedMetadata(audio)
      player.pause()
      player.seek(120, true)
      audio.dispatchEvent(new Event('seeked'))

      expect(player.getCurrentTime()).to.equal(120)
      expect(playStub.called).to.equal(false)
    })
  })

  describe('auto level', () => {
    const MODULE_PATH = /\/audio-worklets\/auto-level-processor\.js$/

    it('applies the volume after auto level, so auto level cannot undo a lower volume', () => {
      // The component test server serves public/, so the real processor module loads
      cy.get<HTMLAudioElement>('#audio-player').then(($audio) => {
        stubElement($audio[0])
        player.setVolume(0.5)
        player.setAutoLevel(true)
      })
      // Once routed through Web Audio the element plays at full volume and the graph applies 0.5 ** 2
      cy.get<HTMLAudioElement>('#audio-player').should('have.prop', 'volume', 1)
    })

    it('leaves playback untouched when the processor cannot load', () => {
      cy.intercept('GET', MODULE_PATH, { statusCode: 404, body: '' }).as('module')
      cy.get<HTMLAudioElement>('#audio-player').then(($audio) => {
        stubElement($audio[0])
        player.setVolume(0.5)
        player.setAutoLevel(true)
      })
      cy.wait('@module')
      cy.get<HTMLAudioElement>('#audio-player').should('have.prop', 'volume', 0.25)
    })

    it('waits for playback before creating the audio context', () => {
      cy.window().then((win) => {
        cy.spy(win, 'AudioContext').as('AudioContext')
      })
      cy.get<HTMLAudioElement>('#audio-player').then(($audio) => {
        stubElement($audio[0], { paused: true })
        player.setAutoLevel(true)
      })
      cy.get('@AudioContext').should('not.have.been.called')
    })
  })
})
