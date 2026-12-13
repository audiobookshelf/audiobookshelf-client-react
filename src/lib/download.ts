import { withBasePath } from '@/lib/basePath'

interface DownloadByUrlOptions {
  filename?: string
}

export function downloadByUrl(url: string, { filename }: DownloadByUrlOptions = {}) {
  const link = document.createElement('a')
  link.style.display = 'none'
  link.href = withBasePath(url)

  if (filename != null) {
    link.download = filename
  }

  document.body.appendChild(link)
  link.click()
  setTimeout(() => {
    link.remove()
  })
}

export function downloadLibraryItem(libraryItemId: string) {
  downloadByUrl(`/internal-api/items/${encodeURIComponent(libraryItemId)}/download`)
}

export function downloadLibraryItemFile(libraryItemId: string, fileId: string, filename?: string) {
  downloadByUrl(`/internal-api/items/${encodeURIComponent(libraryItemId)}/file/${encodeURIComponent(fileId)}/download`, { filename })
}

export function downloadBackup(backupId: string, filename?: string) {
  downloadByUrl(`/internal-api/backups/${encodeURIComponent(backupId)}/download`, { filename })
}

export function downloadLibraryOpml(libraryId: string, libraryName?: string) {
  downloadByUrl(`/internal-api/libraries/${encodeURIComponent(libraryId)}/opml`, { filename: libraryName ? `${libraryName}.opml` : undefined })
}

/** Upper bound on books/podcasts in `GET /internal-api/libraries/:id/download?ids=...` (URL length limit). */
export const MAX_BATCH_DOWNLOAD_LIBRARY_ITEMS = 40

export function downloadLibraryItems(libraryId: string, libraryItemIds: string[]) {
  if (!libraryItemIds.length || libraryItemIds.length > MAX_BATCH_DOWNLOAD_LIBRARY_ITEMS) return
  downloadByUrl(`/internal-api/libraries/${encodeURIComponent(libraryId)}/download?ids=${encodeURIComponent(libraryItemIds.join(','))}`)
}

export function downloadPodcastEpisodes(episodes: { libraryItemId: string; episodeId: string }[]) {
  if (!episodes.length) return
  const form = document.createElement('form')
  form.method = 'POST'
  form.action = withBasePath('/internal-api/podcasts/episodes/download')
  form.style.display = 'none'

  const input = document.createElement('input')
  input.type = 'hidden'
  input.name = 'episodes'
  input.value = JSON.stringify(episodes)
  form.appendChild(input)

  document.body.appendChild(form)
  form.submit()
  setTimeout(() => {
    form.remove()
  })
}
