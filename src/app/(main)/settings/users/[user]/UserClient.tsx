'use client'

import { fetchUserListeningSessions, fetchUserListeningStats } from '@/app/(main)/settings/users/actions'
import PreviewCover from '@/components/covers/PreviewCover'
import Btn from '@/components/ui/Btn'
import SimpleDataTable, { DataTableColumn } from '@/components/ui/SimpleDataTable'
import Tooltip from '@/components/ui/Tooltip'
import OnlineIndicator from '@/components/widgets/OnlineIndicator'
import { useBookCoverAspectRatio } from '@/contexts/LibraryContext'
import { useSocket } from '@/contexts/SocketContext'
import { useUser } from '@/contexts/UserContext'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { getLibraryItemCoverUrl } from '@/lib/coverUtils'
import { formatJsDatetime } from '@/lib/datefns'
import { formatDuration } from '@/lib/formatDuration'
import { GetListeningSessionsResponse, ListeningStats, MediaProgress, PlaybackSession, User } from '@/types/api'
import { formatDistanceToNow } from 'date-fns'
import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import UserListeningStatsSkeleton from './UserListeningStatsSkeleton'

const strongTag = (chunks: React.ReactNode) => <strong>{chunks}</strong>

function getMediaProgressItemHref(mediaProgress: MediaProgress): string | null {
  if (!mediaProgress.libraryItemId) return null
  return mediaProgress.libraryId ? `/library/${mediaProgress.libraryId}/item/${mediaProgress.libraryItemId}` : `/item/${mediaProgress.libraryItemId}`
}

const COVER_WIDTH = 50

const EMPTY_LISTENING_STATS: ListeningStats = {
  totalTime: 0,
  items: {},
  days: {},
  dayOfWeek: {},
  today: 0,
  recentSessions: []
}

const EMPTY_LISTENING_SESSIONS: GetListeningSessionsResponse = {
  total: 0,
  numPages: 0,
  page: 0,
  itemsPerPage: 10,
  sessions: []
}

export default function UserClient({ user }: { user: User }) {
  const t = useTypeSafeTranslations()
  const { getIsUserOnline } = useSocket()
  const { user: currentUser, serverSettings } = useUser()
  const dateFormat = serverSettings.dateFormat
  const timeFormat = serverSettings.timeFormat
  const bookCoverAspectRatio = useBookCoverAspectRatio()
  const [listeningStats, setListeningStats] = useState<ListeningStats>(EMPTY_LISTENING_STATS)
  const [listeningSessions, setListeningSessions] = useState<GetListeningSessionsResponse>(EMPTY_LISTENING_SESSIONS)
  const [isListeningDataLoaded, setIsListeningDataLoaded] = useState(false)

  useEffect(() => {
    let cancelled = false
    setIsListeningDataLoaded(false)

    const loadListeningData = async () => {
      const loadStats = async () => {
        try {
          return await fetchUserListeningStats(user.id)
        } catch (error) {
          console.error('Failed to load user listening stats', error)
          return EMPTY_LISTENING_STATS
        }
      }

      const loadSessions = async () => {
        try {
          return await fetchUserListeningSessions(user.id, 'page=0&itemsPerPage=10')
        } catch (error) {
          console.error('Failed to load user listening sessions', error)
          return EMPTY_LISTENING_SESSIONS
        }
      }

      const [stats, sessions] = await Promise.all([loadStats(), loadSessions()])

      if (cancelled) return

      setListeningStats(stats)
      setListeningSessions(sessions)
      setIsListeningDataLoaded(true)
    }

    void loadListeningData()

    return () => {
      cancelled = true
    }
  }, [user.id])

  const sortedMediaProgress = useMemo(() => [...user.mediaProgress].sort((a, b) => b.lastUpdate - a.lastUpdate), [user.mediaProgress])

  const latestSession: PlaybackSession | null = listeningSessions.sessions?.[0] ?? null

  const columns: DataTableColumn<MediaProgress>[] = [
    {
      label: '',
      headerClassName: 'w-18',
      cellClassName: 'py-1',
      accessor: (mediaProgress) => {
        const coverHeight = COVER_WIDTH * bookCoverAspectRatio
        if (!mediaProgress.coverPath) {
          return (
            <div
              className="bg-primary text-foreground-muted flex items-center justify-center p-1 text-center text-xs"
              style={{ width: COVER_WIDTH, height: coverHeight }}
            >
              {t('LabelNoCover')}
            </div>
          )
        }

        const coverEl = (
          <PreviewCover
            src={getLibraryItemCoverUrl(mediaProgress.libraryItemId, mediaProgress.mediaUpdatedAt)}
            width={COVER_WIDTH}
            bookCoverAspectRatio={bookCoverAspectRatio}
            showResolution={false}
          />
        )
        const itemHref = getMediaProgressItemHref(mediaProgress)
        return itemHref ? (
          <Link href={itemHref} className="block w-fit" aria-label={mediaProgress.displayTitle || undefined}>
            {coverEl}
          </Link>
        ) : (
          coverEl
        )
      }
    },
    {
      label: t('LabelItem'),
      accessor: (mediaProgress) => {
        const itemHref = getMediaProgressItemHref(mediaProgress)
        const title = mediaProgress.displayTitle || 'Unknown'
        return (
          <div className="min-w-0">
            {itemHref ? (
              <Link href={itemHref} className="line-clamp-2 w-fit wrap-break-word hover:underline" title={mediaProgress.displayTitle || undefined}>
                {title}
              </Link>
            ) : (
              <p className="line-clamp-2 wrap-break-word" title={mediaProgress.displayTitle || undefined}>
                {title}
              </p>
            )}
            {mediaProgress.displaySubtitle ? <p className="text-foreground-muted truncate font-sans text-xs">{mediaProgress.displaySubtitle}</p> : null}
          </div>
        )
      }
    },
    {
      label: t('LabelProgress'),
      accessor: (mediaProgress) => `${Math.floor(mediaProgress.progress * 100)}%`,
      cellClassName: 'text-center',
      headerClassName: 'w-20 text-center'
    },
    {
      label: t('LabelStartedAt'),
      hiddenBelow: 'sm',
      cellClassName: 'text-center',
      headerClassName: 'w-32 text-center',
      accessor: (mediaProgress) => {
        if (!mediaProgress.startedAt) return ''
        return (
          <Tooltip lazy text={formatJsDatetime(new Date(mediaProgress.startedAt), dateFormat, timeFormat)} position="top">
            <span className="text-sm">{formatDistanceToNow(new Date(mediaProgress.startedAt), { addSuffix: true })}</span>
          </Tooltip>
        )
      }
    },
    {
      label: t('LabelLastUpdate'),
      hiddenBelow: 'sm',
      cellClassName: 'text-center',
      headerClassName: 'w-32 text-center',
      accessor: (mediaProgress) => {
        if (!mediaProgress.lastUpdate) return ''
        return (
          <Tooltip lazy text={formatJsDatetime(new Date(mediaProgress.lastUpdate), dateFormat, timeFormat)} position="top">
            <span className="text-sm">{formatDistanceToNow(new Date(mediaProgress.lastUpdate), { addSuffix: true })}</span>
          </Tooltip>
        )
      }
    }
  ]

  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <OnlineIndicator value={user.id === currentUser.id || getIsUserOnline(user.id)} />
        <h1 className="text-xl">{user.username}</h1>
      </div>

      {!isListeningDataLoaded ? (
        <UserListeningStatsSkeleton />
      ) : (
        <div className="py-2">
          <h2 className="mb-2 text-lg font-medium">{t('HeaderListeningStats')}</h2>
          <div className="flex items-center gap-2">
            <p className="text-foreground-muted text-sm">{t('LabelListeningSessionsCount', { 0: listeningSessions.total })}</p>
            <Btn to={`/settings/listening-sessions/${encodeURIComponent(user.id)}`} size="small" className="h-5 text-xs">
              {t('ButtonViewAll')}
            </Btn>
          </div>
          <p className="text-foreground-muted text-sm">
            {listeningStats.today
              ? t.rich('LabelTotalTimeListenedWithToday', {
                  0: formatDuration(listeningStats.totalTime ?? 0, t, { showDays: true }),
                  1: formatDuration(listeningStats.today, t, { showDays: true, showSeconds: true }),
                  duration: strongTag,
                  todayDuration: strongTag
                })
              : t.rich('LabelTotalTimeListenedWithValue', {
                  0: formatDuration(listeningStats.totalTime ?? 0, t, { showDays: true }),
                  duration: strongTag
                })}
          </p>

          {latestSession ? (
            <div className="mt-4">
              <h2 className="mb-2 text-lg font-medium">{t('HeaderLastListeningSession')}</h2>
              <p className="text-foreground-muted text-sm">
                {t.rich('MessageLastListeningSession', {
                  displayTitle: latestSession.displayTitle,
                  when: formatDistanceToNow(new Date(latestSession.updatedAt), { addSuffix: true }),
                  listeningDuration: formatDuration(latestSession.timeListening, t, { showDays: true, showSeconds: true }),
                  title: strongTag,
                  duration: strongTag
                })}
              </p>
            </div>
          ) : null}
        </div>
      )}

      <div className="bg-border my-2 h-px w-full" />

      <div className="py-2">
        <h2 className="mb-2 text-lg font-medium">{t('HeaderSavedMediaProgress')}</h2>
        {sortedMediaProgress.length > 0 ? (
          <SimpleDataTable
            data={sortedMediaProgress}
            columns={columns}
            getRowKey={(mediaProgress) => mediaProgress.id}
            tableClassName="table-fixed"
            rowClassName={(mediaProgress) => (mediaProgress.isFinished ? 'bg-success/10 even:bg-success/10 hover:bg-success/5' : '')}
          />
        ) : (
          <p className="text-foreground py-8 text-center text-lg">{t('MessageNoMediaProgress')}</p>
        )}
      </div>
    </div>
  )
}
