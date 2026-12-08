'use client'

import Btn from '@/components/ui/Btn'
import PageMessage from '@/components/ui/PageMessage'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { useEffect } from 'react'

interface ErrorFallbackProps {
  /** The value passed to an error.tsx boundary. Logged to the console, not shown. */
  error: unknown
  onRetry: () => void
  /** Where the secondary button goes. Omit to show only Retry. */
  backHref?: string
  /** Label for the secondary button. Defaults to "Library". */
  backLabel?: string
  className?: string
}

/**
 * Shared body of the route error boundaries (error.tsx): a message, Retry, and an optional way back.
 * The error is only logged to the console: production hides Server Component error messages from the browser.
 */
export default function ErrorFallback({ error, onRetry, backHref, backLabel, className }: ErrorFallbackProps) {
  const t = useTypeSafeTranslations()

  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <div role="alert" className={className}>
      <PageMessage message={t('MessageSomethingWentWrong')} description={t('MessageErrorLoadingPageDescription')}>
        <Btn onClick={onRetry}>{t('ButtonRetry')}</Btn>
        {backHref ? (
          <Btn to={backHref}>
            {backLabel ?? t('ButtonLibrary')}
          </Btn>
        ) : null}
      </PageMessage>
    </div>
  )
}
