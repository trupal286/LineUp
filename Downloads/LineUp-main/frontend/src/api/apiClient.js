import { getAuthSession } from '../utils/authApi'

/**
 * Shared HTTP client for LineUp API calls.
 *
 * - Attaches Authorization: Bearer <token> from the tab-isolated session.
 * - Throws error with `status` and `fieldErrors` matching authApi.js.
 * - Retries transient 502/503/504 errors on GET requests only (never POST/PATCH/DELETE).
 * - Never logs patient or health data and never stores it in localStorage.
 */

const API_BASE_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')

async function fetchWithGetRetry(url, fetchOptions) {
  const method = String(fetchOptions.method || 'GET').toUpperCase()
  const maxAttempts = method === 'GET' ? 2 : 1
  let lastError = null

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const response = await fetch(url, fetchOptions)
      const isTransient =
        response.status === 502 ||
        response.status === 503 ||
        response.status === 504
      if (isTransient && attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 300 * attempt))
        continue
      }
      return response
    } catch (err) {
      lastError = err
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 300 * attempt))
      }
    }
  }

  throw lastError
}

export async function apiRequest(
  path,
  { requireAuth = true, headers = {}, ...rest } = {},
) {
  const session = getAuthSession()

  if (requireAuth && !session?.token) {
    const error = new Error('Authorization token is required.')
    error.status = 401
    error.fieldErrors = {}
    throw error
  }

  const authHeader = session?.token
    ? { Authorization: `Bearer ${session.token}` }
    : {}

  let response
  try {
    response = await fetchWithGetRetry(`${API_BASE_URL}${path}`, {
      headers: {
        'Content-Type': 'application/json',
        ...authHeader,
        ...headers,
      },
      ...rest,
    })
  } catch {
    const error = new Error(
      'Cannot reach the LineUp server. Make sure the backend is running.',
    )
    error.status = 0
    error.fieldErrors = {}
    throw error
  }

  let data = null
  try {
    data = await response.json()
  } catch {
    data = null
  }

  if (!response.ok) {
    const error = new Error(data?.message || 'Request failed.')
    error.status = response.status
    error.fieldErrors = data?.errors || {}
    throw error
  }

  return data
}
