'use client'

import { useModalRef } from '@/contexts/ModalContext'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { mergeClasses } from '@/lib/merge-classes'
import { type Placement, autoUpdate, flip, offset, shift, useFloating } from '@floating-ui/react-dom'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Tooltip from './Tooltip'

interface ContextMenuSubitem<T = string> {
  text: string
  action: string
  data?: Record<string, T>
}

export interface ContextMenuItem<T = string> {
  text: string
  action: string
  disabled?: boolean
  tooltip?: string
  subitems?: ContextMenuSubitem<T>[]
}

interface ContextMenuProps<T = string> {
  items: ContextMenuItem<T>[]
  isOpen: boolean
  menuWidth?: number
  menuAlign?: 'right' | 'left'
  autoWidth?: boolean
  className?: string
  ref: React.RefObject<HTMLDivElement | null>
  menuId: string
  // Keyboard navigation props
  focusedIndex?: number
  focusedSubIndex?: number
  openSubmenuIndex?: number | null
  onOpenSubmenu?: (index: number) => void
  onCloseSubmenu?: () => void
  onItemClick?: (action: string, data?: Record<string, T>) => void
  onSubItemClick?: (action: string, data?: Record<string, T>) => void
  // Portal props
  usePortal?: boolean
  triggerRef?: React.RefObject<HTMLElement>
}

/**
 * A context menu component that displays a list of items with associated actions and subitems.
 * The menu can be aligned to the right or left and supports keyboard navigation.
 */
export default function ContextMenu<T = string>({
  items,
  isOpen,
  menuWidth = 96,
  menuAlign = 'right',
  autoWidth = false,
  className,
  ref,
  menuId,
  focusedIndex = -1,
  focusedSubIndex = -1,
  openSubmenuIndex: openSubmenuIndex = null,
  onOpenSubmenu,
  onCloseSubmenu,
  onItemClick,
  onSubItemClick,
  usePortal: usePortalProp = false,
  triggerRef
}: ContextMenuProps<T>) {
  const t = useTypeSafeTranslations()
  const modalRef = useModalRef()
  const portalContainerRef = modalRef || undefined

  // Use portal if it is explicitly enabled or if the modalRef is not null
  // For the portal to work, triggerRef must be provided
  const usePortal: boolean = (usePortalProp || modalRef !== null) && triggerRef !== undefined

  // Map menuAlign to floating-ui placement
  // 'left' means align left edge -> 'bottom-start', 'right' means align right edge -> 'bottom-end'
  const placement: Placement = useMemo(() => {
    return menuAlign === 'right' ? 'bottom-end' : 'bottom-start'
  }, [menuAlign])

  // Floating-ui positioning middleware
  const middleware = useMemo(
    () => [
      offset(4), // 4px gap between trigger and menu
      shift({ padding: 8 }), // Keep menu within viewport with 8px padding
      flip({ fallbackAxisSideDirection: 'start' }) // Flip to opposite side if no space
    ],
    []
  )

  // Floating-ui positioning hook
  const { refs, floatingStyles, elements, update, x, y } = useFloating({
    open: usePortal && isOpen,
    placement,
    strategy: 'absolute',
    middleware
  })

  // Auto-update position when menu is open and using portal
  useEffect(() => {
    if (usePortal && isOpen && elements.reference && elements.floating) {
      const cleanup = autoUpdate(elements.reference, elements.floating, update)
      return cleanup
    }
  }, [usePortal, isOpen, elements.reference, elements.floating, update])

  // Merge forwarded ref with floating-ui ref
  const setFloatingRef = useCallback(
    (node: HTMLDivElement | null) => {
      refs.setFloating(node)
      if (ref && 'current' in ref) {
        ref.current = node
      }
    },
    [refs, ref]
  )

  // Set reference element when using portal - ensure it's set before menu opens
  useEffect(() => {
    if (usePortal && triggerRef?.current) {
      refs.setReference(triggerRef.current)
    } else if (!usePortal) {
      refs.setReference(null)
    }
  }, [usePortal, triggerRef, refs, isOpen])

  // Track whether we're hovering over an open submenu
  const [isOverSubmenu, setIsOverSubmenu] = useState(false)
  // Track which parent index we're hovering over
  const [isOverParentIndex, setIsOverParentIndex] = useState(-1)
  // Track whether the submenu is open on the left or right side of the parent
  const [openSubmenuLeft, setOpenSubmenuLeft] = useState(false)
  const submenuWidth = useMemo(() => (autoWidth ? undefined : menuWidth), [autoWidth, menuWidth])
  // Track the actual width of the menu
  const [menuActualWidth, setMenuActualWidth] = useState(menuWidth)

  // Track which submenu index is pending closure after mouse leave
  const pendingCloseRef = useRef<number | null>(null)

  const handleMouseoverSubmenu = useCallback(() => {
    setIsOverSubmenu(true)
  }, [])

  const handleMouseleaveSubmenu = useCallback(() => {
    setIsOverSubmenu(false)
    // Mark for potential closure when leaving submenu
    pendingCloseRef.current = openSubmenuIndex
  }, [openSubmenuIndex])

  const handleMouseoverParent = useCallback(
    (index: number) => {
      setIsOverParentIndex(index)
      onOpenSubmenu?.(index)
    },
    [onOpenSubmenu]
  )

  useLayoutEffect(() => {
    if (pendingCloseRef.current !== null) {
      // Only close the submenu if:
      // 1. The pending index matches the currently open submenu
      // 2. The user is not hovering over the submenu
      // 3. The user is not hovering over the parent menu item
      if (openSubmenuIndex === pendingCloseRef.current && !isOverSubmenu && isOverParentIndex !== openSubmenuIndex) {
        onCloseSubmenu?.()
      }
      pendingCloseRef.current = null
    }
  }, [openSubmenuIndex, onCloseSubmenu, isOverSubmenu, isOverParentIndex])

  const handleMouseleaveParent = useCallback((index: number) => {
    setIsOverParentIndex(-1)
    // When leaving a submenu parent, mark the submenu for potential closure
    pendingCloseRef.current = index
  }, [])

  const handleToggleSubmenu = useCallback(
    (e: React.MouseEvent, index: number) => {
      e.preventDefault()
      e.stopPropagation()
      if (openSubmenuIndex === index) {
        onCloseSubmenu?.()
      } else {
        onOpenSubmenu?.(index)
      }
    },
    [onOpenSubmenu, onCloseSubmenu, openSubmenuIndex]
  )

  useLayoutEffect(() => {
    if (!isOpen || !ref.current) return
    const boundingRect = ref.current.getBoundingClientRect()
    const actualWidth = autoWidth ? boundingRect.width : menuWidth
    setMenuActualWidth(actualWidth)

    // Submenu width isn't known until it opens (autoWidth tools items can be wider than the parent menu)
    const submenuEl = ref.current.querySelector<HTMLElement>('[role="menu"]')
    if (submenuEl) {
      if (submenuEl.getBoundingClientRect().right > window.innerWidth - 4) setOpenSubmenuLeft(true)
      return
    }

    setOpenSubmenuLeft(window.innerWidth - boundingRect.right < (submenuWidth || actualWidth) + 5)
    // x/y: floating-ui resolves position asynchronously; remeasure after the menu leaves 0,0
  }, [isOpen, openSubmenuIndex, menuWidth, autoWidth, submenuWidth, ref, x, y])

  const menuItems = items.map((item, index) =>
    item.subitems ? (
      <div key={index}>
        <button
          cy-id="parent-item"
          role="menuitem"
          aria-haspopup="true"
          aria-expanded={openSubmenuIndex === index}
          aria-label={t('AriaSubmenu', { name: item.text })}
          id={`${menuId}-item-${index}`}
          className={mergeClasses(
            'hover:bg-foreground/5 text-foreground flex w-full cursor-default items-center justify-between gap-2 px-2 py-1.5 text-xs',
            openSubmenuIndex === index ? 'bg-foreground/5' : '',
            focusedIndex === index && focusedSubIndex === -1 ? 'bg-foreground/10' : ''
          )}
          onMouseOver={() => handleMouseoverParent(index)}
          onMouseLeave={() => handleMouseleaveParent(index)}
          onClick={(e) => handleToggleSubmenu(e, index)}
          onMouseDown={(e) => e.preventDefault()}
          tabIndex={-1}
        >
          <p className={mergeClasses(autoWidth && 'whitespace-nowrap')}>{item.text}</p>
          <span className="material-symbols shrink-0 text-sm leading-none" aria-hidden>
            arrow_right
          </span>
        </button>
        {openSubmenuIndex === index && (
          <div
            cy-id={`submenu-${index}`}
            role="menu"
            aria-label={t('AriaSubmenu', { name: item.text })}
            onMouseOver={handleMouseoverSubmenu}
            onMouseLeave={handleMouseleaveSubmenu}
            className={mergeClasses(
              'bg-bg border-black-200 absolute z-50 -ms-px border py-1 shadow-lg',
              openSubmenuLeft ? 'rounded-s-md' : 'rounded-e-md',
              'rounded-b-md',
              autoWidth ? 'inline-flex flex-col whitespace-nowrap' : ''
            )}
            style={{
              // Pin to the parent edge so a wide submenu can't extend past the side it opened on
              ...(openSubmenuLeft ? { right: 'calc(100% - 1px)', left: 'auto' } : { left: `${menuActualWidth - 0.5}px` }),
              top: `${index * 28}px`, // index * (text-xs line-height + py-1.5)
              ...(autoWidth ? { minWidth: `${menuWidth}px` } : { width: `${submenuWidth}px` })
            }}
          >
            {item.subitems.length > 0 ? (
              item.subitems.map((subitem, subitemIndex) => (
                <button
                  cy-id="action-subitem"
                  key={`subitem-${subitemIndex}`}
                  role="menuitem"
                  aria-label={subitem.text}
                  id={`${menuId}-subitem-${index}-${subitemIndex}`}
                  className={mergeClasses(
                    'hover:bg-foreground/5 text-foreground flex w-full cursor-pointer items-center px-2 py-1.5 text-xs',
                    focusedSubIndex === subitemIndex && focusedSubIndex !== -1 ? 'bg-foreground/10' : ''
                  )}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.stopPropagation()
                    onSubItemClick?.(subitem.action, subitem.data)
                  }}
                  tabIndex={-1}
                >
                  <p className={mergeClasses(autoWidth && 'whitespace-nowrap')}>{subitem.text}</p>
                </button>
              ))
            ) : (
              <button
                cy-id="no-items-subitem"
                role="menuitem"
                aria-label={t('LabelNoItems')}
                id={`${menuId}-subitem-${index}-no-items`}
                className="text-disabled flex w-full cursor-default items-center px-2 py-1.5 text-xs"
                disabled
                tabIndex={-1}
              >
                <p>{t('LabelNoItems')}</p>
              </button>
            )}
          </div>
        )}
      </div>
    ) : (
      (() => {
        const button = (
          <button
            cy-id="action-item"
            key={item.tooltip ? undefined : index}
            role="menuitem"
            aria-label={item.text}
            id={`${menuId}-item-${index}`}
            disabled={item.disabled}
            className={mergeClasses(
              'flex w-full items-center px-2 py-1.5 text-xs',
              item.disabled ? 'text-disabled cursor-default' : 'hover:bg-foreground/5 text-foreground cursor-pointer',
              !item.disabled && focusedIndex === index && focusedSubIndex === -1 ? 'bg-foreground/10' : ''
            )}
            onClick={(e) => {
              e.stopPropagation()
              if (item.disabled) return
              onItemClick?.(item.action)
            }}
            onMouseDown={(e) => e.preventDefault()}
            tabIndex={-1}
          >
            <p className={mergeClasses('text-left', autoWidth && 'whitespace-nowrap')}>{item.text}</p>
          </button>
        )
        return item.tooltip ? (
          <Tooltip key={index} text={item.tooltip} position="left" className="w-full">
            {button}
          </Tooltip>
        ) : (
          button
        )
      })()
    )
  )

  const menuContent = isOpen ? (
    <div
      cy-id="menu"
      ref={usePortal ? setFloatingRef : ref}
      id={menuId}
      role="menu"
      aria-label={t('LabelContextMenu')}
      className={mergeClasses(
        'bg-bg border-black-200 absolute z-10 rounded-md border py-1 shadow-lg focus:outline-hidden sm:text-sm',
        !usePortal && 'mt-1',
        !usePortal && (menuAlign === 'right' ? 'inset-e-0' : 'inset-s-0'),
        autoWidth ? 'inline-flex flex-col whitespace-nowrap' : '',
        className
      )}
      onClick={(e) => e.stopPropagation()}
      style={{
        ...(autoWidth && !usePortal ? { minWidth: `${menuWidth}px` } : {}),
        ...(!usePortal && !autoWidth ? { width: `${menuWidth}px` } : {}),
        ...(usePortal
          ? {
              ...floatingStyles,
              zIndex: 9999,
              ...(autoWidth ? {} : { width: `${menuWidth}px` })
            }
          : {})
      }}
    >
      {menuItems}
    </div>
  ) : null

  if (!isOpen) {
    return null
  }

  if (usePortal && typeof document !== 'undefined') {
    const portalTarget = portalContainerRef?.current || document.body
    return createPortal(menuContent, portalTarget)
  }

  return menuContent
}
