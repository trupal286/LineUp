import { useCallback, useEffect, useState } from 'react'
import { Navigate, Outlet, useNavigate } from 'react-router-dom'
import {
  getAuthSession,
  getMeRequest,
  handleUnauthorizedError,
  saveAuthSession,
} from '../utils/authApi'

const STAFF_ROLES = new Set(['admin', 'receptionist', 'doctor'])

/**
 * Protects routes that require an authenticated session and (optionally) specific roles.
 * Always verifies the active user's role using GET /api/auth/me before rendering.
 */
export default function ProtectedRoute({ allowedRoles = null }) {
  const navigate = useNavigate()
  const hasToken = Boolean(getAuthSession()?.token)

  const [status, setStatus] = useState(hasToken ? 'loading' : 'unauthenticated')
  const [verifiedRole, setVerifiedRole] = useState(null)
  const [verifyError, setVerifyError] = useState('')

  const verifySession = useCallback(
    async (isCancelled = () => false) => {
      const current = getAuthSession()
      if (!current?.token) {
        if (!isCancelled()) {
          setStatus('unauthenticated')
          setVerifiedRole(null)
        }
        return
      }

      if (!isCancelled()) {
        setStatus('loading')
        setVerifyError('')
      }

      try {
        const data = await getMeRequest(current.token)
        if (isCancelled()) return

        saveAuthSession({
          token: current.token,
          user: data.user,
          patient: data.patient,
          clinicStaff: current.clinicStaff || [],
        })

        setVerifiedRole(data?.user?.role || null)
        setStatus('authenticated')
      } catch (error) {
        if (isCancelled()) return
        if (handleUnauthorizedError(error, navigate)) return
        setVerifyError(
          error.message || 'Unable to verify your session. Please try again.',
        )
        setStatus('error')
      }
    },
    [navigate],
  )

  useEffect(() => {
    let cancelled = false
    verifySession(() => cancelled)
    return () => {
      cancelled = true
    }
  }, [verifySession])

  if (!hasToken || status === 'unauthenticated') {
    return <Navigate to="/login" replace />
  }

  if (status === 'loading') {
    return (
      <main className="min-h-screen bg-background flex items-center justify-center px-4 text-ink">
        <p className="text-sm font-medium text-ink/70" role="status">
          Verifying your session...
        </p>
      </main>
    )
  }

  if (status === 'error') {
    return (
      <main className="min-h-screen bg-background flex items-center justify-center px-4 text-ink">
        <section
          role="alert"
          className="w-full max-w-md rounded-2xl border border-danger/30 bg-white p-6 text-center shadow-sm"
        >
          <h1 className="text-lg font-bold text-ink">Session check failed</h1>
          <p className="mt-2 text-sm text-ink/75">{verifyError}</p>
          <button
            type="button"
            onClick={() => verifySession()}
            className="mt-4 cursor-pointer rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white transition hover:brightness-95"
          >
            Retry
          </button>
        </section>
      </main>
    )
  }

  if (Array.isArray(allowedRoles) && allowedRoles.length > 0) {
    if (!allowedRoles.includes(verifiedRole)) {
      if (verifiedRole === 'patient') {
        return <Navigate to="/patients" replace />
      }
      if (STAFF_ROLES.has(verifiedRole)) {
        return <Navigate to="/clinic" replace />
      }
      return <Navigate to="/login" replace />
    }
  }

  return <Outlet />
}
