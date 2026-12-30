import { getData } from '@/lib/api'
import { getLibraryItemOrNotFound } from '@/lib/notFound'
import { notFound } from 'next/navigation'
import { LegacySearchParams, redirectWithQuery } from '../../../legacyRedirect'

/** Vue client book pages under /audiobook/:id. Chapter editing is a modal on the item page in React. */
const ITEM_SUBPAGES: Record<string, string> = {
  chapters: '',
  edit: '/tracks',
  manage: '/tools'
}

export default async function LegacyAudiobookPage({ params, searchParams }: { params: Promise<{ item: string; page: string }>; searchParams: LegacySearchParams }) {
  const { item: itemId, page } = await params
  if (!Object.hasOwn(ITEM_SUBPAGES, page)) notFound()
  const [libraryItem] = await getData(getLibraryItemOrNotFound(itemId))
  return redirectWithQuery(`/library/${libraryItem.libraryId}/item/${libraryItem.id}${ITEM_SUBPAGES[page]}`, searchParams)
}
