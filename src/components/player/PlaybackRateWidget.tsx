'use client'

import { PLAYER_OVERLAY_Z_CLASS } from '@/components/player/playerShellClasses'
import ButtonBase from '@/components/ui/ButtonBase'
import { useOverlayHistory } from '@/hooks/useOverlayHistory'
import type { PlayerHandler } from '@/hooks/usePlayerHandler'
import { usePlayerSecondaryPopoverDismiss } from '@/hooks/usePlayerSecondaryPopoverDismiss'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { mergeClasses } from '@/lib/merge-classes'
import { arrow as arrowMw, autoUpdate, flip, offset, shift, useFloating } from '@floating-ui/react-dom'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import IconBtn from '../ui/IconBtn'

interface PlaybackRateWidgetProps {
  playerHandler: PlayerHandler
  onOpenChange?: (open: boolean) => void
  triggerClassName?: string
}

const PRESET_RATES = [0.5, 1, 1.2, 1.5, 2] as const
const MIN_PLAYBACK_RATE = 0.5
const MAX_PLAYBACK_RATE = 10

export default function PlaybackRateWidget({ playerHandler, onOpenChange, triggerClassName }: PlaybackRateWidgetProps) {
  const t = useTypeSafeTranslations()
  const { playbackRate, playbackRateIncrementDecrement } = playerHandler.state.settings
  const { setPlaybackRate, incrementPlaybackRate, decrementPlaybackRate } = playerHandler.controls

  const widgetId = useId()
  const [isOpen, setIsOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const [isPositioned, setIsPositioned] = useState(false)

  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const arrowRef = useRef<HTMLDivElement>(null)

  // Format the playback rate based on increment setting
  const formatRate = useCallback(
    (rate: number): string => {
      if (playbackRateIncrementDecrement === 0.05) return rate.toFixed(2)
      // For a 0.1 step, keep two decimals only when the rate has them (1.25 stays 1.25)
      const numDecimals = String(rate).split('.')[1]?.length || 0
      return rate.toFixed(numDecimals <= 1 ? 1 : 2)
    },
    [playbackRateIncrementDecrement]
  )

  const canDecrement = playbackRate - playbackRateIncrementDecrement >= MIN_PLAYBACK_RATE
  const canIncrement = playbackRate + playbackRateIncrementDecrement <= MAX_PLAYBACK_RATE

  // Ensure component is mounted before rendering popover
  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    onOpenChange?.(isOpen)
  }, [isOpen, onOpenChange])

  usePlayerSecondaryPopoverDismiss(setIsOpen)
  useOverlayHistory(isOpen, () => setIsOpen(false))

  // Floating UI positioning
  const middleware = useMemo(() => [offset(8), shift({ padding: 8 }), flip({ fallbackAxisSideDirection: 'start' }), arrowMw({ element: arrowRef })], [])

  const {
    refs,
    floatingStyles,
    placement: resolvedPlacement,
    middlewareData,
    update
  } = useFloating({
    open: isOpen,
    placement: 'top',
    strategy: 'fixed',
    middleware,
    whileElementsMounted: autoUpdate,
    elements: {
      reference: triggerRef.current
    }
  })

  // Sync popover ref with Floating UI
  useEffect(() => {
    if (popoverRef.current && isOpen) {
      refs.setFloating(popoverRef.current)
      update()
      requestAnimationFrame(() => {
        setIsPositioned(true)
      })
    }
  }, [refs, isOpen, update])

  useEffect(() => {
    if (!isOpen) {
      setIsPositioned(false)
    }
  }, [isOpen])

  // Update reference element when trigger ref is available
  useEffect(() => {
    if (triggerRef.current) {
      refs.setReference(triggerRef.current)
    }
  }, [refs])

  // Close on mousedown outside
  useEffect(() => {
    if (!isOpen) return

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node
      // Don't close if clicking inside the popover or on the trigger
      if (popoverRef.current?.contains(target) || triggerRef.current?.contains(target)) {
        return
      }
      setIsOpen(false)
    }

    // Use mousedown instead of click for more immediate response
    document.addEventListener('mousedown', handleMouseDown)
    return () => document.removeEventListener('mousedown', handleMouseDown)
  }, [isOpen])

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      setIsOpen(false)
    }
    // Capture phase, so an open e-reader under the popover does not get the same Escape
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [isOpen])

  const toggleOpen = () => {
    setIsOpen((prev) => !prev)
  }

  const handlePresetClick = (rate: number) => {
    setPlaybackRate(rate)
    setIsOpen(false)
  }

  const handleIncrement = () => {
    incrementPlaybackRate()
  }

  const handleDecrement = () => {
    decrementPlaybackRate()
  }

  const handlePlaybackRateKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        e.stopPropagation()
        incrementPlaybackRate()
        setIsOpen(true)
        return
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        e.stopPropagation()
        decrementPlaybackRate()
        setIsOpen(true)
      }
    },
    [decrementPlaybackRate, incrementPlaybackRate]
  )

  // Arrow positioning
  const arrowStyles = useMemo<React.CSSProperties>(() => {
    const { x, y } = middlewareData.arrow ?? {}
    const staticSide: Record<string, keyof React.CSSProperties> = {
      top: 'bottom',
      bottom: 'top',
      left: 'right',
      right: 'left'
    }
    return {
      left: x != null ? `${x}px` : '',
      top: y != null ? `${y}px` : '',
      [staticSide[resolvedPlacement.split('-')[0]]]: '-4px'
    } as React.CSSProperties
  }, [middlewareData.arrow, resolvedPlacement])

  const popoverContent = isOpen ? (
    <div
      ref={popoverRef}
      id={`${widgetId}-popover`}
      role="dialog"
      style={{
        ...floatingStyles,
        visibility: isPositioned ? 'visible' : 'hidden'
      }}
      className={mergeClasses('bg-background rounded-lg p-2 shadow-lg', PLAYER_OVERLAY_Z_CLASS)}
    >
      {/* Preset buttons row */}
      <div className="mb-2 flex gap-0">
        {PRESET_RATES.map((rate, index) => (
          <button
            key={rate}
            type="button"
            onClick={() => handlePresetClick(rate)}
            className={mergeClasses(
              'px-3 py-1.5 text-sm font-medium transition-colors',
              'border-border border',
              index === 0 ? 'rounded-l-md' : '',
              index === PRESET_RATES.length - 1 ? 'rounded-r-md' : '',
              playbackRate === rate
                ? 'bg-button-selected-bg text-button-foreground'
                : 'text-button-foreground-muted hover:bg-button-selected-bg hover:text-button-foreground bg-transparent'
            )}
          >
            {rate}x
          </button>
        ))}
      </div>

      {/* Increment/decrement row */}
      <div className="flex items-center gap-2">
        {/* Minus button */}
        <IconBtn disabled={!canDecrement} ariaLabel={t('AriaLabelDecreasePlaybackRate')} onClick={handleDecrement}>
          remove
        </IconBtn>

        {/* Current rate display */}
        <div className="text-foreground flex min-w-[100px] flex-1 items-center justify-center text-3xl font-semibold tabular-nums">
          {formatRate(playbackRate)}x
        </div>

        {/* Plus button */}
        <IconBtn disabled={!canIncrement} ariaLabel={t('AriaLabelIncreasePlaybackRate')} onClick={handleIncrement}>
          add
        </IconBtn>
      </div>

      {/* Arrow */}
      <div ref={arrowRef} style={arrowStyles} className="bg-background absolute h-2 w-2 rotate-45" />
    </div>
  ) : null

  return (
    <>
      {/* toggle widget button showing current playback rate */}
      <ButtonBase
        ref={triggerRef}
        size="custom"
        borderless
        className={mergeClasses('min-w-9 px-0.5 text-sm font-medium tabular-nums sm:min-w-10 sm:px-1 sm:text-base', triggerClassName)}
        onClick={toggleOpen}
        onKeyDown={handlePlaybackRateKeyDown}
        aria-expanded={isOpen}
        aria-controls={`${widgetId}-popover`}
        ariaLabel={t('AriaLabelPlaybackRateWithValue', { 0: formatRate(playbackRate) })}
      >
        {formatRate(playbackRate)}x
      </ButtonBase>

      {/* Popover rendered via portal */}
      {mounted && typeof document !== 'undefined' && createPortal(popoverContent, document.body)}
    </>
  )
}
