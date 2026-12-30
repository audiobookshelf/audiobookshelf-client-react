/**
 * FLIP fallback for browsers without View Transitions (Safari < 18, e.g. iPadOS 17).
 * Measures the given elements, runs the update, then animates each element from its old box to its new one.
 */

let running: Animation[] = []
let restoreClip: (() => void) | null = null

function parseDurationMs(value: string, fallback: number): number {
  const v = value.trim()
  const n = parseFloat(v)
  if (!Number.isFinite(n) || n < 0) return fallback
  if (v.endsWith('ms')) return n
  if (v.endsWith('s')) return n * 1000
  return fallback
}

function stopRunning() {
  for (const animation of running) animation.cancel()
  running = []
  restoreClip?.()
  restoreClip = null
}

function measure(selectors: string[]): Map<string, { el: HTMLElement; rect: DOMRect }> {
  const boxes = new Map<string, { el: HTMLElement; rect: DOMRect }>()
  for (const selector of selectors) {
    const el = document.querySelector<HTMLElement>(selector)
    if (el) boxes.set(selector, { el, rect: el.getBoundingClientRect() })
  }
  return boxes
}

/**
 * @param update must change the DOM synchronously (e.g. wrapped in flushSync)
 * @param selectors elements to morph, matched once before and once after the update
 * @param clipSelectors ancestors whose overflow clipping is lifted while animating, so elements can travel outside them
 */
export function flipMorph(update: () => void, selectors: string[], clipSelectors: string[] = []): void {
  // Measure before cancelling so an interrupted morph reverses from where it is on screen.
  const before = measure(selectors)
  stopRunning()
  update()
  const after = measure(selectors)

  const rootStyle = getComputedStyle(document.documentElement)
  const duration = parseDurationMs(rootStyle.getPropertyValue('--player-morph-dur'), 200)
  const easing = rootStyle.getPropertyValue('--player-morph-ease').trim() || 'ease-out'

  const animations: Animation[] = []
  for (const selector of selectors) {
    const from = before.get(selector)?.rect
    const target = after.get(selector)
    if (!from || !target) continue
    const { el, rect: to } = target
    if (!to.width || !to.height || !from.width || !from.height) continue

    const dx = from.left - to.left
    const dy = from.top - to.top
    const sx = from.width / to.width
    const sy = from.height / to.height
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) continue

    animations.push(
      el.animate(
        [
          { transformOrigin: '0 0', transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` },
          { transformOrigin: '0 0', transform: 'none' }
        ],
        { duration, easing }
      )
    )
  }
  if (!animations.length) return

  const restores: (() => void)[] = []
  for (const clipSelector of clipSelectors) {
    document.querySelectorAll<HTMLElement>(clipSelector).forEach((clipEl) => {
      const previous = clipEl.style.overflow
      clipEl.style.overflow = 'visible'
      restores.push(() => {
        clipEl.style.overflow = previous
      })
    })
  }
  restoreClip = () => restores.forEach((restore) => restore())

  running = animations
  Promise.all(animations.map((a) => a.finished))
    .catch(() => {})
    .finally(() => {
      // A newer morph has already cleaned up after this one.
      if (running === animations) stopRunning()
    })
}
