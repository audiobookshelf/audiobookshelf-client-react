'use client'

import Modal from '@/components/modals/Modal'
import ModalOuterContent from '@/components/modals/ModalOuterContent'
import { useUser } from '@/contexts/UserContext'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { formatJsDate } from '@/lib/datefns'
import { sanitizeHtml } from '@/lib/html-utils'
import type { VersionData } from '@/lib/version'
import { marked } from 'marked'
import { useMemo } from 'react'

interface ChangelogModalProps {
  isOpen: boolean
  versionData: VersionData | null
  onClose: () => void
}

export default function ChangelogModal({ isOpen, versionData, onClose }: ChangelogModalProps) {
  const t = useTypeSafeTranslations()
  const { serverSettings } = useUser()
  const dateFormat = serverSettings.dateFormat

  const outerContent = <ModalOuterContent>{t('HeaderChangelog')}</ModalOuterContent>

  const releaseSections = useMemo(() => {
    const releasesToShow = versionData?.releasesToShow ?? []
    const noChangelogFallback = t('MessageNoChangelogAvailable')

    return releasesToShow.map((release, index) => ({
      release,
      html: sanitizeHtml(marked.parse(release.changelog || noChangelogFallback, { gfm: true, breaks: true }) as string),
      showDivider: index < releasesToShow.length - 1
    }))
  }, [t, versionData?.releasesToShow])

  return (
    <Modal isOpen={isOpen} onClose={onClose} outerContent={outerContent}>
      <div className="max-h-[80vh] w-full overflow-x-hidden overflow-y-auto px-8 py-6">
        {releaseSections.length > 0 ? (
          releaseSections.map(({ release, html, showDivider }) => (
            <div key={release.name} className="min-w-0">
              <p className="pb-4 text-xl font-bold wrap-break-word">
                {t('HeaderChangelog')}{' '}
                <a href={`https://github.com/audiobookshelf/audiobookshelf/releases/tag/${release.name}`} target="_blank" rel="noopener noreferrer">
                  {release.name}
                </a>{' '}
                ({formatJsDate(release.pubdate, dateFormat)})
              </p>
              <div className="default-style changelog-content less-spacing" dangerouslySetInnerHTML={{ __html: html }} />
              {showDivider ? <div className="border-border my-8 border-b" /> : null}
            </div>
          ))
        ) : (
          <p className="text-foreground-muted py-8 text-center">{t('MessageNoChangelogAvailable')}</p>
        )}
      </div>
    </Modal>
  )
}
