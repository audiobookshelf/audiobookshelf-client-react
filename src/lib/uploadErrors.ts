import type { TypeSafeTranslations } from '@/types/translations'

function serverMessage(text: string): string | null {
  const trimmed = text.trim()
  if (!trimmed || trimmed.startsWith('<!DOCTYPE') || trimmed.startsWith('<html')) {
    return null
  }
  try {
    const data = JSON.parse(trimmed) as { error?: string }
    return data.error?.trim() || trimmed
  } catch {
    return trimmed
  }
}

export function parseUploadErrorMessage(status: number, text: string): string {
  return serverMessage(text) ?? `Upload failed with status ${status}`
}

export class UploadError extends Error {
  constructor(private readonly status?: number) {
    super(status === undefined ? 'Upload failed due to network error' : parseUploadErrorMessage(status, ''))
  }

  displayMessage(t: TypeSafeTranslations) {
    return this.status === undefined ? t('ErrorUploadNetwork') : t('ErrorUploadStatus', { status: this.status })
  }
}

export function uploadResponseError(status: number, text: string): Error {
  const message = serverMessage(text)
  return message === null ? new UploadError(status) : new Error(message)
}
