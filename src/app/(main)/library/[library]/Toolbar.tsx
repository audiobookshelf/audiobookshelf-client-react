'use client'

import ContextMenuDropdown from '@/components/ui/ContextMenuDropdown'
import { useBookshelfSelection } from '@/contexts/BookshelfSelectionContext'
import { useLibrary } from '@/contexts/LibraryContext'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { isLibraryIssuesPage } from '@/hooks/useLibraryRouteGuard'
import { usePathname, useSearchParams } from 'next/navigation'

// Pages that should show item count and toolbar extras
const BOOKSHELF_PAGE_PATTERNS = ['/items', '/issues', '/series', '/collections', '/playlists', '/authors']

export default function Toolbar() {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const {
    library,
    itemCount,
    itemCountSupplement,
    detailToolbarTitle,
    contextMenuItems,
    onContextMenuAction,
    toolbarExtras,
    filterBy,
    seriesFilterBy,
    isMatchingAllAuthors
  } = useLibrary()
  const { isSelectionMode } = useBookshelfSelection()
  const t = useTypeSafeTranslations()

  const isIssuesPage = isLibraryIssuesPage(pathname)
  const isSearchPage = pathname.endsWith('/search')
  const searchQuery = searchParams.get('q')?.trim() ?? ''

  // Check if we're on any bookshelf-like page (or a single collection, which syncs the same summary fields)
  const isBookshelfPage = BOOKSHELF_PAGE_PATTERNS.some((pattern) => pathname.endsWith(pattern))
  const isCollectionDetailPage = pathname.includes('/collection/')
  const isPlaylistDetailPage = pathname.includes('/playlist/')
  const isNarratorsPage = pathname.endsWith('/narrators')

  const isAuthorsPage = pathname.endsWith('/authors')
  const isSeriesPage = pathname.endsWith('/series')
  const activeFilter = isSeriesPage ? seriesFilterBy : filterBy
  const isBookshelfEmpty = itemCount === 0 && activeFilter === 'all'

  const isSeriesDetailPage = Boolean(detailToolbarTitle)

  // The count with its item name, based on the current page and library type
  const count = itemCount ?? 0
  let countLabel = String(count)
  if (isSeriesPage) {
    countLabel = t('LabelXSeries', { count })
  } else if (pathname.endsWith('/collections')) {
    countLabel = t('LabelXCollections', { count })
  } else if (pathname.endsWith('/playlists')) {
    countLabel = t('LabelXPlaylists', { count })
  } else if (pathname.endsWith('/authors')) {
    countLabel = t('LabelXAuthors', { count })
  } else if (isNarratorsPage) {
    countLabel = t('LabelXNarrators', { count })
  } else if (pathname.endsWith('/items') || isIssuesPage || isCollectionDetailPage || isPlaylistDetailPage) {
    if (library?.mediaType === 'podcast') {
      countLabel = isPlaylistDetailPage ? t('LabelXEpisodes', { count }) : t('LabelXPodcasts', { count })
    } else if (library?.mediaType === 'book') {
      countLabel = t('LabelXBooks', { count })
    }
  }

  const handleAction = (action: string) => {
    onContextMenuAction?.(action)
  }

  const showBookshelfSummary =
    !isSearchPage && (isBookshelfPage || isCollectionDetailPage || isPlaylistDetailPage || isNarratorsPage) && itemCount !== null && !isSeriesDetailPage
  const showSeriesDetailSummary = !isSearchPage && isSeriesDetailPage && itemCount !== null
  const showSearchSummary = isSearchPage && searchQuery
  // Wait for itemCount so the mobile count badge is present before flex filter/sort measure their widths
  const showToolbarExtras = isBookshelfPage && itemCount !== null && !isBookshelfEmpty && !isSeriesDetailPage && !isSearchPage && !isSelectionMode
  const showContextMenu = contextMenuItems.length > 0 && (!isBookshelfEmpty || isSeriesDetailPage) && !isSearchPage && !isSelectionMode

  return (
    <div className="bg-bg box-shadow-toolbar relative z-40 h-10 w-full" cy-id="library-toolbar">
      <div className="safe-px-4 flex h-full w-full items-center justify-between">
        {showSearchSummary && (
          <>
            <div className="grow" />
            <p className="text-foreground text-base">{t('MessageSearchResultsForQuery', { 0: searchQuery })}</p>
            <div className="grow" />
          </>
        )}

        {showBookshelfSummary && (
          <>
            <p className="text-foreground hidden text-base md:block">
              <span>{countLabel}</span>
              {itemCountSupplement ? <span className="text-foreground-muted">{itemCountSupplement}</span> : null}
            </p>
            <div
              className="bg-foreground/10 flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full px-1.5 font-mono text-sm md:hidden"
              aria-label={countLabel}
              title={countLabel}
            >
              {itemCount}
            </div>
          </>
        )}

        {showSeriesDetailSummary && (
          <>
            <div className="hidden min-w-0 flex-1 md:block">
              <p className="text-foreground truncate text-base" title={detailToolbarTitle ?? ''}>
                <span>{detailToolbarTitle}</span>
                <span className="text-foreground-muted"> {itemCount ? `(${itemCount})` : ''}</span>
              </p>
            </div>
            <div
              className="bg-foreground/10 flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full px-1.5 font-mono text-sm md:hidden"
              aria-label={`${detailToolbarTitle} (${itemCount})`}
              title={`${detailToolbarTitle} (${itemCount})`}
            >
              {itemCount}
            </div>
          </>
        )}

        {!showSearchSummary && <div className={showToolbarExtras ? 'hidden grow md:block' : 'grow'} />}

        {showToolbarExtras && (
          <div className="ms-1.5 flex min-w-0 flex-1 items-center justify-end gap-1.5 md:ms-0 md:me-2 md:flex-none md:gap-4">{toolbarExtras}</div>
        )}

        {showContextMenu && (
          <ContextMenuDropdown
            items={contextMenuItems}
            borderless
            usePortal
            size="small"
            autoWidth
            processing={isAuthorsPage && isMatchingAllAuthors}
            onAction={(args) => handleAction(args.action)}
          />
        )}
      </div>
    </div>
  )
}
