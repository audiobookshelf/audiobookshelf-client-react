import { isAbsModalOpen } from '@/components/modals/Modal'
import type { PlayerHandlerControls, PlayerHandlerState } from '@/hooks/usePlayerHandler'
import { isEreaderOpen } from '@/lib/ereader/ereaderOpen'
import { useEffect, useRef } from 'react'

/** Volume step for keyboard hotkeys (0-1 range, so 0.05 = 5%). */
export const VOLUME_HOTKEY_STEP = 0.05

const OPEN_COMBOBOX_SELECTOR = '[role="combobox"][aria-expanded="true"]'
const PLAYER_POPOVER_SELECTOR = '[role="dialog"][id$="-popover"]'
/** Keys that belong to the e-reader while it is open. A player feature added on one of them will not run then. */
const EREADER_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'Escape'])

/** Whether a form field or editable content has focus, in this document or the given one. */
export function isInputFocused(doc: Document = document): boolean {
  const el = doc.activeElement
  if (!el) return false
  const tag = el.tagName.toLowerCase()
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true
  if ((el as HTMLElement).isContentEditable) return true
  return false
}

/**
 * Registers keyboard hotkeys for the audio player.
 * Disabled while streaming is off, an input has focus, a modal is open, or a combobox menu is open.
 * While the e-reader is open, Left, Right and Escape are left to the reader.
 */
export function useAudioPlayerHotkeys(state: PlayerHandlerState, controls: PlayerHandlerControls, enabled: boolean, onClose: () => void) {
  const volumeRef = useRef(state.volume)
  volumeRef.current = state.volume

  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!enabled) return

    function shouldIgnoreHotkeys(): boolean {
      return (
        isInputFocused() ||
        isAbsModalOpen() ||
        document.querySelector(OPEN_COMBOBOX_SELECTOR) !== null ||
        document.querySelector(PLAYER_POPOVER_SELECTOR) !== null
      )
    }

    // Read in the capture phase: the reader's own Escape listener can remove it before handleKeyDown runs
    let wasEreaderOpen = false
    function noteEreaderOpen() {
      wasEreaderOpen = isEreaderOpen()
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (shouldIgnoreHotkeys()) return

      const key = e.shiftKey ? `Shift-${e.code}` : e.code

      if (wasEreaderOpen && EREADER_KEYS.has(key)) return

      switch (key) {
        case 'Space':
          controls.playPause()
          break
        case 'ArrowRight':
          controls.jumpForward()
          break
        case 'ArrowLeft':
          controls.jumpBackward()
          break
        case 'ArrowUp':
          controls.setVolume(Math.min(volumeRef.current + VOLUME_HOTKEY_STEP, 1))
          break
        case 'ArrowDown':
          controls.setVolume(Math.max(volumeRef.current - VOLUME_HOTKEY_STEP, 0))
          break
        case 'KeyM':
          controls.toggleMute()
          break
        case 'Shift-ArrowUp':
          controls.incrementPlaybackRate()
          break
        case 'Shift-ArrowDown':
          controls.decrementPlaybackRate()
          break
        case 'Escape':
          onCloseRef.current()
          break
        default:
          return // Don't preventDefault for unhandled keys
      }

      e.preventDefault()
    }

    document.addEventListener('keydown', noteEreaderOpen, true)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', noteEreaderOpen, true)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [enabled, controls])
}
