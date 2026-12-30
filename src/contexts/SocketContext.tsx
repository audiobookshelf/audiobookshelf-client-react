'use client'

import { useGlobalToast } from '@/contexts/ToastContext'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { withBasePath } from '@/lib/basePath'
import { createSocketAuthenticator } from '@/lib/socketAuth'
import { OnlineUser } from '@/types/api'
import { ReactNode, createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { Socket, io } from 'socket.io-client'

export interface SocketContextType {
  socket: Socket | null
  isConnected: boolean
  connectionError: string | null
  usersOnline: OnlineUser[]
  getOnlineUser: (userId: string) => OnlineUser | undefined
  getIsUserOnline: (userId: string) => boolean
}

export const SocketContext = createContext<SocketContextType | undefined>(undefined)

interface SocketInitPayload {
  userId: string
  username: string
  usersOnline?: OnlineUser[]
}

interface SocketProviderProps {
  children: ReactNode
}

const upsertOnlineUser = (usersOnline: OnlineUser[], onlineUser: OnlineUser) => {
  const existingUserIndex = usersOnline.findIndex((user) => user.id === onlineUser.id)

  if (existingUserIndex === -1) {
    return [...usersOnline, onlineUser]
  }

  const nextUsersOnline = [...usersOnline]
  nextUsersOnline[existingUserIndex] = onlineUser
  return nextUsersOnline
}

const SESSION_RELOAD_AT_KEY = 'abs_socket_session_reload_at'
/** A second session-expired reload inside this window is skipped, so a session the server keeps rejecting cannot reload forever. */
const SESSION_RELOAD_MIN_INTERVAL_MS = 15000

/** The refresh token was rejected. Reload so the proxy sends the user to login. */
function handleSessionExpired() {
  try {
    const lastReloadAt = Number(sessionStorage.getItem(SESSION_RELOAD_AT_KEY))
    if (lastReloadAt && Date.now() - lastReloadAt < SESSION_RELOAD_MIN_INTERVAL_MS) {
      console.error('Socket session expired again right after a reload; not reloading.')
      return
    }
    sessionStorage.setItem(SESSION_RELOAD_AT_KEY, String(Date.now()))
  } catch {
    /* sessionStorage unavailable: reload anyway */
  }
  console.error('Socket session expired. Reloading to sign in again.')
  window.location.reload()
}

export function SocketProvider({ children }: SocketProviderProps) {
  const t = useTypeSafeTranslations()
  const { showToast, removeToast } = useGlobalToast()
  const [socket, setSocket] = useState<Socket | null>(null)
  const [isConnected, setIsConnected] = useState(false)
  const [connectionError, setConnectionError] = useState<string | null>(null)
  const [usersOnline, setUsersOnline] = useState<OnlineUser[]>([])
  const socketToastIdRef = useRef<string | null>(null)
  const wasConnectedRef = useRef(false)
  const reconnectToastPendingRef = useRef(false)

  useEffect(() => {
    if (isConnected) {
      if (reconnectToastPendingRef.current) {
        reconnectToastPendingRef.current = false
        showToast(t('ToastSocketConnected'), { type: 'success' })
      }
      wasConnectedRef.current = true
      if (socketToastIdRef.current) {
        removeToast(socketToastIdRef.current)
        socketToastIdRef.current = null
      }
      return
    }

    if (!wasConnectedRef.current && !connectionError) return
    if (socketToastIdRef.current) return

    const message = connectionError ? t('ToastSocketFailedToConnect') : t('ToastSocketDisconnected')
    socketToastIdRef.current = showToast(message, {
      type: 'warning',
      duration: 0,
      onDismiss: () => {
        socketToastIdRef.current = null
      }
    })
  }, [connectionError, isConnected, removeToast, showToast, t])

  useEffect(() => {
    // Socket.IO attaches to the raw HTTP server, so the base path is not applied for us.
    const socketInstance = io({ path: withBasePath('/socket.io') })
    setSocket(socketInstance)

    // The access token is an httpOnly cookie, so the socket authenticates with a short-lived ticket instead.
    const authenticator = createSocketAuthenticator({ socket: socketInstance, onSessionExpired: handleSessionExpired })

    const handleConnect = () => {
      setIsConnected(true)
      setConnectionError(null)
      console.log('Socket connected - authenticating')
      authenticator.authenticate()
    }

    const handleDisconnect = () => {
      if (wasConnectedRef.current) {
        reconnectToastPendingRef.current = true
      }
      setIsConnected(false)
      setUsersOnline([])
      console.log('Socket disconnected')
    }

    const handleConnectError = (error: Error) => {
      setConnectionError(error.message)
      setIsConnected(false)
      console.error('Socket connection error:', error)
    }

    const handleInitialized = (payload: SocketInitPayload) => {
      authenticator.handleAuthenticated()
      setUsersOnline(payload.usersOnline ?? [])
      console.log('Socket initialized successfully')
    }

    const handleUserOnline = (onlineUser: OnlineUser) => {
      setUsersOnline((prev) => upsertOnlineUser(prev, onlineUser))
    }

    const handleUserOffline = (offlineUser: OnlineUser) => {
      setUsersOnline((prev) => prev.filter((onlineUser) => onlineUser.id !== offlineUser.id))
    }

    const handleAuthFailed = () => {
      console.log('Socket auth failed. Requesting a new ticket.')
      authenticator.handleAuthFailed()
    }

    /**
     * Force reload for all clients when a backup has been applied
     */
    const handleBackupApplied = () => {
      try {
        if (sessionStorage.getItem('abs_backup_restore_navigating') === '1') {
          sessionStorage.removeItem('abs_backup_restore_navigating')
          return
        }
      } catch {
        /* ignore */
      }
      window.location.reload()
    }

    socketInstance.on('connect', handleConnect)
    socketInstance.on('disconnect', handleDisconnect)
    socketInstance.on('connect_error', handleConnectError)
    socketInstance.on('init', handleInitialized)
    socketInstance.on('auth_failed', handleAuthFailed)
    socketInstance.on('backup_applied', handleBackupApplied)
    socketInstance.on('user_online', handleUserOnline)
    socketInstance.on('user_offline', handleUserOffline)
    socketInstance.on('user_stream_update', handleUserOnline)

    return () => {
      socketInstance.off('connect', handleConnect)
      socketInstance.off('disconnect', handleDisconnect)
      socketInstance.off('connect_error', handleConnectError)
      socketInstance.off('init', handleInitialized)
      socketInstance.off('auth_failed', handleAuthFailed)
      socketInstance.off('backup_applied', handleBackupApplied)
      socketInstance.off('user_online', handleUserOnline)
      socketInstance.off('user_offline', handleUserOffline)
      socketInstance.off('user_stream_update', handleUserOnline)
      authenticator.dispose()
      socketInstance.disconnect()
    }
  }, [])

  const getOnlineUser = useCallback((userId: string) => usersOnline.find((onlineUser) => onlineUser.id === userId), [usersOnline])

  const getIsUserOnline = useCallback((userId: string) => usersOnline.some((onlineUser) => onlineUser.id === userId), [usersOnline])

  const value: SocketContextType = {
    socket,
    isConnected,
    connectionError,
    usersOnline,
    getOnlineUser,
    getIsUserOnline
  }

  return <SocketContext.Provider value={value}>{children}</SocketContext.Provider>
}

export function useSocket() {
  const context = useContext(SocketContext)
  if (context === undefined) {
    throw new Error('useSocket must be used within a SocketProvider')
  }
  return context
}

// Hook for listening to specific socket events
export function useSocketEvent(event: string, callback: () => void, dependencies?: unknown[]): void
export function useSocketEvent<T>(event: string, callback: (data: T) => void, dependencies?: unknown[]): void
export function useSocketEvent<T>(event: string, callback: ((data: T) => void) | (() => void), dependencies: unknown[] = []) {
  const { socket } = useSocket()

  useEffect(() => {
    if (!socket) return

    socket.on(event, callback)

    return () => {
      socket.off(event, callback)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, event, callback, ...dependencies])
}

// Hook for emitting socket events
export function useSocketEmit() {
  const { socket, isConnected } = useSocket()

  function emit(event: string): void
  function emit<T>(event: string, data: T): void
  function emit(event: string, data?: unknown): void {
    if (socket && isConnected) {
      socket.emit(event, data)
    } else {
      console.warn('Socket not connected, cannot emit event:', event)
    }
  }

  return { emit }
}
