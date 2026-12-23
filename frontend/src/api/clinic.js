import { getAuthSession } from '../utils/authApi'
import { formatPhoneForApi } from '../utils/authValidation'
import { normalizeSlotRow, sortSlots } from '../utils/slots'

/**
 * Clinic dashboard, slots, walk-in, and clinic bookings API layer.
 *
 * Wired to:
 * - GET /api/clinic/dashboard (read-only)
 * - GET /api/clinic/slots
 * - POST /api/clinic/slots
 * - PATCH /api/clinic/slots/:id
 * - POST /api/clinic/walk-in
 * - GET /api/appointments (staff-scoped, LIMIT 100)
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

function normalizeQueuePatient(item) {
  if (!item) return null
  return {
    id: item.id,
    slotId: item.slotId || '',
    slotStartTime: item.slotStartTime || '',
    slotEndTime: item.slotEndTime || '',
    appointmentId: item.appointmentId || '',
    tokenCode: item.tokenCode || '—',
    tokenNumber: item.tokenNumber ?? null,
    patientName: item.patientName || '',
    mobile: item.mobile || '',
    reason: item.reason || 'Consultation',
    type: item.type || 'Online',
    priority: item.priority || 'normal',
    lane: item.lane || 'general',
    status: item.status || 'waiting',
    waitMinutes:
      typeof item.waitMinutes === 'number' ? item.waitMinutes : null,
    checkedInAt: item.checkedInAt || '',
  }
}

function normalizeHistoryRow(item) {
  return {
    id: item.id,
    slotId: item.slotId || '',
    tokenCode: item.tokenCode || '—',
    patientName: item.patientName || '',
    doctor: item.doctor || '',
    time: item.time || '',
    type: item.type || 'Online',
    reason: item.reason || 'Consultation',
    status: item.status || 'Done',
  }
}

function adaptClinicDashboard(data = {}) {
  const clinicName = data.clinicName || 'Clinic'
  const currentPatient = normalizeQueuePatient(data.currentPatient)
  const waitingList = Array.isArray(data.waitingList)
    ? data.waitingList.map(normalizeQueuePatient)
    : []
  const earlierToday = Array.isArray(data.earlierToday)
    ? data.earlierToday.map(normalizeHistoryRow)
    : []

  const counts = {
    completed:
      typeof data.counts?.completed === 'number'
        ? data.counts.completed
        : earlierToday.length,
    inConsultation:
      typeof data.counts?.inConsultation === 'number'
        ? data.counts.inConsultation
        : currentPatient
          ? 1
          : 0,
    waiting:
      typeof data.counts?.waiting === 'number'
        ? data.counts.waiting
        : waitingList.length,
  }

  return {
    clinicId: data.clinicId || '',
    clinicName,
    doctorName: typeof data.doctorName === 'string' ? data.doctorName : '',
    doctors: Array.isArray(data.doctors) ? data.doctors : [],
    avgMinutesPerPatient:
      typeof data.avgMinutesPerPatient === 'number' &&
      data.avgMinutesPerPatient > 0
        ? data.avgMinutesPerPatient
        : 15,
    onlineBookingEnabled: Boolean(data.onlineBookingEnabled),
    onBreak: Boolean(data.onBreak),
    breakMessage:
      typeof data.breakMessage === 'string' ? data.breakMessage : '',
    currentPatient,
    waitingList,
    earlierToday,
    counts,
  }
}

function normalizeClinicAppointment(row) {
  return {
    id: row.id,
    appointmentId: row.id,
    slotId: row.slot_id || '',
    patientId: row.patient_id || '',
    patientName: row.patient_name || '',
    type: row.booking_type === 'walk_in' ? 'Walk-in' : 'Online',
    bookingType: row.booking_type || 'scheduled',
    reason: row.visit_reason || 'Consultation',
    appointmentStatus: row.status || 'booked',
    slotDate: String(row.slot_date || '').slice(0, 10),
    startTime: String(row.start_time || ''),
    endTime: String(row.end_time || ''),
    tokenId: row.token_id || '',
    tokenNumber: row.token_number ?? null,
    tokenCode: row.token_code || '—',
    priority: row.priority || 'normal',
    lane: row.lane || 'general',
    tokenStatus: row.token_status || row.status || 'booked',
  }
}

/**
 * GET /api/clinic/dashboard
 * Optional date param in YYYY-MM-DD format (defaults to server today).
 */
export async function getClinicDashboard({ date } = {}) {
  const params = new URLSearchParams()
  if (typeof date === 'string' && date.trim() !== '') {
    params.set('date', date.trim())
  }
  const queryString = params.toString()
  const path = queryString
    ? `/api/clinic/dashboard?${queryString}`
    : '/api/clinic/dashboard'

  const data = await request(path, { method: 'GET' })
  return adaptClinicDashboard(data)
}

/**
 * GET /api/clinic/slots?from=YYYY-MM-DD&to=YYYY-MM-DD
 */
export async function getClinicSlots({ from, to } = {}) {
  const params = new URLSearchParams()
  if (typeof from === 'string' && from.trim() !== '') {
    params.set('from', from.trim())
  }
  if (typeof to === 'string' && to.trim() !== '') {
    params.set('to', to.trim())
  }
  const queryString = params.toString()
  const path = queryString
    ? `/api/clinic/slots?${queryString}`
    : '/api/clinic/slots'

  const data = await request(path, { method: 'GET' })
  return Array.isArray(data) ? sortSlots(data.map(normalizeSlotRow)) : []
}

/**
 * GET /api/appointments (staff-scoped)
 */
export async function getClinicAppointments({ date, from, to } = {}) {
  const params = new URLSearchParams()
  if (typeof date === 'string' && date.trim() !== '') {
    params.set('date', date.trim())
  } else {
    if (typeof from === 'string' && from.trim() !== '') {
      params.set('from', from.trim())
    }
    if (typeof to === 'string' && to.trim() !== '') {
      params.set('to', to.trim())
    }
  }
  const qs = params.toString()
  const path = qs ? `/api/appointments?${qs}` : '/api/appointments'

  const data = await request(path, { method: 'GET' })
  if (!Array.isArray(data)) return []
  return data
    .map(normalizeClinicAppointment)
    .filter(
      (item) =>
        item.appointmentStatus !== 'cancelled' &&
        item.tokenStatus !== 'cancelled',
    )
}

/**
 * POST /api/clinic/slots
 */
export async function createClinicSlot({
  slot_date,
  start_time,
  end_time,
  max_patients,
  staff_id = null,
}) {
  const body = {
    slot_date,
    start_time,
    end_time,
    max_patients: Number.parseInt(max_patients, 10),
  }
  if (staff_id) {
    body.staff_id = staff_id
  }

  const data = await request('/api/clinic/slots', {
    method: 'POST',
    body: JSON.stringify(body),
  })
  return normalizeSlotRow(data)
}

/**
 * PATCH /api/clinic/slots/:id
 */
export async function updateClinicSlot(id, { max_patients, status } = {}) {
  const body = {}
  if (max_patients !== undefined) {
    body.max_patients = Number.parseInt(max_patients, 10)
  }
  if (status !== undefined) {
    body.status = status
  }

  const data = await request(`/api/clinic/slots/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
  return normalizeSlotRow(data)
}

/**
 * POST /api/clinic/walk-in
 */
export async function createWalkIn({
  name,
  mobile,
  reason = '',
  priority = 'normal',
  hasInfectiousSymptoms = false,
  messagingConsent = true,
  slotId = null,
}) {
  const body = {
    name: typeof name === 'string' ? name.trim() : '',
    mobile: formatPhoneForApi(mobile),
    reason: typeof reason === 'string' ? reason.trim() : '',
    priority: ['normal', 'senior', 'emergency'].includes(priority)
      ? priority
      : 'normal',
    hasInfectiousSymptoms: Boolean(hasInfectiousSymptoms),
    messagingConsent: Boolean(messagingConsent),
  }
  if (slotId) {
    body.slotId = slotId
  }

  const data = await request('/api/clinic/walk-in', {
    method: 'POST',
    body: JSON.stringify(body),
  })

  return {
    token: data?.token || null,
    appointment: data?.appointment || null,
    patient: data?.patient || null,
    slot: data?.slot ? normalizeSlotRow(data.slot) : null,
    dashboard: data?.dashboard ? adaptClinicDashboard(data.dashboard) : null,
  }
}

/**
 * POST /api/clinic/queue/call-next
 */
export async function callNextPatient({ date } = {}) {
  const body = date ? { date } : {}
  const data = await request('/api/clinic/queue/call-next', {
    method: 'POST',
    body: JSON.stringify(body),
  })
  return adaptClinicDashboard(data)
}

/**
 * POST /api/clinic/queue/no-show
 */
export async function markNoShow({ date } = {}) {
  const body = date ? { date } : {}
  const data = await request('/api/clinic/queue/no-show', {
    method: 'POST',
    body: JSON.stringify(body),
  })
  return adaptClinicDashboard(data)
}

/**
 * POST /api/clinic/queue/finish
 */
export async function finishCurrentPatient({ date } = {}) {
  const body = date ? { date } : {}
  const data = await request('/api/clinic/queue/finish', {
    method: 'POST',
    body: JSON.stringify(body),
  })
  return adaptClinicDashboard(data)
}

/**
 * PATCH /api/clinic/settings
 */
export async function updateClinicSettings({
  onlineBookingEnabled,
  onBreak,
  breakMessage,
  defaultConsultMinutes,
} = {}) {
  const body = {}
  if (typeof onlineBookingEnabled === 'boolean') {
    body.onlineBookingEnabled = onlineBookingEnabled
  }
  if (typeof onBreak === 'boolean') {
    body.onBreak = onBreak
  }
  if (typeof breakMessage === 'string') {
    body.breakMessage = breakMessage
  }
  if (defaultConsultMinutes !== undefined) {
    body.defaultConsultMinutes = defaultConsultMinutes
  }

  return request('/api/clinic/settings', {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
}

/**
 * PATCH /api/appointments/:id/cancel (staff-scoped, bypasses patient cutoff)
 */
export async function cancelClinicAppointment(appointmentId, reason = '') {
  const trimmedReason = typeof reason === 'string' ? reason.trim() : ''
  const body = trimmedReason ? { reason: trimmedReason } : {}
  return request(
    `/api/appointments/${encodeURIComponent(appointmentId)}/cancel`,
    {
      method: 'PATCH',
      body: JSON.stringify(body),
    },
  )
}
