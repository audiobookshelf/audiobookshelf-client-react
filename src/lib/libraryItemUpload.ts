import { withBasePath } from '@/lib/basePath'
import { generateUUID } from '@/lib/cryptoUtils'
import { parseUploadErrorMessage } from '@/lib/uploadErrors'
import type { Library } from '@/types/api'
import type { UploadProgressInfo } from '@/types/upload'
import path from 'path'
import type { Socket } from 'socket.io-client'

export interface LibraryItemUploadInput {
  title: string
  author?: string
  series?: string
  itemFiles: File[]
}

export interface LibraryItemUploadProgress extends UploadProgressInfo {
  extracting?: boolean
}

interface ExtractionProgress {
  uploadId: string
  loaded: number
  total: number
}

export function isBookZip(file: File, mediaType: Library['mediaType']): boolean {
  return mediaType === 'book' && path.extname(file.name).toLowerCase() === '.zip'
}

/**
 * Upload library item files via the internal-api proxy so httpOnly cookies and
 * token refresh are handled server-side.
 */
export async function uploadLibraryItem(
  item: LibraryItemUploadInput,
  libraryId: string,
  folderId: string,
  mediaType: Library['mediaType'],
  onProgress?: (progress: LibraryItemUploadProgress) => void,
  socket?: Socket | null
): Promise<void> {
  const form = new FormData()
  form.set('title', item.title)
  if (mediaType !== 'podcast') {
    form.set('author', item.author || '')
    form.set('series', item.series || '')
  }
  form.set('library', libraryId)
  form.set('folder', folderId)

  item.itemFiles.forEach((file, index) => {
    form.set(String(index), file)
  })

  const isZip = item.itemFiles.length === 1 && isBookZip(item.itemFiles[0], mediaType)
  const progressSocket = isZip && onProgress ? socket : null
  const uploadId = progressSocket ? generateUUID() : null
  let uploaded = false
  let extracting = false

  const report = (loaded: number, total: number) => {
    onProgress?.({ loaded, total, percent: total ? Math.round((loaded / total) * 100) : 0, extracting })
  }

  const onExtract = (event: ExtractionProgress) => {
    if (event.uploadId !== uploadId) return
    extracting = true
    report(event.loaded, event.total)
  }

  // With no live byte count, keep the extraction spinner and hide the completed upload bar.
  const onDisconnect = () => {
    if (uploaded || extracting) {
      extracting = true
      report(0, 0)
    }
  }

  if (uploadId && progressSocket) {
    form.set('uploadId', uploadId)
    progressSocket.on('zip_extract_progress', onExtract)
    progressSocket.on('disconnect', onDisconnect)
  }

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', withBasePath('/internal-api/items/upload'), true)

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && !extracting) report(event.loaded, event.total)
    }
    xhr.upload.onload = () => {
      uploaded = true
      if (isZip && !progressSocket?.connected && !extracting) onDisconnect()
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        if (!isZip && onProgress) {
          const totalSize = item.itemFiles.reduce((sum, file) => sum + file.size, 0)
          report(totalSize, totalSize)
        }
        resolve()
      } else {
        const msg = parseUploadErrorMessage(xhr.status, xhr.responseText || '')
        reject(new Error(msg))
      }
    }

    xhr.onerror = () => reject(new Error('Upload failed due to network error'))
    xhr.onabort = () => reject(new Error('Upload aborted'))
    xhr.send(form)
  }).finally(() => {
    progressSocket?.off('zip_extract_progress', onExtract)
    progressSocket?.off('disconnect', onDisconnect)
  })
}
