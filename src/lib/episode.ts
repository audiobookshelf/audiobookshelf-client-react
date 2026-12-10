import { sanitizeHtml } from '@/lib/html-utils'
import type { AudioFile, LibraryItem, PodcastEpisode } from '@/types/api'
import { isPodcastLibraryItem } from '@/types/api'

/** Shared icon-button sizing for episode row listen actions (latest, table, compilation rows). */
export const EPISODE_ROW_ACTION_BTN_CLASS = 'size-[1.75em] min-h-0 min-w-0 shrink-0 p-0 text-[1.5em] leading-none hover:not-disabled:before:bg-foreground/10'

/** Strip interactive behavior from anchor tags in episode HTML descriptions for row display. */
export function sanitizeEpisodeDescriptionHtml(description: string): string {
  return sanitizeHtml(description).replace(/<a\b/gi, '<a tabindex="-1" style="pointer-events:none"')
}

export function getEpisodeDuration(episode: PodcastEpisode): number {
  const d = episode.audioFile?.duration ?? episode.audioTrack?.duration
  return typeof d === 'number' && Number.isFinite(d) ? d : 0
}

export function isPlayableEpisode(libraryItem: Pick<LibraryItem, 'isMissing' | 'isInvalid'>, episode: PodcastEpisode): boolean {
  if (libraryItem.isMissing || libraryItem.isInvalid) return false
  return !!episode.audioFile
}

export function isFullAudioFile(audioFile: AudioFile | undefined): boolean {
  return Boolean(audioFile && audioFile.metaTags !== undefined)
}

function trimPodcastEpisodeForItemPage(episode: PodcastEpisode): PodcastEpisode {
  const { chapters, numChapters, audioFile, enclosure, ...rest } = episode
  delete rest.audioTrack
  const chapterCount = numChapters ?? chapters?.length ?? 0

  return {
    ...rest,
    chapters: [],
    ...(chapterCount > 0 && { numChapters: chapterCount }),
    ...(enclosure?.url && { enclosure: { url: enclosure.url, type: '' } }),
    // Full AudioFile fields (metaTags, chapters, etc.) are omitted from the RSC payload
    // and fetched on demand in EpisodeTable when opening "More Info".
    ...(audioFile && {
      audioFile: {
        ino: audioFile.ino,
        duration: audioFile.duration,
        metadata: {
          filename: audioFile.metadata?.filename ?? '',
          path: audioFile.metadata?.path ?? '',
          // Shown in the view episode modal, which uses the table's episodes without fetching
          size: audioFile.metadata?.size ?? 0
        }
      } as AudioFile
    })
  }
}

export function trimLibraryItemForItemPage<T extends LibraryItem>(libraryItem: T): T {
  if (!isPodcastLibraryItem(libraryItem)) return libraryItem

  return {
    ...libraryItem,
    libraryFiles: libraryItem.libraryFiles ? libraryItem.libraryFiles.filter((file) => file.fileType === 'image') : undefined,
    media: {
      ...libraryItem.media,
      episodes: libraryItem.media.episodes?.map(trimPodcastEpisodeForItemPage)
    }
  } as T
}
