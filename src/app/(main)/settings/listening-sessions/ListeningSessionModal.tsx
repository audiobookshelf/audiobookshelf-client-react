'use client'

import Modal from '@/components/modals/Modal'
import ModalFooter from '@/components/modals/ModalFooter'
import ModalOuterContent from '@/components/modals/ModalOuterContent'
import ConfirmDialog from '@/components/widgets/ConfirmDialog'
import { useGlobalToast } from '@/contexts/ToastContext'
import { useUser } from '@/contexts/UserContext'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { formatJsDatetime, secondsToTimestamp } from '@/lib/datefns'
import { formatDuration } from '@/lib/formatDuration'
import { skipNextReleasePop } from '@/lib/historyTrap'
import { PlaybackSession, PlayMethod } from '@/types/api'
import Link from 'next/link'
import { useMemo, useState } from 'react'
import { closeListeningSession, deleteListeningSession } from './actions'

interface ListeningSessionModalProps {
  isOpen: boolean
  session: PlaybackSession | null
  onClose: () => void
  onSessionDeleted: () => void
  onClosedSession: () => void
}

export default function ListeningSessionModal({ isOpen, session, onClose, onSessionDeleted, onClosedSession }: ListeningSessionModalProps) {
  const t = useTypeSafeTranslations()
  const { serverSettings } = useUser()
  const { showToast } = useGlobalToast()
  const [isProcessing, setIsProcessing] = useState(false)
  const [showDeleteConfirmDialog, setShowDeleteConfirmDialog] = useState(false)

  const currentSession = session || null
  const dateFormat = serverSettings.dateFormat
  const timeFormat = serverSettings.timeFormat

  const deviceInfo = currentSession?.deviceInfo || null

  const playMethodName = useMemo(() => {
    if (!currentSession) return t('LabelUnknown')

    if (currentSession.playMethod === PlayMethod.DIRECT_PLAY) return t('LabelDirectPlay')
    if (currentSession.playMethod === PlayMethod.TRANSCODE) return t('LabelTranscode')
    if (currentSession.playMethod === PlayMethod.DIRECT_STREAM) return t('LabelDirectStream')
    if (currentSession.playMethod === PlayMethod.LOCAL) return t('LabelLocal')

    return t('LabelUnknown')
  }, [currentSession, t])

  const isOpenSession = !!currentSession?.open
  const isMediaItemShareSession = currentSession?.mediaPlayer === 'web-share'

  const clientDisplayName = useMemo(() => {
    if (!deviceInfo?.clientName) return null
    return `${deviceInfo.clientName} ${deviceInfo.clientVersion || ''}`.trim()
  }, [deviceInfo])

  const osDisplayName = useMemo(() => {
    if (!deviceInfo?.osName) return null
    return `${deviceInfo.osName} ${deviceInfo.osVersion || ''}`.trim()
  }, [deviceInfo])

  const deviceDisplayName = useMemo(() => {
    if (!deviceInfo?.manufacturer || !deviceInfo?.model) return null
    return `${deviceInfo.manufacturer} ${deviceInfo.model}`
  }, [deviceInfo])

  const sessionTitle = t('HeaderSessionWithId', { 0: currentSession?.id || '' })

  const handleDeleteSession = async () => {
    if (!currentSession) return

    setShowDeleteConfirmDialog(false)
    setIsProcessing(true)

    try {
      await deleteListeningSession(currentSession.id)
      showToast(t('ToastSessionDeleteSuccess'), { type: 'success' })
      onClose()
      onSessionDeleted()
    } catch (error) {
      console.error('Failed to delete session', error)
      showToast(t('ToastSessionDeleteFailed'), { type: 'error' })
    } finally {
      setIsProcessing(false)
    }
  }

  const handleCloseSession = async () => {
    if (!currentSession) return

    setIsProcessing(true)

    try {
      await closeListeningSession(currentSession.id)
      onClose()
      onClosedSession()
    } catch (error) {
      console.error('Failed to close session', error)
      showToast(t('ToastSessionCloseFailed'), { type: 'error' })
    } finally {
      setIsProcessing(false)
    }
  }

  return (
    <>
      <Modal
        isOpen={isOpen}
        processing={isProcessing}
        onClose={onClose}
        className="w-[calc(var(--content-vw)-1rem)] md:max-w-175"
        outerContent={<ModalOuterContent title={sessionTitle}>{sessionTitle}</ModalOuterContent>}
      >
        {currentSession && (
          <div className="flex max-h-[80vh] flex-col">
            <div className="overflow-y-auto p-4 sm:p-6">
              <div className="flex items-baseline gap-4">
                {currentSession.libraryId && currentSession.libraryItemId ? (
                  <Link
                    href={`/library/${currentSession.libraryId}/item/${currentSession.libraryItemId}`}
                    className="text-foreground link-underline text-base"
                    onClick={() => {
                      // Closing the modal pops a same-URL history entry. That pop lands after
                      // the client navigation and sends the browser back here.
                      skipNextReleasePop()
                      onClose()
                    }}
                  >
                    {currentSession.displayTitle}
                  </Link>
                ) : (
                  <p className="text-foreground text-base">{currentSession.displayTitle}</p>
                )}
                {currentSession.displayAuthor && <p className="text-foreground-muted text-xs">{t('LabelByAuthor', { 0: currentSession.displayAuthor })}</p>}
              </div>

              <div className="bg-border my-4 h-px w-full" />

              <div className="mb-4 flex flex-wrap">
                <div className="w-full md:w-2/3">
                  <p className="text-foreground-subdued mb-2 text-xs font-semibold tracking-wide uppercase">{t('HeaderDetails')}</p>

                  <DetailsRow label={t('LabelStartedAt')} value={formatJsDatetime(new Date(currentSession.startedAt), dateFormat, timeFormat)} />
                  <DetailsRow label={t('LabelUpdatedAt')} value={formatJsDatetime(new Date(currentSession.updatedAt), dateFormat, timeFormat)} />
                  <DetailsRow label={t('LabelTimeListened')} value={formatDuration(currentSession.timeListening, t, { showSeconds: true })} />
                  <DetailsRow label={t('LabelStartTime')} value={secondsToTimestamp(currentSession.startTime)} />
                  <DetailsRow label={t('LabelLastTime')} value={secondsToTimestamp(currentSession.currentTime)} />

                  <p className="text-foreground-subdued mt-6 mb-2 text-xs font-semibold tracking-wide uppercase">{t('LabelItem')}</p>
                  {currentSession.libraryId && <DetailsRow label={t('LabelLibraryId')} value={currentSession.libraryId} valueClassName="text-xs" />}
                  <DetailsRow label={t('LabelLibraryItemId')} value={currentSession.libraryItemId} valueClassName="text-xs" />
                  {currentSession.episodeId && <DetailsRow label={t('LabelEpisodeId')} value={currentSession.episodeId} valueClassName="text-xs" />}
                  <DetailsRow label={t('LabelMediaType')} value={currentSession.mediaType} />
                  <DetailsRow label={t('LabelDuration')} value={formatDuration(currentSession.duration, t, { showSeconds: true })} />
                </div>

                <div className="w-full md:w-1/3">
                  {!isMediaItemShareSession && (
                    <>
                      <p className="text-foreground-subdued mt-6 mb-2 text-xs font-semibold tracking-wide uppercase md:mt-0">{t('LabelUser')}</p>
                      <p className="mb-1">{currentSession.user?.username || currentSession.userId || ''}</p>
                    </>
                  )}

                  <p className="text-foreground-subdued mt-6 mb-2 text-xs font-semibold tracking-wide uppercase">{t('LabelMediaPlayer')}</p>
                  <p className="mb-1">{playMethodName}</p>
                  <p className="mb-1">{currentSession.mediaPlayer}</p>

                  {deviceInfo && (
                    <>
                      <p className="text-foreground-subdued mt-6 mb-2 text-xs font-semibold tracking-wide uppercase">{t('LabelDevice')}</p>
                      {clientDisplayName && <p className="mb-1">{clientDisplayName}</p>}
                      {deviceInfo.ipAddress && <p className="mb-1">{deviceInfo.ipAddress}</p>}
                      {osDisplayName && <p className="mb-1">{osDisplayName}</p>}
                      {deviceInfo.browserName && <p className="mb-1">{deviceInfo.browserName}</p>}
                      {deviceDisplayName && <p className="mb-1">{deviceDisplayName}</p>}
                      {deviceInfo.sdkVersion && <p className="mb-1">{t('LabelSdkVersionWithValue', { 0: deviceInfo.sdkVersion })}</p>}
                      {deviceInfo.deviceType && <p className="mb-1">{t('LabelTypeWithValue', { 0: deviceInfo.deviceType })}</p>}
                    </>
                  )}
                </div>
              </div>
            </div>

            {!isMediaItemShareSession && (
              <ModalFooter
                destructive={
                  !isOpenSession
                    ? {
                        label: t('ButtonDelete'),
                        onClick: () => setShowDeleteConfirmDialog(true)
                      }
                    : {
                        label: t('ButtonCloseSession'),
                        onClick: handleCloseSession
                      }
                }
              />
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        isOpen={showDeleteConfirmDialog}
        message={t('MessageConfirmDeleteSession')}
        yesButtonText={t('ButtonDelete')}
        yesButtonClassName="bg-error text-error-foreground"
        onClose={() => setShowDeleteConfirmDialog(false)}
        onConfirm={handleDeleteSession}
      />
    </>
  )
}

function DetailsRow({ label, value, valueClassName = '' }: { label: string; value: string; valueClassName?: string }) {
  return (
    <div className="-mx-1 mb-1 flex items-center">
      <div className="text-foreground-muted w-40 px-1">{label}</div>
      <div className={`px-1 ${valueClassName}`}>{value}</div>
    </div>
  )
}
