/** Set on the e-reader overlay root while the reader has the keys: it is open and not covered by the fullscreen player. */
export const EREADER_OPEN_ATTRIBUTE = 'data-ereader-open'

export function isEreaderOpen(): boolean {
  return document.querySelector(`[${EREADER_OPEN_ATTRIBUTE}]`) !== null
}

/** Left/Right turn pages while the reader is open, so player controls must leave them alone. */
export function isEreaderPageKey(key: string): boolean {
  return (key === 'ArrowLeft' || key === 'ArrowRight') && isEreaderOpen()
}

/** Adds the reader's key handler to the main document. It is skipped for keys pressed while the reader does not have them. */
export function addReaderKeydownListener(handler: (event: KeyboardEvent) => void): () => void {
  // Read in the capture phase: the player's Escape can leave fullscreen before the handler runs
  let wasEreaderOpen = false
  const noteEreaderOpen = () => {
    wasEreaderOpen = isEreaderOpen()
  }
  const handleKeydown = (event: KeyboardEvent) => {
    if (wasEreaderOpen) handler(event)
  }

  document.addEventListener('keydown', noteEreaderOpen, true)
  document.addEventListener('keydown', handleKeydown)
  return () => {
    document.removeEventListener('keydown', noteEreaderOpen, true)
    document.removeEventListener('keydown', handleKeydown)
  }
}
