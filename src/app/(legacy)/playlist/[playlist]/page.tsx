import { getData } from '@/lib/api'
import { getPlaylistOrNotFound } from '@/lib/notFound'
import { LegacySearchParams, redirectWithQuery } from '../../legacyRedirect'

/** Vue client URL /playlist/:id */
export default async function LegacyPlaylistPage({ params, searchParams }: { params: Promise<{ playlist: string }>; searchParams: LegacySearchParams }) {
  const { playlist: playlistId } = await params
  const [playlist] = await getData(getPlaylistOrNotFound(playlistId))
  return redirectWithQuery(`/library/${playlist.libraryId}/playlist/${playlist.id}`, searchParams)
}
