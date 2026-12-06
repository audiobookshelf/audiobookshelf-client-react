import IconBtn from '@/components/ui/IconBtn'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { mergeClasses } from '@/lib/merge-classes'
import { KeyboardEvent, MouseEvent, ReactNode, useCallback, useId, useMemo, useState } from 'react'

interface CollapsibleSectionProps {
  /** Title displayed in the header */
  title: string
  /** Optional badge content (e.g. text pill) */
  badge?: ReactNode
  /** Optional numerical count (displayed in circular badge) */
  count?: number
  /** Whether the section is initially expanded */
  defaultExpanded?: boolean
  /** Controlled expanded state */
  expanded?: boolean
  /** Callback when expanded state changes */
  onExpandedChange?: (expanded: boolean) => void
  /** If true, the section is always expanded and header is not interactive */
  keepOpen?: boolean
  /** Content to render when expanded */
  children: ReactNode
  /** Additional class names for the container */
  className?: string
  /** Optional actions to display in the header */
  headerActions?: ReactNode
}

/**
 * Reusable collapsible section component.
 *
 * Features:
 * - Accessible expand/collapse with keyboard support (Enter/Space)
 * - ARIA attributes for screen readers
 * - Customizable header with title, badge, and actions
 * - Smooth expand/collapse animation
 * - Can be controlled or uncontrolled
 */
export default function CollapsibleSection({
  title,
  badge,
  count,
  defaultExpanded = false,
  expanded: controlledExpanded,
  onExpandedChange,
  keepOpen = false,
  children,
  className,
  headerActions
}: CollapsibleSectionProps) {
  const id = useId()
  const t = useTypeSafeTranslations()

  // Internal state for uncontrolled mode
  const [internalExpanded, setInternalExpanded] = useState(defaultExpanded)

  // Use controlled value if provided, otherwise internal state
  const isExpanded = keepOpen || (controlledExpanded !== undefined ? controlledExpanded : internalExpanded)

  const handleToggle = useCallback(() => {
    if (keepOpen) return

    const newValue = !isExpanded
    if (controlledExpanded === undefined) {
      setInternalExpanded(newValue)
    }
    onExpandedChange?.(newValue)
  }, [isExpanded, controlledExpanded, onExpandedChange, keepOpen])

  const handleHeaderClick = useCallback(
    (e: MouseEvent) => {
      if (keepOpen) return

      // Prevent toggling if clicking on an interactive element
      const target = e.target as HTMLElement
      if (target.closest('button, a, input, [role="button"]')) {
        return
      }

      handleToggle()
    },
    [keepOpen, handleToggle]
  )

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (keepOpen) return
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        handleToggle()
      }
    },
    [handleToggle, keepOpen]
  )

  const contentId = useMemo(() => `${id}-content`, [id])
  const headerId = useMemo(() => `${id}-header`, [id])

  const headerClasses = useMemo(
    () =>
      mergeClasses(
        'w-full bg-primary py-2 pl-4 pr-2 md:pl-6 md:pr-3 flex items-center',
        'transition-colors duration-150',
        keepOpen ? '' : 'cursor-pointer focus-visible:outline-1 focus-visible:outline-foreground-muted focus-visible:outline-offset-0'
      ),
    [keepOpen]
  )

  const iconClasses = useMemo(
    () =>
      mergeClasses(
        'h-8 w-8 md:h-10 md:w-10 rounded-full flex justify-center items-center',
        'transition-transform duration-100 shrink-0',
        isExpanded ? 'rotate-180' : ''
      ),
    [isExpanded]
  )

  const gridWrapperClasses = useMemo(
    () => mergeClasses('grid transition-[grid-template-rows] duration-100 ease-in-out', isExpanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'),
    [isExpanded]
  )

  const contentClasses = useMemo(
    () => mergeClasses('overflow-hidden transition-opacity duration-100 ease-in-out', isExpanded ? 'opacity-100' : 'opacity-0'),
    [isExpanded]
  )

  const countBadgeClasses = 'h-5 md:h-7 min-w-5 md:min-w-7 px-1.5 md:px-2 rounded-full bg-white/10 flex items-center justify-center shrink-0 whitespace-nowrap'
  const countAriaLabel = count !== undefined ? t('LabelItemsPlural', { count }) : ''

  return (
    <div className={mergeClasses('w-full', className)}>
      {/* Header - clickable to toggle */}
      <div id={headerId} className={headerClasses} onClick={handleHeaderClick}>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1 border-none bg-transparent p-0 text-left text-inherit md:gap-2">
          <div className="flex min-w-0 shrink-0 items-center gap-2">
            <p className="overflow-hidden font-medium text-ellipsis whitespace-nowrap">{title}</p>
            {count !== undefined && (
              <div className={countBadgeClasses} aria-label={countAriaLabel} role="status">
                <span className="font-mono text-sm" aria-hidden="true">
                  {count}
                </span>
              </div>
            )}
            {badge && (
              <div className="flex h-6 items-center justify-center rounded-full bg-white/10 px-2 text-sm" aria-hidden="true">
                {badge}
              </div>
            )}
          </div>
        </div>

        {headerActions && <div className="ml-2 flex shrink-0 items-center gap-1 md:gap-2">{headerActions}</div>}

        {!keepOpen && (
          <IconBtn
            borderless
            size="custom"
            className={mergeClasses(
              iconClasses,
              'focus-visible:outline-foreground-muted cursor-pointer focus-visible:outline-1 focus-visible:outline-offset-0'
            )}
            iconClass="text-2xl md:text-3xl"
            onClick={handleToggle}
            onKeyDown={handleKeyDown}
            aria-expanded={isExpanded}
            aria-controls={contentId}
            ariaLabel={isExpanded ? t('LabelCollapse') : t('LabelExpand')}
          >
            keyboard_arrow_down
          </IconBtn>
        )}
      </div>

      {/* Collapsible content */}
      <div className={gridWrapperClasses} role="region" aria-labelledby={headerId} id={contentId} inert={!keepOpen && !isExpanded ? true : undefined}>
        <div className={contentClasses}>{children}</div>
      </div>
    </div>
  )
}
