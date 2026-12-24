import type { Chapter } from '@/types/api'

interface CueTrack {
  number: number
  title?: string
  start?: number
}

export type CueSheetResult = { chapters: Chapter[]; skipped: number } | { error: 'empty' | 'multipleFiles' | 'invalidTimes' }

/** CUE times are relative to the current FILE, in minutes, seconds and 75 Hz frames. */
export function parseCueSheet(text: string, mediaDuration: number, trackTitle: (number: number) => string): CueSheetResult {
  const tracks: CueTrack[] = []
  let current: CueTrack | undefined
  let hasFile = false

  for (const raw of text.split(/\r\n?|\n/)) {
    const line = raw.trim()
    if (/^FILE\s/i.test(line)) {
      if (hasFile) return { error: 'multipleFiles' }
      hasFile = true
      current = undefined
    } else if (/^TRACK\b/i.test(line)) {
      const match = /^TRACK\s+(\d+)\s+AUDIO$/i.exec(line)
      current = match ? { number: Number(match[1]) } : undefined
      if (current) tracks.push(current)
    } else if (current) {
      const title = /^TITLE\s+(.+)$/i.exec(line)
      if (title) {
        current.title = title[1].replace(/^(["'])(.*)\1$/, '$2').trim()
        continue
      }

      const index = /^INDEX\s+01\s+(\d+):([0-5]\d):(\d{2})$/i.exec(line)
      if (index && Number(index[3]) < 75) {
        current.start = Number(index[1]) * 60 + Number(index[2]) + Math.round((Number(index[3]) * 1000) / 75) / 1000
      }
    }
  }

  const markers = tracks
    .flatMap(({ start, title, number }) => (start === undefined ? [] : [{ start, title: title || trackTitle(number) }]))
    .sort((a, b) => a.start - b.start)
  if (!markers.length) return { error: 'empty' }
  if (markers.some(({ start }, i) => start >= mediaDuration || start === markers[i - 1]?.start)) return { error: 'invalidTimes' }

  // Match the editor's fixed first start in the preview as well as the saved list.
  markers[0].start = 0
  const chapters = markers.map((marker, id) => ({ ...marker, id, end: markers[id + 1]?.start ?? mediaDuration }))
  return { chapters, skipped: tracks.length - markers.length }
}
