import { batchDeleteLibraryItemsAction, batchEmbedMetadataAction, batchScanLibraryItemsAction } from '@/app/actions/batchActions'
import { batchDeletePodcastEpisodesAction, batchUpdateMediaFinishedAction } from '@/app/actions/mediaActions'
import { downloadLibraryItems, downloadPodcastEpisodes } from '@/lib/download'
import type { SelectedMediaItem } from '@/lib/selectedMediaItem'

export async function toggleFinishedSelection(selectedItems: readonly SelectedMediaItem[], allFinished: boolean) {
  await batchUpdateMediaFinishedAction(
    selectedItems.map((item) => ({
      libraryItemId: item.libraryItemId,
      episodeId: item.episodeId,
      isFinished: !allFinished
    }))
  )
}

export async function deleteLibraryItemsSelection(uniqueLibraryItemIds: string[], hardDelete: boolean) {
  await batchDeleteLibraryItemsAction(uniqueLibraryItemIds, hardDelete)
}

function selectedEpisodesPayload(selectedItems: readonly SelectedMediaItem[]) {
  return selectedItems
    .filter((item): item is SelectedMediaItem & { episodeId: string } => Boolean(item.episodeId))
    .map((item) => ({ libraryItemId: item.libraryItemId, episodeId: item.episodeId }))
}

export async function deleteEpisodesSelection(selectedItems: readonly SelectedMediaItem[], hardDelete: boolean) {
  const episodes = selectedEpisodesPayload(selectedItems)
  if (!episodes.length) return
  await batchDeletePodcastEpisodesAction(episodes, hardDelete)
}

export function downloadEpisodesSelection(selectedItems: readonly SelectedMediaItem[]) {
  downloadPodcastEpisodes(selectedEpisodesPayload(selectedItems))
}

export function downloadLibraryItemsSelection(libraryId: string, uniqueLibraryItemIds: string[]) {
  downloadLibraryItems(libraryId, uniqueLibraryItemIds)
}

export async function rescanLibraryItemsSelection(uniqueLibraryItemIds: string[]) {
  await batchScanLibraryItemsAction(uniqueLibraryItemIds)
}

export async function embedMetadataSelection(uniqueLibraryItemIds: string[]) {
  await batchEmbedMetadataAction(uniqueLibraryItemIds)
}
