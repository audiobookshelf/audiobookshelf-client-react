'use client'

import ErrorFallback from '@/components/app/ErrorFallback'

/**
 * Catches errors thrown by the route group layouts, chiefly (main)/layout.tsx when the server is
 * restarting or unreachable. It renders inside the root layout only, so no user, library or app bar
 * context is available here; the page stands alone, like the (blank) layout.
 */
export default function RootError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="page-bg-gradient bleed-mx safe-px h-dvh w-full overflow-y-auto pt-16">
      <ErrorFallback error={error} onRetry={retry} backHref="/library" />
    </div>
  )
}
