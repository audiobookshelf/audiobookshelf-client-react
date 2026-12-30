import { getClientBaseUrl, getServerStatus } from '@/lib/api'
import { AuthFormData } from '@/types/api'
import LoginForm from './LoginForm'
import ServerInitForm from './ServerInitForm'

export const dynamic = 'force-dynamic'

export default async function LoginPage() {
  try {
    const [status, serverUrl] = await Promise.all([getServerStatus(), getClientBaseUrl()])
    const isServerInitialized = !!status?.isInit

    const authMethods = status.authMethods ?? []
    const authFormData: AuthFormData = status.authFormData ?? {}

    return (
      <div className="flex min-h-full items-center justify-center">
        {isServerInitialized ? <LoginForm authMethods={authMethods} authFormData={authFormData} serverUrl={serverUrl} /> : <ServerInitForm />}
      </div>
    )
  } catch (error) {
    return (
      <div className="flex min-h-full items-center justify-center">
        <div className="mb-4 text-center text-sm text-red-500">{error instanceof Error ? error.message : 'Server error'}</div>
      </div>
    )
  }
}
