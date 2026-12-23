import { getAuthSession } from '../utils/authApi'
import { normalizeSlotRow, sortSlots } from '../utils/slots'

/**
 * Appointments & Slots API layer.
 *
 * Wired to:
 * - GET /api/slots?date=YYYY-MM-DD (public)
 * - GET /api/appointments (Bearer JWT)
 * - POST /api/appointments (Bearer JWT)
 *
 * Never log patient or health data to the console and never store it in localStorage.
 */

const API_BASE_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')

async function request(path, { requireAuth = true, headers = {}, ...rest } = {}) {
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
    response = await fetch(`${API_BASE_URL}${path}`, {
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

/**
 * GET /api/slots?date=YYYY-MM-DD (or ?from=&to=)
 */
export async function getSlots(slotDate) {
  const data = await request(
    `/api/slots?date=${encodeURIComponent(slotDate)}`,
    { method: 'GET', requireAuth: false },
  )
  return Array.isArray(data) ? sortSlots(data.map(normalizeSlotRow)) : []
}

/**
 * GET /api/appointments
 * For patients: returns their own appointments across all their patient profiles.
 */
export async function getAppointments() {
  const data = await request('/api/appointments', { method: 'GET' })
  return Array.isArray(data) ? data : []
}

/**
 * POST /api/appointments
 * Sends exact backend field names: slot_id, patient_id, booking_type,
 * has_infectious_symptoms, and optional visit_reason.
 */
export async function createAppointment({
  slot_id,
  patient_id,
  booking_type = 'scheduled',
  has_infectious_symptoms = false,
  visit_reason = null,
}) {
  const body = {
    slot_id,
    patient_id,
    booking_type,
    has_infectious_symptoms: Boolean(has_infectious_symptoms),
  }
  if (typeof visit_reason === 'string' && visit_reason.trim() !== '') {
    body.visit_reason = visit_reason.trim()
  }

  const data = await request('/api/appointments', {
    method: 'POST',
    body: JSON.stringify(body),
  })

  return {
    appointment: data?.appointment || null,
    queue_token: data?.queue_token || null,
    slot: data?.slot ? normalizeSlotRow(data.slot) : null,
  }
}

/**
 * PATCH /api/appointments/:id/cancel
 */
export async function cancelAppointment(id, reason = '') {
  const body = {}
  if (typeof reason === 'string' && reason.trim() !== '') {
    body.reason = reason.trim()
  }

  return request(`/api/appointments/${encodeURIComponent(id)}/cancel`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
}
