'use client'

import { useLibraryItemModal } from '@/components/modals/LibraryItemModal'
import LoadingIndicator from '@/components/ui/LoadingIndicator'
import CoverEdit from '@/components/widgets/CoverEdit'

/** Cover editor panel; fills a parent with a fixed height (e.g. SectionedModalBody). */
export function CoverEditModalBody() {
  const { resolvedItem, fetchPending } = useLibraryItemModal()
  const showLoading = fetchPending && !resolvedItem

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden rounded-lg">
      {showLoading ? (
        <div className="flex flex-1 items-center justify-center">
          <LoadingIndicator variant="inline" />
        </div>
      ) : resolvedItem ? (
        <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
          <CoverEdit libraryItem={resolvedItem} />
        </div>
      ) : null}
    </div>
  )
}
