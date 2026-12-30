'use server'

import { apiRequest } from '@/lib/api'
import { apiPath } from '@/lib/backendPath'
import { revalidatePath } from 'next/cache'

export type RemoveTagApiResponse = {
  numItemsUpdated: number
}

// Server Action to remove a tag
export async function removeTag(tag: string) {
  const tagId = Buffer.from(tag).toString('base64')

  const response = await apiRequest<RemoveTagApiResponse>(apiPath`/api/tags/${tagId}`, {
    method: 'DELETE'
  })

  // Revalidate the tags page to refresh the list
  if (response?.numItemsUpdated) {
    revalidatePath('/settings/item-metadata-utils/tags')
  }

  return response
}

export type RenameTagApiResponse = {
  tagMerged: boolean
  numItemsUpdated: number
}

// Server Action to rename a tag
export async function renameTag(tag: string, newTagName: string) {
  const response = await apiRequest<RenameTagApiResponse>('/api/tags/rename', {
    method: 'POST',
    body: JSON.stringify({
      tag,
      newTag: newTagName
    })
  })

  // Revalidate the tags page to refresh the list
  if (response?.numItemsUpdated) {
    revalidatePath('/settings/item-metadata-utils/tags')
  }

  return response
}
