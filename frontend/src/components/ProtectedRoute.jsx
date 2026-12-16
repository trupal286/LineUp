import { useEffect } from 'react'
import { Navigate, Outlet, useNavigate } from 'react-router-dom'
import {
  clearAuthSession,
  getAuthSession,
  getMeRequest,
  saveAuthSession,
} from '../utils/authApi'

/**
 * Protects routes that require an authenticated session.
 * Redirects immediately to /login if no token exists, and revalidates in background.
 */
export default function ProtectedRoute() {
  const navigate = useNavigate()
  const session = getAuthSession()

  useEffect(() => {
    const current = getAuthSession()
    if (!current?.token) return

    let cancelled = false
    getMeRequest(current.token)
      .then((data) => {
        if (cancelled) return
        saveAuthSession({
          token: current.token,
          user: data.user,
          patient: data.patient,
          clinicStaff: current.clinicStaff || [],
        })
      })
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) {
          clearAuthSession()
          navigate('/login', { replace: true })
        }
      })

    return () => {
      cancelled = true
    }
  }, [navigate])

  if (!session?.token) {
    return <Navigate to="/login" replace />
  }

  return <Outlet />
}
