// Imported only from client modules — omitting "use client" avoids Next TS 71007 on hook option types (not suppressible via eslint-disable).

import { useCallback, useEffect, useRef } from 'react'

export interface UseThrottledAsyncTaskOptions {
  /**
   * Executes the async work. Receives `isCurrent`, which returns true only while the
   * component is still mounted and `resetKey` has not changed since this run started.
   * Return `null` to skip starting an async run (e.g. when preconditions are not met).
   */
  task: (isCurrent: () => boolean) => Promise<void> | null
  /** Delay before running after a trigger so rapid bursts coalesce into one run. */
  quietMs: number
  /** Minimum cooldown after a run finishes before another run starts. */
  cooldownMs: number
  /** Changing this cancels pending timers, ignores in-flight results, and resets cooldown. */
  resetKey: string
  /** Called if `task` rejects while still current. */
  onError?: (error: unknown) => void
  /** Called on unmount or `resetKey` change so callers can clear any auxiliary pending state. */
  onReset?: () => void
}

/**
 * Coalesces rapid triggers into at most one in-flight async run with a post-completion cooldown.
 * Keeps an already-scheduled timer running so continuous event streams still flush once per
 * `cooldownMs`, and guarantees a trailing run if triggers arrive while a run is in flight.
 */
export function useThrottledAsyncTask({
  task,
  quietMs,
  cooldownMs,
  resetKey,
  onError,
  onReset
}: UseThrottledAsyncTaskOptions): () => void {
  const isMountedRef = useRef(true)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inFlightRef = useRef(false)
  const pendingRef = useRef(false)
  const lastFinishedAtRef = useRef(0)
  const generationRef = useRef(0)

  const taskRef = useRef(task)
  taskRef.current = task
  const onErrorRef = useRef(onError)
  onErrorRef.current = onError
  const onResetRef = useRef(onReset)
  onResetRef.current = onReset

  const getNextDelayMs = useCallback(() => {
    if (lastFinishedAtRef.current === 0) return quietMs
    const elapsed = Date.now() - lastFinishedAtRef.current
    const remainingCooldown = Math.max(0, cooldownMs - elapsed)
    return Math.max(quietMs, remainingCooldown)
  }, [cooldownMs, quietMs])

  const scheduleTimerRef = useRef<() => void>(() => {})

  const runPending = useCallback(() => {
    if (inFlightRef.current || !pendingRef.current) return
    pendingRef.current = false

    const generation = generationRef.current
    const isCurrent = () => isMountedRef.current && generationRef.current === generation

    let promise: Promise<void> | null
    try {
      promise = taskRef.current(isCurrent)
    } catch (error) {
      if (isCurrent()) onErrorRef.current?.(error)
      return
    }
    if (!promise) return

    inFlightRef.current = true
    void promise
      .catch((error) => {
        if (!isCurrent()) return
        onErrorRef.current?.(error)
      })
      .finally(() => {
        if (generationRef.current !== generation) return
        inFlightRef.current = false
        lastFinishedAtRef.current = Date.now()
        if (!isMountedRef.current) return
        if (pendingRef.current && !timerRef.current) {
          scheduleTimerRef.current()
        }
      })
  }, [])

  const scheduleTimer = useCallback(() => {
    if (timerRef.current) return
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      runPending()
    }, getNextDelayMs())
  }, [getNextDelayMs, runPending])
  scheduleTimerRef.current = scheduleTimer

  const schedule = useCallback(() => {
    pendingRef.current = true
    if (inFlightRef.current) return
    scheduleTimer()
  }, [scheduleTimer])

  useEffect(() => {
    isMountedRef.current = true
    lastFinishedAtRef.current = 0
    return () => {
      isMountedRef.current = false
      generationRef.current += 1
      if (timerRef.current) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
      pendingRef.current = false
      inFlightRef.current = false
      onResetRef.current?.()
    }
  }, [resetKey])

  return schedule
}
