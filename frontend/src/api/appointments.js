import { apiRequest } from './apiClient'
import { normalizeSlotRow, sortSlots } from '../utils/slots'

/**
 * Appointments & Slots API layer.
 *
 * Wired to:
 * - GET /api/slots?date=YYYY-MM-DD (public)
 * - GET /api/appointments (Bearer JWT)
 * - POST /api/appointments (Bearer JWT)
 * - PATCH /api/appointments/:id/cancel (Bearer JWT)
 *
 * Never log patient or health data to the console and never store it in localStorage.
 */

/**
 * GET /api/slots?date=YYYY-MM-DD
 */
export async function getSlots(slotDate) {
  const data = await apiRequest(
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
  const data = await apiRequest('/api/appointments', { method: 'GET' })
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

  const data = await apiRequest('/api/appointments', {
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

  return apiRequest(`/api/appointments/${encodeURIComponent(id)}/cancel`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
}

// TODO: needs backend — atomic reschedule endpoint (e.g. PATCH /api/appointments/:id/reschedule using rescheduled_from_id)
