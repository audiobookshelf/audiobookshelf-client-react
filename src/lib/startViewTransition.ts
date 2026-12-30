import { flushSync } from 'react-dom'
import { flipMorph } from '@/lib/flipMorph'

type ViewTransitionDocument = Document & {
  startViewTransition?: (callback: () => void) => { finished: Promise<void> }
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export interface MorphFallback {
  /** Elements to FLIP-animate when View Transitions are unsupported */
  selectors: string[]
  /** Ancestors whose overflow clipping is lifted during the fallback animation */
  clipSelectors?: string[]
}

/** Runs a DOM update inside a View Transition when supported (with flushSync for React). */
export function startViewTransition(update: () => void, fallback?: MorphFallback): void {
  if (prefersReducedMotion()) {
    update()
    return
  }

  const startTransition = (document as ViewTransitionDocument).startViewTransition
  if (!startTransition) {
    if (fallback && typeof Element.prototype.animate === 'function') {
      flipMorph(() => flushSync(update), fallback.selectors, fallback.clipSelectors)
    } else {
      update()
    }
    return
  }

  startTransition.call(document, () => {
    flushSync(update)
  })
}
