import { getAuthSession } from '../utils/authApi'

/**
 * Queue tokens API layer.
 *
 * Wired to:
 * - GET /api/tokens/my
 * - POST /api/tokens/:id/check-in
 *
 * Never log patient or health data to the console and never store it in localStorage.
 */

const API_BASE_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')

async function request(path, options = {}) {
  const session = getAuthSession()
  if (!session?.token) {
    const error = new Error('Authorization token is required.')
    error.status = 401
    error.fieldErrors = {}
    throw error
  }

  const { headers = {}, ...rest } = options
  let response

  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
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

/**
 * GET /api/tokens/my
 * Optional: { patientId, tokenId }
 */
export async function getMyToken({ patientId, tokenId } = {}) {
  const params = new URLSearchParams()
  if (typeof patientId === 'string' && patientId.trim() !== '') {
    params.set('patientId', patientId.trim())
  }
  if (typeof tokenId === 'string' && tokenId.trim() !== '') {
    params.set('tokenId', tokenId.trim())
  }
  const qs = params.toString()
  const path = qs ? `/api/tokens/my?${qs}` : '/api/tokens/my'

  const data = await request(path, { method: 'GET' })
  return {
    hasToken: Boolean(data?.hasToken),
    yourToken: data?.yourToken || null,
    nowServing: data?.nowServing || null,
    peopleAhead: typeof data?.peopleAhead === 'number' ? data.peopleAhead : 0,
    waitMinutes: typeof data?.waitMinutes === 'number' ? data.waitMinutes : 0,
    onBreak: Boolean(data?.onBreak),
    breakMessage: typeof data?.breakMessage === 'string' ? data.breakMessage : '',
    clinicName: typeof data?.clinicName === 'string' ? data.clinicName : '',
    token: data?.token || null,
  }
}

/**
 * POST /api/tokens/:id/check-in
 */
export async function checkInToken(tokenId) {
  return request(`/api/tokens/${encodeURIComponent(tokenId)}/check-in`, {
    method: 'POST',
  })
}
