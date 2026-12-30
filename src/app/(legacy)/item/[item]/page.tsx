import { getData } from '@/lib/api'
import { getLibraryItemOrNotFound } from '@/lib/notFound'
import { LegacySearchParams, redirectWithQuery } from '../../legacyRedirect'

/** Vue client URL /item/:id, also the website link of existing item RSS feeds */
export default async function LegacyItemPage({ params, searchParams }: { params: Promise<{ item: string }>; searchParams: LegacySearchParams }) {
  const { item: itemId } = await params
  const [libraryItem] = await getData(getLibraryItemOrNotFound(itemId))
  return redirectWithQuery(`/library/${libraryItem.libraryId}/item/${libraryItem.id}`, searchParams)
}
