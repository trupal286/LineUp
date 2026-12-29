import { apiRequest } from './apiClient'
import { DEFAULT_CANCEL_CUTOFF_MINUTES } from '../utils/clinicTime'

/**
 * Queue tokens API layer.
 *
 * Wired to:
 * - GET /api/tokens/my
 * - POST /api/tokens/:id/check-in
 *
 * Never log patient or health data to the console and never store it in localStorage.
 */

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

  const data = await apiRequest(path, { method: 'GET' })
  return {
    hasToken: Boolean(data?.hasToken),
    yourToken: data?.yourToken || null,
    nowServing: data?.nowServing || null,
    peopleAhead: typeof data?.peopleAhead === 'number' ? data.peopleAhead : 0,
    waitMinutes: typeof data?.waitMinutes === 'number' ? data.waitMinutes : 0,
    onBreak: Boolean(data?.onBreak),
    breakMessage: typeof data?.breakMessage === 'string' ? data.breakMessage : '',
    clinicName: typeof data?.clinicName === 'string' ? data.clinicName : '',
    cancel_cutoff_minutes:
      typeof data?.cancel_cutoff_minutes === 'number'
        ? data.cancel_cutoff_minutes
        : DEFAULT_CANCEL_CUTOFF_MINUTES,
    token: data?.token || null,
  }
}

/**
 * POST /api/tokens/:id/check-in
 */
export async function checkInToken(tokenId) {
  return apiRequest(`/api/tokens/${encodeURIComponent(tokenId)}/check-in`, {
    method: 'POST',
  })
}
