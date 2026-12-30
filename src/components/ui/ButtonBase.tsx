'use client'

import { mergeClasses } from '@/lib/merge-classes'
import Link from 'next/link'
import React from 'react'

interface ButtonBaseProps {
  id?: string
  to?: string
  children: React.ReactNode
  disabled?: boolean
  borderless?: boolean
  size?: 'small' | 'medium' | 'large' | 'auto' | 'custom'
  onClick?: (e: React.MouseEvent<HTMLButtonElement | HTMLAnchorElement>) => void
  onMouseDown?: (e: React.MouseEvent<HTMLButtonElement | HTMLAnchorElement>) => void
  onKeyDown?: (e: React.KeyboardEvent<HTMLButtonElement | HTMLAnchorElement>) => void
  type?: 'button' | 'submit' | 'reset'
  ariaLabel?: string
  className?: string
  ref?: React.Ref<HTMLButtonElement>
  // Allow any additional HTML attributes
  [key: string]: unknown
}

const ButtonBase = ({
  id,
  to,
  children,
  disabled = false,
  borderless = false,
  size = 'medium',
  className = '',
  onClick,
  onMouseDown,
  onKeyDown,
  type = 'button',
  ariaLabel,
  ref,
  ...props
}: ButtonBaseProps) => {
  // Base, hover and disabled styles live in src/assets/buttons.css; caller utilities in className override them.
  const sizeClass = size === 'small' ? 'btn-sm' : size === 'large' ? 'btn-lg' : size === 'auto' ? 'btn-auto' : size === 'custom' ? 'btn-custom' : ''
  const buttonClass = mergeClasses('btn', sizeClass, borderless && 'btn-borderless', className)

  const handleClick = (e: React.MouseEvent<HTMLButtonElement | HTMLAnchorElement>) => {
    if (onClick && !disabled) {
      onClick(e)
    }
  }

  const isDisabled = disabled

  if (to) {
    return (
      <Link
        href={to}
        className={buttonClass}
        onClick={handleClick}
        onMouseDown={onMouseDown}
        onKeyDown={onKeyDown}
        style={{ pointerEvents: isDisabled ? 'none' : 'auto' }}
        tabIndex={isDisabled ? -1 : 0}
        aria-disabled={isDisabled}
        aria-label={ariaLabel}
        {...props}
      >
        {children}
      </Link>
    )
  }

  return (
    <button
      id={id}
      ref={ref}
      type={type}
      disabled={disabled}
      className={buttonClass}
      onClick={handleClick}
      onMouseDown={onMouseDown}
      onKeyDown={onKeyDown}
      aria-label={ariaLabel}
      {...props}
    >
      {children}
    </button>
  )
}

export default ButtonBase
