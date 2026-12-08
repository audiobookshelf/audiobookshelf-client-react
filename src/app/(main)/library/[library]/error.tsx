'use client'

import ErrorFallback from '@/components/app/ErrorFallback'
import { useParams, usePathname } from 'next/navigation'

/**
 * Catches errors from pages inside a library. It renders inside the library layout, so the app bar
 * and side rail stay usable. The back link is hidden on the library home, where Retry is the way back.
 */
export default function LibraryError({ error, retry }: { error: unknown; retry: () => void }) {
  const { library } = useParams<{ library: string }>()
  const pathname = usePathname()
  const libraryHref = `/library/${library}`
  const isLibraryHome = pathname.endsWith(libraryHref)

  return <ErrorFallback error={error} onRetry={retry} backHref={isLibraryHome ? undefined : libraryHref} />
}
