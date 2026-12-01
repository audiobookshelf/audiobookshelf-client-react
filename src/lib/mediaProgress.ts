import type { MediaProgress } from '@/types/api'
import { formatDuration } from '@/lib/formatDuration'
import type { TypeSafeTranslations } from '@/types/translations'

export class UserMediaProgress {
  private readonly byMediaItemId = new Map<string, MediaProgress>()
  private readonly byLibraryItemId = new Map<string, MediaProgress>()
  private readonly byLibraryItemEpisode = new Map<string, MediaProgress>()

  constructor(mediaProgress: readonly MediaProgress[] = []) {
    for (const p of mediaProgress) {
      const mediaKey = p.mediaItemId ?? p.episodeId ?? p.libraryItemId
      if (!this.byMediaItemId.has(mediaKey)) {
        this.byMediaItemId.set(mediaKey, p)
      }

      if (p.episodeId) {
        const epKey = `${p.libraryItemId}:${p.episodeId}`
        if (!this.byLibraryItemEpisode.has(epKey)) {
          this.byLibraryItemEpisode.set(epKey, p)
        }
        if (p.mediaItemId && p.mediaItemId !== p.episodeId) {
          const mediaEpKey = `${p.libraryItemId}:${p.mediaItemId}`
          if (!this.byLibraryItemEpisode.has(mediaEpKey)) {
            this.byLibraryItemEpisode.set(mediaEpKey, p)
          }
        }
      } else {
        if (!this.byLibraryItemId.has(p.libraryItemId)) {
          this.byLibraryItemId.set(p.libraryItemId, p)
        }
        if (p.mediaItemId) {
          const mediaEpKey = `${p.libraryItemId}:${p.mediaItemId}`
          if (!this.byLibraryItemEpisode.has(mediaEpKey)) {
            this.byLibraryItemEpisode.set(mediaEpKey, p)
          }
        }
      }
    }
  }

  /** Lookup by `mediaItemId` (book media id or podcast episode id), falling back to `episodeId` / `libraryItemId`. */
  getByMediaItemId(mediaItemId: string): MediaProgress | undefined {
    return this.byMediaItemId.get(mediaItemId)
  }

  /** Lookup by library item id and optional episode id. */
  getForLibraryItem(libraryItemId: string, episodeId?: string): MediaProgress | null {
    if (episodeId) {
      return this.byLibraryItemEpisode.get(`${libraryItemId}:${episodeId}`) ?? null
    }
    return this.byLibraryItemId.get(libraryItemId) ?? null
  }

  /**
   * TODO: Media item progress should be fetched using mediaItemId when new API is implemented
   */
  /** Progress for a library item (book) by `media.id`, falling back to `id`. */
  getForBook(libraryItem: { id: string; media?: { id?: string } | null }): MediaProgress | null {
    const mediaItemId = libraryItem.media?.id
    if (mediaItemId) {
      const byMediaItem = this.byMediaItemId.get(mediaItemId)
      if (byMediaItem) return byMediaItem
    }
    return this.byMediaItemId.get(libraryItem.id) ?? this.byLibraryItemId.get(libraryItem.id) ?? null
  }

  /** True when every book in the series has finished progress (matches server series progress). */
  isSeriesFinished(libraryItemIds: readonly string[]): boolean {
    if (libraryItemIds.length === 0) return false
    return libraryItemIds.every((libraryItemId) => this.getForLibraryItem(libraryItemId)?.isFinished)
  }

  /** Average progress (0–1) across books in a collapsed sub-series card. */
  getCollapsedSeriesProgress(libraryItemIds: readonly string[]): number {
    if (libraryItemIds.length === 0) return 0

    let progressPercent = 0
    for (const libraryItemId of libraryItemIds) {
      const progress = this.getForLibraryItem(libraryItemId)
      if (progress) {
        const useEbookProgress = !progress.progress && progress.ebookProgress > 0
        progressPercent += progress.isFinished ? 1 : useEbookProgress ? progress.ebookProgress || 0 : progress.progress || 0
      }
    }

    return progressPercent / libraryItemIds.length
  }
}

export function getDurationSupplementLabel(totalDurationSeconds: number, totalListenedSeconds: number, t: TypeSafeTranslations): string | null {
  const totalDurationLabel = totalDurationSeconds > 0 ? formatDuration(totalDurationSeconds, t, { showDays: true }) : null
  const totalListenedLabel = totalListenedSeconds > 0 ? formatDuration(totalListenedSeconds, t, { showDays: true }) : null

  if (!totalDurationLabel) return null
  if (totalListenedLabel) return t('LabelDurationProgressSupplement', { listened: totalListenedLabel, total: totalDurationLabel })
  return t('LabelDurationTotalSupplement', { total: totalDurationLabel })
}

export interface ProgressComputationOptions {
  progress: MediaProgress | null | undefined
  /**
   * Optional pre-computed series progress in the 0–1 range
   */
  seriesProgressPercent?: number
  /**
   * When true and seriesProgressPercent is provided, that value is used
   * instead of the individual item progress.
   */
  useSeriesProgress?: boolean
}

export interface ProgressComputationResult {
  percent: number
  isFinished: boolean
  lastUpdated: number | null
  startedAt: number | null
  finishedAt: number | null
}

export function computeProgress({ progress, seriesProgressPercent, useSeriesProgress }: ProgressComputationOptions): ProgressComputationResult {
  if (useSeriesProgress && typeof seriesProgressPercent === 'number') {
    const clampedSeries = clamp01(seriesProgressPercent)
    return {
      percent: clampedSeries,
      isFinished: clampedSeries >= 1,
      lastUpdated: progress?.lastUpdate ?? null,
      startedAt: progress?.startedAt ?? null,
      finishedAt: progress?.finishedAt ?? null
    }
  }

  if (!progress) {
    return {
      percent: 0,
      isFinished: false,
      lastUpdated: null,
      startedAt: null,
      finishedAt: null
    }
  }

  const useEbookProgress = !progress.progress && progress.ebookProgress > 0
  const rawPercent = progress.isFinished ? 1 : useEbookProgress ? progress.ebookProgress || 0 : progress.progress || 0
  const percent = clamp01(rawPercent)

  return {
    percent,
    isFinished: !!progress.isFinished,
    lastUpdated: progress.lastUpdate ?? null,
    startedAt: progress.startedAt ?? null,
    finishedAt: progress.finishedAt ?? null
  }
}

function clamp01(value: number): number {
  if (Number.isNaN(value)) return 0
  return Math.max(0, Math.min(1, value))
}
