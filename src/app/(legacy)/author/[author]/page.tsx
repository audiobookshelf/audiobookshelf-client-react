import { getData } from '@/lib/api'
import { getAuthorOrNotFound } from '@/lib/notFound'
import { LegacySearchParams, redirectWithQuery } from '../../legacyRedirect'

/** Vue client URL /author/:id */
export default async function LegacyAuthorPage({ params, searchParams }: { params: Promise<{ author: string }>; searchParams: LegacySearchParams }) {
  const { author: authorId } = await params
  const [author] = await getData(getAuthorOrNotFound(authorId))
  return redirectWithQuery(author.libraryId && `/library/${author.libraryId}/authors/${author.id}`, searchParams)
}
