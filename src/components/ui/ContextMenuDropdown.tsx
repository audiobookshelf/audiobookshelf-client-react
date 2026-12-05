'use client'

import LoadingSpinner from '@/components/widgets/LoadingSpinner'
import { useClickOutside } from '@/hooks/useClickOutside'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { mergeClasses } from '@/lib/merge-classes'
import { useCallback, useId, useRef, useState } from 'react'
import ContextMenu, { ContextMenuItem } from './ContextMenu'
import IconBtn from './IconBtn'

export interface ContextMenuDropdownSubitem<T = string> {
  text: string
  action: string
  data?: Record<string, T>
}

export interface ContextMenuDropdownItem<T = string> {
  text: string
  action: string
  disabled?: boolean
  tooltip?: string
  subitems?: ContextMenuDropdownSubitem<T>[]
}

interface ContextMenuDropdownProps<T = string> {
  items?: ContextMenuDropdownItem<T>[]
  iconClass?: string
  menuWidth?: number
  processing?: boolean
  isOpen?: boolean
  onAction?: (params: { action: string; data?: Record<string, T> }) => void
  onOpenChange?: (isOpen: boolean) => void
  menuAlign?: 'right' | 'left'
  autoWidth?: boolean
  disabled?: boolean
  size?: 'small' | 'medium' | 'large'
  borderless?: boolean
  className?: string
  usePortal?: boolean
  /** Extra click targets that should not close the menu (e.g. sibling overlay buttons on a media card). */
  isAdditionalInside?: (target: Node) => boolean
}

/**
 * A dropdown menu component that displays a list of items with associated actions and subitems.
 * The menu is displayed below the button when the button is clicked.
 * The menu can be aligned to the right or left of the button.
 */
export default function ContextMenuDropdown<T = string>({
  items = [],
  iconClass = '',
  menuWidth = 96,
  processing = false,
  isOpen: isOpenProp,
  onAction,
  onOpenChange,
  menuAlign = 'right',
  autoWidth = false,
  disabled = false,
  size = 'medium',
  borderless = false,
  className,
  usePortal = false,
  isAdditionalInside
}: ContextMenuDropdownProps<T>) {
  const t = useTypeSafeTranslations()
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false)
  const isControlled = isOpenProp !== undefined
  const showMenu = isControlled ? isOpenProp : uncontrolledOpen
  const menuWrapperRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const [openSubmenuIndex, setOpenSubmenuIndex] = useState<number | null>(null)
  const [focusedIndex, setFocusedIndex] = useState(-1)
  const [focusedSubIndex, setFocusedSubIndex] = useState(-1)

  // Generate unique ID for this dropdown instance
  const dropdownId = useId()

  const setMenuOpen = useCallback(
    (isOpen: boolean) => {
      if (!isControlled) {
        setUncontrolledOpen(isOpen)
      }
      onOpenChange?.(isOpen)
    },
    [isControlled, onOpenChange]
  )

  // Helper functions to manage menu state
  const openMenu = (index: number = 0) => {
    setMenuOpen(true)
    setFocusedIndex(index)
    setFocusedSubIndex(-1)
    setOpenSubmenuIndex(null)
  }

  // Keep useCallback for closeMenu since it's used in useClickOutside hook dependency
  const closeMenu = useCallback(() => {
    setMenuOpen(false)
    setFocusedIndex(-1)
    setFocusedSubIndex(-1)
    setOpenSubmenuIndex(null)
  }, [setMenuOpen])

  // Handle click outside to close menu
  useClickOutside(menuWrapperRef, buttonRef, closeMenu, true, isAdditionalInside)

  const openSubMenu = (index: number) => {
    const currentItem = items[index]
    setOpenSubmenuIndex(index)
    // Only set focusedSubIndex to 0 if there are actual subitems
    if (currentItem?.subitems && currentItem.subitems.length > 0) {
      setFocusedSubIndex(0)
    } else {
      setFocusedSubIndex(-1)
    }
  }

  const closeSubMenu = () => {
    setOpenSubmenuIndex(null)
    setFocusedSubIndex(-1)
  }

  const toggleMenu = () => {
    if (disabled) return
    if (showMenu) {
      closeMenu()
    } else {
      openMenu()
    }
  }

  const handleAction = (action: string, data?: Record<string, T>) => {
    if (disabled) return
    closeMenu()
    onAction?.({ action, data })
  }

  const toggleSubmenu = (index: number) => {
    if (openSubmenuIndex === index) {
      closeSubMenu()
    } else {
      openSubMenu(index)
    }
  }

  const handleItemClick = (action: string) => {
    handleAction(action)
  }

  const handleSubItemClick = (action: string, data?: Record<string, T>) => {
    handleAction(action, data)
  }

  // Keyboard navigation handlers
  const handleVerticalNavigation = (direction: 'up' | 'down') => {
    if (direction === 'down') {
      if (!showMenu) {
        openMenu()
      } else if (focusedSubIndex !== -1 && openSubmenuIndex !== null) {
        const currentItem = items[openSubmenuIndex]
        if (currentItem?.subitems && currentItem.subitems.length > 0) {
          setFocusedSubIndex((prev) => (prev < currentItem.subitems!.length - 1 ? prev + 1 : prev))
        }
      } else {
        closeSubMenu()
        setFocusedIndex((prev) => (prev < items.length - 1 ? prev + 1 : prev))
      }
    } else {
      if (!showMenu) {
        openMenu(items.length - 1)
      } else if (focusedSubIndex !== -1 && openSubmenuIndex !== null) {
        const currentItem = items[openSubmenuIndex]
        if (currentItem?.subitems && currentItem.subitems.length > 0) {
          setFocusedSubIndex((prev) => (prev > 0 ? prev - 1 : prev))
        }
      } else {
        closeSubMenu()
        setFocusedIndex((prev) => (prev > 0 ? prev - 1 : prev))
      }
    }
  }

  const handleHorizontalNavigation = (direction: 'left' | 'right') => {
    if (direction === 'right') {
      if (showMenu && focusedSubIndex === -1 && focusedIndex >= 0) {
        const currentItem = items[focusedIndex]
        if (currentItem?.subitems) {
          openSubMenu(focusedIndex)
        }
      }
    } else {
      if (showMenu) {
        closeSubMenu()
      }
    }
  }

  const handleEnterSpace = () => {
    if (!showMenu) {
      openMenu()
    } else if (focusedSubIndex !== -1 && focusedSubIndex >= 0 && openSubmenuIndex !== null) {
      const currentItem = items[openSubmenuIndex]
      if (currentItem?.subitems && currentItem.subitems.length > 0) {
        const subitem = currentItem.subitems[focusedSubIndex]
        if (subitem) {
          handleAction(subitem.action, subitem.data)
        }
      }
    } else if (focusedIndex >= 0 && focusedIndex < items.length) {
      const currentItem = items[focusedIndex]
      if (currentItem?.disabled) return
      if (currentItem?.subitems) {
        toggleSubmenu(focusedIndex)
      } else {
        handleAction(currentItem.action)
      }
    }
  }

  const handleHomeEnd = (key: 'home' | 'end') => {
    if (showMenu) {
      if (key === 'home') {
        if (focusedSubIndex !== -1) {
          setFocusedSubIndex(0)
        } else {
          closeSubMenu()
          setFocusedIndex(0)
        }
      } else {
        if (focusedSubIndex !== -1 && openSubmenuIndex !== null) {
          const currentItem = items[openSubmenuIndex]
          if (currentItem?.subitems && currentItem.subitems.length > 0) {
            setFocusedSubIndex(currentItem.subitems.length - 1)
          }
        } else {
          closeSubMenu()
          setFocusedIndex(items.length - 1)
        }
      }
    }
  }

  const handleTab = () => {
    if (showMenu) {
      closeMenu()
    }
  }

  const handleEscape = () => {
    if (openSubmenuIndex !== null) {
      closeSubMenu()
    } else {
      closeMenu()
      buttonRef.current?.focus()
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement | HTMLAnchorElement>) => {
    if (disabled) return

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        handleVerticalNavigation('down')
        break

      case 'ArrowUp':
        e.preventDefault()
        handleVerticalNavigation('up')
        break

      case 'ArrowRight':
        e.preventDefault()
        handleHorizontalNavigation('right')
        break

      case 'ArrowLeft':
        e.preventDefault()
        handleHorizontalNavigation('left')
        break

      case 'Enter':
      case ' ':
        e.preventDefault()
        handleEnterSpace()
        break

      case 'Escape':
        e.preventDefault()
        handleEscape()
        break

      case 'Home':
        e.preventDefault()
        handleHomeEnd('home')
        break

      case 'End':
        e.preventDefault()
        handleHomeEnd('end')
        break

      case 'Tab':
        handleTab()
        break
    }
  }

  const handleButtonClick = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    toggleMenu()
  }

  // Convert items to the format expected by ContextMenu
  const contextMenuItems: ContextMenuItem<T>[] = items.map((item) => ({
    text: item.text,
    action: item.action,
    disabled: item.disabled,
    tooltip: item.tooltip,
    subitems: item.subitems?.map((subitem) => ({
      text: subitem.text,
      action: subitem.action,
      data: subitem.data as Record<string, T>
    }))
  }))

  const buttonClass = mergeClasses(size === 'small' ? 'w-9' : size === 'large' ? 'w-11' : 'w-10', className)

  return (
    <div cy-id="wrapper" className="relative">
      {!processing ? (
        <IconBtn
          ref={buttonRef}
          size={size}
          borderless={borderless}
          iconClass={iconClass}
          disabled={disabled}
          className={buttonClass}
          ariaLabel={t('LabelMoreOptions')}
          aria-haspopup="true"
          aria-expanded={showMenu}
          aria-controls={dropdownId}
          aria-activedescendant={
            focusedSubIndex !== -1 && focusedSubIndex >= 0 && openSubmenuIndex !== null
              ? `${dropdownId}-subitem-${openSubmenuIndex}-${focusedSubIndex}`
              : focusedIndex >= 0
                ? `${dropdownId}-item-${focusedIndex}`
                : undefined
          }
          onClick={handleButtonClick}
          onKeyDown={handleKeyDown}
        >
          more_vert
        </IconBtn>
      ) : (
        <div className="flex h-full w-full items-center justify-center">
          <LoadingSpinner />
        </div>
      )}

      <ContextMenu
        ref={menuWrapperRef}
        menuId={dropdownId}
        items={contextMenuItems}
        isOpen={showMenu}
        menuWidth={menuWidth}
        menuAlign={menuAlign}
        autoWidth={autoWidth}
        focusedIndex={focusedIndex}
        focusedSubIndex={focusedSubIndex}
        openSubmenuIndex={openSubmenuIndex}
        onOpenSubmenu={(index) => {
          setOpenSubmenuIndex(index)
        }}
        onCloseSubmenu={() => setOpenSubmenuIndex(null)}
        onItemClick={handleItemClick}
        onSubItemClick={handleSubItemClick}
        usePortal={usePortal}
        triggerRef={buttonRef as React.RefObject<HTMLElement>}
      />
    </div>
  )
}
