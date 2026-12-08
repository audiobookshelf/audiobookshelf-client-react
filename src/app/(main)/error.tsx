'use client'

import ErrorFallback from '@/components/app/ErrorFallback'

/**
 * Catches errors from settings and account pages and from the library layout's own fetches.
 * It sits inside (main)/layout.tsx, so the providers there (user, libraries, media) stay mounted;
 * only the failed segment is replaced, by a standalone page with no app bar.
 */
export default function MainError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="page-bg-gradient bleed-mx safe-px h-dvh w-full overflow-y-auto pt-16">
      <ErrorFallback error={error} onRetry={retry} backHref="/library" />
    </div>
  )
}
