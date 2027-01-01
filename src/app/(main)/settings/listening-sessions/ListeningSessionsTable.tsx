'use client'

import { getPlayableLibraryItemAction } from '@/app/actions/mediaActions'
import Btn from '@/components/ui/Btn'
import DataTable, { DataTableColumn } from '@/components/ui/DataTable'
import Dropdown from '@/components/ui/Dropdown'
import LoadingIndicator from '@/components/ui/LoadingIndicator'
import SimpleDataTable from '@/components/ui/SimpleDataTable'
import Tooltip from '@/components/ui/Tooltip'
import TruncatingTooltipText from '@/components/ui/TruncatingTooltipText'
import ConfirmDialog from '@/components/widgets/ConfirmDialog'
import { PlayerQueueItem, useMediaContext } from '@/contexts/MediaContext'
import { useGlobalToast } from '@/contexts/ToastContext'
import { useUser } from '@/contexts/UserContext'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { formatJsDatetime, secondsToTimestamp } from '@/lib/datefns'
import { formatDuration } from '@/lib/formatDuration'
import {
  BookLibraryItem,
  GetListeningSessionsResponse,
  GetOpenListeningSessionsResponse,
  PlaybackSession,
  PlayMethod,
  PodcastLibraryItem,
  User
} from '@/types/api'
import { formatDistanceToNow } from 'date-fns'
import { useMemo, useState } from 'react'
import { batchDeleteListeningSessions, getListeningSessionsData, getOpenListeningSessionsData } from './actions'
import DeviceInfoCell from './DeviceInfoCell'
import ListeningSessionModal from './ListeningSessionModal'

interface ListeningSessionsTableProps {
  users: User[]
  sessionsResponse: GetListeningSessionsResponse
  openSessionsResponse: GetOpenListeningSessionsResponse
  lockedUserId?: string
}

const ITEMS_PER_PAGE_OPTIONS = [10, 25, 50, 100]

type SortColumn = 'displayTitle' | 'playMethod' | 'timeListening' | 'currentTime' | 'updatedAt'

export default function ListeningSessionsTable({ users, sessionsResponse, openSessionsResponse, lockedUserId }: ListeningSessionsTableProps) {
  const t = useTypeSafeTranslations()
  const { serverSettings } = useUser()
  const { showToast } = useGlobalToast()
  const { playItem, beginPlayRequest } = useMediaContext()

  const [loading, setLoading] = useState(false)
  const [deletingSessions, setDeletingSessions] = useState(false)

  const [showSessionModal, setShowSessionModal] = useState(false)
  const [selectedSession, setSelectedSession] = useState<PlaybackSession | null>(null)

  const [showDeleteConfirmDialog, setShowDeleteConfirmDialog] = useState(false)
  const [showResumePlaybackPrompt, setShowResumePlaybackPrompt] = useState(false)
  const [resumePlaybackSession, setResumePlaybackSession] = useState<PlaybackSession | null>(null)
  const [startingPlayback, setStartingPlayback] = useState(false)

  const [listeningSessions, setListeningSessions] = useState<PlaybackSession[]>(sessionsResponse.sessions || [])
  const [selectedSessionIds, setSelectedSessionIds] = useState<string[]>([])
  const [openListeningSessions, setOpenListeningSessions] = useState<PlaybackSession[]>(
    (openSessionsResponse.sessions || []).map((session) => ({
      ...session,
      open: true
    }))
  )
  const [openShareListeningSessions, setOpenShareListeningSessions] = useState<PlaybackSession[]>(openSessionsResponse.shareSessions || [])

  const [numPages, setNumPages] = useState(sessionsResponse.numPages)
  const [total, setTotal] = useState(sessionsResponse.total)
  const [currentPage, setCurrentPage] = useState(sessionsResponse.page)
  const [itemsPerPage, setItemsPerPage] = useState(sessionsResponse.itemsPerPage)

  const [selectedUser, setSelectedUser] = useState(lockedUserId || sessionsResponse.userId || '')
  const [sortBy, setSortBy] = useState<SortColumn>('updatedAt')
  const [sortDesc, setSortDesc] = useState(true)

  const dateFormat = serverSettings.dateFormat
  const timeFormat = serverSettings.timeFormat

  const numSelected = selectedSessionIds.length
  const isAllSelected = listeningSessions.length > 0 && numSelected === listeningSessions.length

  const userItems = useMemo(() => [{ value: '', text: t('LabelAllUsers') }, ...users.map((user) => ({ value: user.id, text: user.username }))], [users, t])

  const filteredUserUsername = useMemo(() => {
    if (!selectedUser) return null
    return users.find((user) => user.id === selectedUser)?.username || null
  }, [selectedUser, users])

  const loadSessions = async (page: number, overrides?: { sortBy?: SortColumn; sortDesc?: boolean; selectedUser?: string; itemsPerPage?: number }) => {
    const nextSortBy = overrides?.sortBy ?? sortBy
    const nextSortDesc = overrides?.sortDesc ?? sortDesc
    const nextSelectedUser = overrides?.selectedUser ?? selectedUser
    const nextItemsPerPage = overrides?.itemsPerPage ?? itemsPerPage

    setLoading(true)

    try {
      const response = await getListeningSessionsData({
        page,
        itemsPerPage: nextItemsPerPage,
        sort: nextSortBy,
        desc: nextSortDesc,
        user: nextSelectedUser || undefined
      })

      setNumPages(response.numPages)
      setTotal(response.total)
      setCurrentPage(response.page)
      setListeningSessions(response.sessions || [])
      setSelectedSessionIds([])
    } catch (error) {
      console.error('Failed to load listening sessions', error)
      showToast(t('ToastFailedToLoadData'), { type: 'error' })
    } finally {
      setLoading(false)
    }
  }

  const loadOpenSessions = async () => {
    try {
      const response = await getOpenListeningSessionsData()
      setOpenListeningSessions(
        (response.sessions || []).map((session) => ({
          ...session,
          open: true
        }))
      )
      setOpenShareListeningSessions(response.shareSessions || [])
    } catch (error) {
      console.error('Failed to load open sessions', error)
      showToast(t('ToastFailedToLoadData'), { type: 'error' })
    }
  }

  const handleSortColumn = (column: SortColumn, nextSortDescOverride?: boolean) => {
    const nextSortBy = column
    const nextSortDesc = nextSortDescOverride ?? (sortBy === column ? !sortDesc : true)

    setSortBy(nextSortBy)
    setSortDesc(nextSortDesc)

    loadSessions(currentPage, { sortBy: nextSortBy, sortDesc: nextSortDesc })
  }

  const handleSetSelectionForAll = (selected: boolean) => {
    setSelectedSessionIds(selected ? listeningSessions.map((session) => session.id) : [])
  }

  const handleToggleSessionSelection = (sessionId: string, selected: boolean) => {
    setSelectedSessionIds((currentIds) => {
      if (selected) {
        if (currentIds.includes(sessionId)) return currentIds
        return [...currentIds, sessionId]
      }
      return currentIds.filter((id) => id !== sessionId)
    })
  }

  const handleUpdateUserFilter = async (userId: string | number) => {
    const nextSelectedUser = String(userId)
    setSelectedUser(nextSelectedUser)
    await loadSessions(0, { selectedUser: nextSelectedUser })
  }

  const handleUpdateItemsPerPage = async (value: string | number) => {
    const nextItemsPerPage = Number(value)
    setItemsPerPage(nextItemsPerPage)
    await loadSessions(0, { itemsPerPage: nextItemsPerPage })
  }

  const handleDeleteSelectedSessions = async () => {
    if (!numSelected) return

    setShowDeleteConfirmDialog(false)
    setDeletingSessions(true)

    try {
      const selectedIds = [...selectedSessionIds]
      const allRowsOnPageSelected = isAllSelected

      await batchDeleteListeningSessions(selectedIds)

      if (allRowsOnPageSelected) {
        const newPage = currentPage > 0 ? currentPage - 1 : 0
        await loadSessions(newPage)
      } else {
        setListeningSessions((sessions) => sessions.filter((session) => !selectedIds.includes(session.id)))
        setSelectedSessionIds([])
      }

      await loadOpenSessions()
    } catch (error) {
      console.error('Failed to delete listening sessions', error)
      showToast(t('ToastDeleteFailed'), { type: 'error' })
    } finally {
      setDeletingSessions(false)
    }
  }

  const handleSelectSession = (session: PlaybackSession) => {
    setSelectedSession(session)
    setShowSessionModal(true)
  }

  const handleSessionDeleted = async () => {
    if (currentPage === numPages - 1) {
      const newTotal = total - 1
      const newNumPages = Math.ceil(newTotal / itemsPerPage)
      if (newNumPages < numPages) {
        await loadSessions(Math.max(currentPage - 1, 0))
        return
      }
    }

    await loadSessions(currentPage)
    await loadOpenSessions()
  }

  const handleSessionClosed = async () => {
    await loadOpenSessions()
  }

  const handlePromptResumePlayback = (session: PlaybackSession) => {
    setResumePlaybackSession(session)
    setShowResumePlaybackPrompt(true)
  }

  /**
   * Start playback for playback session last time
   * First ensure that the library item exists and is valid
   */
  const handleStartPlaybackAtTime = async () => {
    if (!resumePlaybackSession || startingPlayback) return

    setStartingPlayback(true)

    const isCurrentRequest = beginPlayRequest()

    try {
      const session = resumePlaybackSession
      const libraryItem = await getPlayableLibraryItemAction(session.libraryItemId, session.episodeId)

      // The user asked to play something else while we were fetching: drop this request and close the prompt
      if (!isCurrentRequest()) {
        setShowResumePlaybackPrompt(false)
        setResumePlaybackSession(null)
        return
      }

      let queueItem: PlayerQueueItem

      if (session.episodeId) {
        if (libraryItem.mediaType !== 'podcast') {
          console.error('Episode session for non-podcast library item', session.libraryItemId)
          showToast(t('ToastFailedToLoadData'), { type: 'error' })
          return
        }

        const podcastLibraryItem = libraryItem as PodcastLibraryItem
        const episode = podcastLibraryItem.media.episodes?.find((ep) => ep.id === session.episodeId)
        // getPlayableLibraryItemAction already throws for a missing episode; this only narrows the type
        if (!episode) throw new Error(`Episode ${session.episodeId} not found in library item ${session.libraryItemId}`)

        const podcastTitle = podcastLibraryItem.media.metadata.title || session.displayAuthor || ''
        const caption =
          episode.publishedAt != null ? t('LabelPublishedDate', { 0: new Date(episode.publishedAt).toLocaleDateString() }) : t('LabelUnknownPublishDate')

        queueItem = {
          libraryItemId: podcastLibraryItem.id,
          libraryId: podcastLibraryItem.libraryId,
          episodeId: episode.id,
          title: episode.title,
          subtitle: podcastTitle,
          caption,
          duration: episode.audioFile?.duration ?? null,
          coverPath: podcastLibraryItem.media.coverPath ?? null
        }

        await playItem({
          libraryItem: podcastLibraryItem,
          episodeId: session.episodeId,
          startTime: session.currentTime,
          queueItems: [queueItem]
        })
      } else if (libraryItem.mediaType === 'book') {
        const bookLibraryItem = libraryItem as BookLibraryItem
        const title = bookLibraryItem.media.metadata.title || session.displayTitle
        const subtitle = bookLibraryItem.media.metadata.authors?.map((author) => author.name).join(', ') || session.displayAuthor || ''

        queueItem = {
          libraryItemId: libraryItem.id,
          libraryId: libraryItem.libraryId,
          episodeId: null,
          title,
          subtitle,
          caption: '',
          duration: bookLibraryItem.media.duration ?? null,
          coverPath: libraryItem.media.coverPath ?? null
        }

        await playItem({
          libraryItem: bookLibraryItem,
          startTime: session.currentTime,
          queueItems: [queueItem]
        })
      } else {
        console.error('Invalid library item type', libraryItem.mediaType)
        showToast(t('ToastFailedToLoadData'), { type: 'error' })
        return
      }

      setShowResumePlaybackPrompt(false)
      setResumePlaybackSession(null)
    } catch (error) {
      console.error('Failed to start playback at timestamp', error)
      showToast(t('ToastFailedToLoadData'), { type: 'error' })
    } finally {
      setStartingPlayback(false)
    }
  }

  const listeningSessionColumns = useMemo<DataTableColumn<PlaybackSession>[]>(
    () => [
      {
        label: t('LabelItem'),
        sortKey: 'displayTitle',
        sortable: true,
        accessor: (session) => (
          <div className="min-w-0 py-1">
            <TruncatingTooltipText lazy text={session.displayTitle} className="text-foreground text-xs" position="top" />
            <TruncatingTooltipText lazy text={session.displayAuthor} className="text-foreground-muted text-xs" position="top" />
          </div>
        ),
        headerClassName: 'w-auto text-start px-2',
        cellClassName: 'px-2 py-1'
      },
      ...(!lockedUserId
        ? [
            {
              label: t('LabelUser'),
              accessor: (session: PlaybackSession) => <p className="truncate text-xs">{filteredUserUsername || session.user?.username || 'N/A'}</p>,
              headerClassName: 'w-16 text-left hidden md:table-cell',
              cellClassName: 'hidden md:table-cell py-1'
            } satisfies DataTableColumn<PlaybackSession>
          ]
        : []),
      {
        label: t('LabelPlayMethod'),
        sortKey: 'playMethod',
        sortable: true,
        accessor: (session) => <p className="text-xs">{getPlayMethodName(session.playMethod, t)}</p>,
        headerClassName: 'w-26 text-left hidden md:table-cell',
        cellClassName: 'hidden md:table-cell py-1'
      },
      {
        label: t('LabelDeviceInfo'),
        accessor: (session) => <DeviceInfoCell session={session} />,
        headerClassName: 'w-auto text-left hidden sm:table-cell',
        cellClassName: 'hidden sm:table-cell py-1'
      },
      {
        label: t('LabelTimeListened'),
        sortKey: 'timeListening',
        sortable: true,
        accessor: (session) => <p className="font-mono text-xs">{formatDuration(session.timeListening, t, { showSeconds: true })}</p>,
        headerClassName: 'w-20 text-center',
        cellClassName: 'text-center py-1'
      },
      {
        label: t('LabelLastTime'),
        sortKey: 'currentTime',
        sortable: true,
        accessor: (session) => (
          <button
            type="button"
            className="link-underline w-full cursor-pointer text-center font-mono text-xs"
            onClick={(e) => {
              e.stopPropagation()
              handlePromptResumePlayback(session)
            }}
          >
            {secondsToTimestamp(session.currentTime)}
          </button>
        ),
        headerClassName: 'w-20 text-center',
        cellClassName: 'text-center py-1'
      },
      {
        label: t('LabelLastUpdate'),
        sortKey: 'updatedAt',
        sortable: true,
        accessor: (session) => (
          <Tooltip lazy text={formatJsDatetime(new Date(session.updatedAt), dateFormat, timeFormat)} position="top">
            <p className="text-foreground-muted text-xs">{getRelativeTime(session.updatedAt)}</p>
          </Tooltip>
        ),
        headerClassName: 'w-24 hidden sm:table-cell text-left',
        cellClassName: 'text-left hidden sm:table-cell py-1'
      }
    ],
    [t, filteredUserUsername, dateFormat, timeFormat, lockedUserId]
  )

  const pageLabel = t('LabelPaginationPageXOfY', { 0: currentPage + 1, 1: Math.max(numPages, 1) })

  return (
    <>
      {!lockedUserId && (total > 0 || selectedUser !== '') && (
        <div className="mb-2 flex justify-end">
          <Dropdown value={selectedUser} items={userItems} label={t('LabelFilterByUser')} size="small" className="max-w-48" onChange={handleUpdateUserFilter} />
        </div>
      )}

      <div className="relative block max-w-full">
        {listeningSessions.length > 0 ? (
          <DataTable
            data={listeningSessions}
            columns={listeningSessionColumns}
            getRowKey={(session) => session.id}
            tableClassName="table-fixed"
            selection={
              lockedUserId
                ? undefined
                : {
                    selectedRowKeys: selectedSessionIds,
                    onToggleAllRows: handleSetSelectionForAll,
                    onToggleRow: (session, _index, selected) => handleToggleSessionSelection(session.id, selected)
                  }
            }
            bulkActions={
              lockedUserId
                ? undefined
                : {
                    selectedLabel: t('MessageSelected', { 0: numSelected }),
                    actions: (
                      <Btn
                        className="h-7"
                        size="small"
                        color="bg-error text-error-foreground"
                        loading={deletingSessions}
                        onClick={() => setShowDeleteConfirmDialog(true)}
                      >
                        {t('ButtonDelete')}
                      </Btn>
                    )
                  }
            }
            sorting={{
              sortBy,
              sortDesc,
              onSortChange: (nextSortBy, nextSortDesc) => handleSortColumn(nextSortBy as SortColumn, nextSortDesc)
            }}
            onRowClick={(session) => {
              if (!lockedUserId && numSelected > 0) {
                const isSelected = selectedSessionIds.includes(session.id)
                handleToggleSessionSelection(session.id, !isSelected)
              } else {
                handleSelectSession(session)
              }
            }}
            pagination={{
              currentPage: currentPage + 1,
              totalPages: Math.max(numPages, 1),
              rowsPerPage: itemsPerPage,
              rowsPerPageOptions: ITEMS_PER_PAGE_OPTIONS,
              onPageChange: (page) => loadSessions(page - 1),
              onRowsPerPageChange: handleUpdateItemsPerPage,
              rowsPerPageLabel: t('LabelRowsPerPage'),
              pageLabel
            }}
          />
        ) : (
          <p className="text-foreground py-8 text-center text-lg">{t('MessageNoListeningSessions')}</p>
        )}

        {(deletingSessions || loading) && <LoadingIndicator />}
      </div>

      {!lockedUserId && openListeningSessions.length > 0 && <div className="bg-border my-8 h-px w-full" />}

      {!lockedUserId && openListeningSessions.length > 0 && <p className="my-4 text-lg">{t('HeaderOpenListeningSessions')}</p>}
      {!lockedUserId && openListeningSessions.length > 0 && (
        <SessionListTable
          sessions={openListeningSessions}
          onSelectSession={handleSelectSession}
          onPromptResumePlayback={handlePromptResumePlayback}
          filteredUserUsername={filteredUserUsername}
        />
      )}

      {!lockedUserId && openShareListeningSessions.length > 0 && <div className="bg-border my-8 h-px w-full" />}

      {!lockedUserId && openShareListeningSessions.length > 0 && <p className="my-4 text-lg">{t('HeaderOpenShareListeningSessions')}</p>}
      {!lockedUserId && openShareListeningSessions.length > 0 && (
        <SessionListTable
          sessions={openShareListeningSessions}
          onSelectSession={handleSelectSession}
          onPromptResumePlayback={handlePromptResumePlayback}
          isShareSessions
        />
      )}

      <ListeningSessionModal
        isOpen={showSessionModal}
        session={selectedSession}
        onClose={() => setShowSessionModal(false)}
        onSessionDeleted={handleSessionDeleted}
        onClosedSession={handleSessionClosed}
      />

      <ConfirmDialog
        isOpen={showDeleteConfirmDialog}
        message={t('MessageConfirmDeleteListeningSessions', { count: numSelected })}
        yesButtonText={t('ButtonDelete')}
        yesButtonClassName="bg-error text-error-foreground"
        onClose={() => setShowDeleteConfirmDialog(false)}
        onConfirm={handleDeleteSelectedSessions}
      />

      <ConfirmDialog
        isOpen={showResumePlaybackPrompt}
        message={
          resumePlaybackSession
            ? t('MessageStartPlaybackAtTime', {
                0: resumePlaybackSession.displayTitle,
                1: secondsToTimestamp(Math.max(0, resumePlaybackSession.currentTime || 0))
              })
            : ''
        }
        yesButtonText={t('ButtonPlay')}
        processing={startingPlayback}
        onClose={() => {
          setShowResumePlaybackPrompt(false)
          setResumePlaybackSession(null)
        }}
        onConfirm={handleStartPlaybackAtTime}
      />
    </>
  )
}

function SessionListTable({
  sessions,
  onSelectSession,
  onPromptResumePlayback,
  filteredUserUsername,
  isShareSessions = false
}: {
  sessions: PlaybackSession[]
  onSelectSession: (session: PlaybackSession) => void
  onPromptResumePlayback: (session: PlaybackSession) => void
  filteredUserUsername?: string | null
  isShareSessions?: boolean
}) {
  const t = useTypeSafeTranslations()
  const { serverSettings } = useUser()

  const dateFormat = serverSettings.dateFormat
  const timeFormat = serverSettings.timeFormat

  const columns = useMemo<DataTableColumn<PlaybackSession>[]>(
    () => [
      {
        label: t('LabelItem'),
        accessor: (session) => (
          <div className="min-w-0 py-1">
            <TruncatingTooltipText lazy text={session.displayTitle} className="text-foreground text-xs" position="top" />
            <TruncatingTooltipText lazy text={session.displayAuthor} className="text-foreground-muted text-xs" position="top" />
          </div>
        ),
        headerClassName: 'w-32 text-left px-2',
        cellClassName: 'py-1'
      },
      {
        label: t('LabelUser'),
        accessor: (session) => <p className="text-xs">{filteredUserUsername || session.user?.username || 'N/A'}</p>,
        headerClassName: 'w-20 text-left hidden md:table-cell px-2',
        cellClassName: 'hidden md:table-cell py-1 w-20'
      },
      {
        label: t('LabelPlayMethod'),
        accessor: (session) => <p className="text-xs">{getPlayMethodName(session.playMethod, t)}</p>,
        headerClassName: 'w-20 text-left hidden md:table-cell px-2',
        cellClassName: 'hidden md:table-cell py-1 w-20'
      },
      {
        label: t('LabelDeviceInfo'),
        accessor: (session) => <DeviceInfoCell session={session} />,
        headerClassName: 'w-32 text-left hidden sm:table-cell px-2',
        cellClassName: 'hidden sm:table-cell w-32 py-1'
      },
      ...(!isShareSessions
        ? [
            {
              label: t('LabelTimeListened'),
              accessor: (session: PlaybackSession) => <p className="font-mono text-xs">{formatDuration(session.timeListening, t, { showSeconds: true })}</p>,
              headerClassName: 'w-20 text-center px-2',
              cellClassName: 'text-center w-20 py-1'
            }
          ]
        : []),
      {
        label: t('LabelLastTime'),
        accessor: (session) => (
          <button
            type="button"
            className="link-underline w-full cursor-pointer text-center font-mono text-xs"
            onClick={(e) => {
              e.stopPropagation()
              onPromptResumePlayback(session)
            }}
          >
            {secondsToTimestamp(session.currentTime)}
          </button>
        ),
        headerClassName: 'w-16 text-center px-2',
        cellClassName: 'text-center w-16 py-1'
      },
      {
        label: t('LabelLastUpdate'),
        accessor: (session) => (
          <Tooltip lazy text={formatJsDatetime(new Date(session.updatedAt), dateFormat, timeFormat)} position="top">
            <p className="text-foreground-muted text-xs">{getRelativeTime(session.updatedAt)}</p>
          </Tooltip>
        ),
        headerClassName: 'w-24 hidden sm:table-cell text-left px-2',
        cellClassName: 'text-left hidden sm:table-cell w-24 py-1'
      }
    ],
    [t, filteredUserUsername, isShareSessions, dateFormat, timeFormat, onPromptResumePlayback]
  )

  return (
    <SimpleDataTable
      data={sessions}
      columns={columns}
      getRowKey={(session) => session.id}
      tableClassName="table-fixed"
      onRowClick={(session) => onSelectSession(session)}
    />
  )
}

function getPlayMethodName(playMethod: PlayMethod, t: ReturnType<typeof useTypeSafeTranslations>) {
  if (playMethod === PlayMethod.DIRECT_PLAY) return t('LabelDirectPlay')
  if (playMethod === PlayMethod.TRANSCODE) return t('LabelTranscode')
  if (playMethod === PlayMethod.DIRECT_STREAM) return t('LabelDirectStream')
  if (playMethod === PlayMethod.LOCAL) return t('LabelLocal')
  return t('LabelUnknown')
}

function getRelativeTime(timestamp: number): string {
  return formatDistanceToNow(new Date(timestamp), { addSuffix: true })
}
