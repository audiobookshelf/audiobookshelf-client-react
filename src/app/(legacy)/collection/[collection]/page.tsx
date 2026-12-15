import { getData } from '@/lib/api'
import { getCollectionOrNotFound } from '@/lib/notFound'
import { LegacySearchParams, redirectWithQuery } from '../../legacyRedirect'

/** Vue client URL /collection/:id, also the website link of existing collection RSS feeds */
export default async function LegacyCollectionPage({ params, searchParams }: { params: Promise<{ collection: string }>; searchParams: LegacySearchParams }) {
  const { collection: collectionId } = await params
  const [collection] = await getData(getCollectionOrNotFound(collectionId))
  return redirectWithQuery(`/library/${collection.libraryId}/collection/${collection.id}`, searchParams)
}
