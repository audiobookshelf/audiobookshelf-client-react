'use client'

import Modal from '@/components/modals/Modal'
import Btn from '@/components/ui/Btn'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { parseCueSheet, type CueSheetResult } from '@/lib/chapters/cueSheet'
import { secondsToTimestamp } from '@/lib/datefns'
import type { Chapter } from '@/types/api'
import { useRef, useState, type ChangeEvent } from 'react'

interface CueImportProps {
  mediaDuration: number
  onApply: (chapters: Chapter[]) => void
}

const errors = {
  empty: 'MessageCueNoChapters',
  multipleFiles: 'MessageCueMultipleFiles',
  invalidTimes: 'MessageCueInvalidTimes',
  read: 'MessageCueReadFailed'
} as const

function formatStart(start: number) {
  const ms = Math.round(start * 1000) % 1000
  return ms ? `${secondsToTimestamp(start)}.${String(ms).padStart(3, '0')}` : secondsToTimestamp(start)
}

export default function CueImport({ mediaDuration, onApply }: CueImportProps) {
  const t = useTypeSafeTranslations()
  const inputRef = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState(false)
  const [preview, setPreview] = useState<{ name: string; result: CueSheetResult | { error: 'read' } } | null>(null)

  async function selectFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setReading(true)
    try {
      const result = parseCueSheet(await file.text(), mediaDuration, (number) => t('LabelCueTrack', { number }))
      setPreview({ name: file.name, result })
    } catch {
      setPreview({ name: file.name, result: { error: 'read' } })
    } finally {
      setReading(false)
    }
  }

  const result = preview?.result
  const chapters = result && 'chapters' in result ? result.chapters : null

  return (
    <>
      <input ref={inputRef} type="file" accept=".cue" hidden onChange={selectFile} />
      <Btn size="small" className="px-3" loading={reading} onClick={() => inputRef.current?.click()}>
        {t('ButtonImportCue')}
      </Btn>
      <Modal isOpen={!!preview} onClose={() => setPreview(null)} className="w-lg">
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto p-4 text-sm">
          <div>
            <h2 className="text-lg font-semibold">{t('ButtonImportCue')}</h2>
            <p className="text-foreground-muted truncate" title={preview?.name}>
              {preview?.name}
            </p>
          </div>
          {result && 'error' in result && (
            <p role="alert" className="text-error">
              {t(errors[result.error])}
            </p>
          )}
          {result && 'chapters' in result && (
            <>
              <div>
                <p>{t('MessageCueChapterCount', { count: result.chapters.length })}</p>
                {result.skipped > 0 && <p className="text-warning">{t('MessageCueSkippedTracks', { count: result.skipped })}</p>}
              </div>
              <div className="border-border max-h-80 min-h-24 overflow-y-auto rounded-sm border">
                <table className="w-full text-start">
                  <thead className="bg-primary text-button-foreground sticky top-0 text-xs">
                    <tr>
                      <th scope="col" className="px-3 py-2 text-start">
                        {t('LabelStart')}
                      </th>
                      <th scope="col" className="px-3 py-2 text-start">
                        {t('LabelChapterTitle')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.chapters.map((chapter) => (
                      <tr key={chapter.id} className="even:bg-table-row-bg-even">
                        <td className="w-px px-3 py-1.5 font-mono whitespace-nowrap" dir="ltr">
                          {formatStart(chapter.start)}
                        </td>
                        <td className="px-3 py-1.5 wrap-anywhere">{chapter.title}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Btn size="small" onClick={() => setPreview(null)}>
              {t('ButtonCancel')}
            </Btn>
            <Btn
              size="small"
              color="bg-success text-success-foreground"
              disabled={!chapters}
              onClick={() => {
                if (!chapters) return
                setPreview(null)
                onApply(chapters)
              }}
            >
              {t('ButtonApplyChapters')}
            </Btn>
          </div>
        </div>
      </Modal>
    </>
  )
}
