import PlaybackRateWidget from '@/components/player/PlaybackRateWidget'
import PlayerTrackSlider from '@/components/player/PlayerTrackSlider'
import { getPlayerTrackDisplay, getPlayerTrackScope } from '@/components/player/playerTrackDisplay'
import { usePlayerTrackSeek } from '@/components/player/usePlayerTrackSeek'
import VolumeControl from '@/components/player/VolumeControl'
import { useAudioPlayerHotkeys } from '@/hooks/useAudioPlayerHotkeys'
import type { PlayerHandler } from '@/hooks/usePlayerHandler'
import { addReaderKeydownListener, EREADER_OPEN_ATTRIBUTE } from '@/lib/ereader/ereaderOpen'
import { useEffect, useMemo, useState } from 'react'
import { flushSync } from 'react-dom'

type Spies = Record<
  'playPause' | 'jumpForward' | 'jumpBackward' | 'setVolume' | 'toggleMute' | 'faster' | 'slower' | 'seek' | 'closePlayer' | 'turnPage' | 'readerKey',
  Cypress.Agent<sinon.SinonStub>
>

/** Stands in for the e-reader: the marked overlay and a document listener that closes it on Escape, synchronously. */
function FakeReader({ spies }: { spies: Spies }) {
  const [isOpen, setIsOpen] = useState(true)

  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') flushSync(() => setIsOpen(false))
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') spies.turnPage(event.key)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [isOpen, spies])

  return isOpen ? <div {...{ [EREADER_OPEN_ATTRIBUTE]: true }}>reader</div> : null
}

function Player({ spies }: { spies: Spies }) {
  const handler = useMemo(
    () =>
      ({
        state: { volume: 0.5, settings: { playbackRate: 1, playbackRateIncrementDecrement: 0.1 } },
        controls: {
          playPause: spies.playPause,
          jumpForward: spies.jumpForward,
          jumpBackward: spies.jumpBackward,
          setVolume: spies.setVolume,
          toggleMute: spies.toggleMute,
          incrementPlaybackRate: spies.faster,
          decrementPlaybackRate: spies.slower
        }
      }) as unknown as PlayerHandler,
    [spies]
  )
  useAudioPlayerHotkeys(handler.state, handler.controls, true, spies.closePlayer)

  const trackScope = getPlayerTrackScope('book', false, [], 100, 1000, 1)
  const seek = usePlayerTrackSeek({
    trackScope,
    chapters: [],
    currentTime: 100,
    duration: 1000,
    isLoading: false,
    seek: spies.seek,
    deferTouchSeekToShellGestures: false
  })
  const display = getPlayerTrackDisplay(trackScope, 1000, 100, 0, null, 0, false)

  return (
    <div className="pt-40 [--fs-slider:0.5rem]">
      <PlayerTrackSlider dual={false} sliderLabel="Seek" isLoading={false} isHlsTranscode={false} duration={1000} chapters={[]} display={display} seek={seek} />
      <VolumeControl playerHandler={handler} />
      <PlaybackRateWidget playerHandler={handler} />
    </div>
  )
}

function mountPlayer(readerOpen: boolean) {
  const spies = {} as Spies
  for (const name of ['playPause', 'jumpForward', 'jumpBackward', 'setVolume', 'toggleMute', 'faster', 'slower', 'seek', 'closePlayer', 'turnPage'] as const) {
    spies[name] = cy.stub().as(name)
  }
  // The reader comes first so its listener runs before the player's, the order that removes the marker early
  cy.mount(
    <>
      {readerOpen && <FakeReader spies={spies} />}
      <Player spies={spies} />
    </>
  )
}

function press(code: string, options: { shiftKey?: boolean; selector?: string } = {}) {
  const key = code === 'Space' ? ' ' : code === 'KeyM' ? 'm' : code
  cy.get(options.selector ?? 'body').trigger('keydown', { key, code, shiftKey: options.shiftKey ?? false })
}

/** The reader's key listener under a fullscreen player, which the first Escape collapses. */
function FullscreenOverReader({ spies }: { spies: Spies }) {
  const [isFullscreen, setIsFullscreen] = useState(true)
  // Added after the player's listener, as when a book is opened during playback
  const [readerListens, setReaderListens] = useState(false)
  useEffect(() => setReaderListens(true), [])
  useEffect(() => {
    if (!readerListens) return
    return addReaderKeydownListener((event) => spies.readerKey(event.key))
  }, [readerListens, spies])
  const collapsingSpies = useMemo(
    () => ({ ...spies, closePlayer: (() => flushSync(() => setIsFullscreen(false))) as unknown as Spies['closePlayer'] }),
    [spies]
  )

  return (
    <>
      <Player spies={collapsingSpies} />
      <div {...{ [EREADER_OPEN_ATTRIBUTE]: isFullscreen ? undefined : true }}>reader</div>
    </>
  )
}

const SEEK_SLIDER = '[aria-label="Seek"]'
const VOLUME_BUTTON = 'button[aria-label="Volume"]'
const PLAYBACK_RATE_BUTTON = 'button[aria-label^="Playback Rate"]'
const POPOVER = '[role="dialog"][id$="-popover"]'

describe('useAudioPlayerHotkeys with the e-reader', () => {
  it('seeks and closes the player with arrows and Escape when the reader is closed', () => {
    mountPlayer(false)
    press('ArrowRight')
    press('ArrowLeft')
    press('Escape')
    cy.get('@jumpForward').should('have.been.calledOnce')
    cy.get('@jumpBackward').should('have.been.calledOnce')
    cy.get('@closePlayer').should('have.been.calledOnce')
  })

  it('leaves Left and Right to the open reader', () => {
    mountPlayer(true)
    press('ArrowRight')
    press('ArrowLeft')
    cy.get('@turnPage').should('have.been.calledTwice')
    cy.get('@jumpForward').should('not.have.been.called')
    cy.get('@jumpBackward').should('not.have.been.called')
  })

  it('closes only the reader on the first Escape, and the player on the next', () => {
    mountPlayer(true)
    press('Escape')
    cy.contains('reader').should('not.exist')
    cy.get('@closePlayer').should('not.have.been.called')
    press('Escape')
    cy.get('@closePlayer').should('have.been.calledOnce')
  })

  it('keeps the other player keys while the reader is open', () => {
    mountPlayer(true)
    press('Space')
    press('ArrowUp')
    press('ArrowDown')
    press('KeyM')
    press('ArrowUp', { shiftKey: true })
    press('ArrowDown', { shiftKey: true })
    cy.get('@playPause').should('have.been.calledOnce')
    cy.get('@setVolume').should('have.been.calledTwice')
    cy.get('@toggleMute').should('have.been.calledOnce')
    cy.get('@faster').should('have.been.calledOnce')
    cy.get('@slower').should('have.been.calledOnce')
  })

  it('does not seek from a focused seek bar while the reader is open', () => {
    mountPlayer(true)
    cy.get(SEEK_SLIDER).focus()
    press('ArrowRight', { selector: SEEK_SLIDER })
    press('ArrowLeft', { selector: SEEK_SLIDER })
    cy.get('@turnPage').should('have.been.calledTwice')
    cy.get('@seek').should('not.have.been.called')
    cy.get('@jumpForward').should('not.have.been.called')
  })

  it('does not change volume with Left and Right on the focused volume button while the reader is open', () => {
    mountPlayer(true)
    cy.get(VOLUME_BUTTON).focus()
    press('ArrowRight', { selector: VOLUME_BUTTON })
    press('ArrowLeft', { selector: VOLUME_BUTTON })
    cy.get('@turnPage').should('have.been.calledTwice')
    cy.get('@setVolume').should('not.have.been.called')
    press('ArrowUp', { selector: VOLUME_BUTTON })
    cy.get('@setVolume').should('have.been.calledOnce')
  })

  for (const [name, button] of [
    ['volume', VOLUME_BUTTON],
    ['playback rate', PLAYBACK_RATE_BUTTON]
  ]) {
    it(`closes only the ${name} popover on the first Escape, and the reader on the next`, () => {
      mountPlayer(true)
      // Up on the button changes the value and opens its popover
      press('ArrowUp', { selector: button })
      cy.get(POPOVER).should('be.visible')
      press('Escape', { selector: button })
      cy.get(POPOVER).should('not.exist')
      cy.contains('reader').should('exist')
      press('Escape', { selector: button })
      cy.contains('reader').should('not.exist')
      cy.get('@closePlayer').should('not.have.been.called')
    })
  }

  it('gives Left, Right and Escape to a fullscreen player, not the reader under it', () => {
    const spies = {} as Spies
    for (const name of ['jumpForward', 'jumpBackward', 'readerKey'] as const) {
      spies[name] = cy.stub().as(name)
    }
    cy.mount(<FullscreenOverReader spies={spies} />)

    press('ArrowRight')
    press('ArrowLeft')
    press('Escape')
    cy.get('@jumpForward').should('have.been.calledOnce')
    cy.get('@jumpBackward').should('have.been.calledOnce')
    cy.get('@readerKey').should('not.have.been.called')

    // Out of fullscreen, Escape is the reader's again
    press('Escape')
    cy.get('@readerKey').should('have.been.calledOnceWith', 'Escape')
  })

  it('keeps arrow keys on the seek bar and volume button when the reader is closed', () => {
    mountPlayer(false)
    press('ArrowRight', { selector: SEEK_SLIDER })
    cy.get('@seek').should('have.been.calledOnceWith', 110)
    press('ArrowRight', { selector: VOLUME_BUTTON })
    cy.get('@setVolume').should('have.been.calledOnce')
  })
})
