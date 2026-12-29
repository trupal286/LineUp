import { apiRequest } from './apiClient'
import { formatPhoneForApi } from '../utils/authValidation'
import { normalizeSlotRow, sortSlots } from '../utils/slots'

/**
 * Clinic dashboard, slots, walk-in, queue actions, settings, and clinic bookings API layer.
 *
 * Wired to:
 * - GET /api/clinic/dashboard
 * - GET /api/clinic/slots
 * - POST /api/clinic/slots
 * - PATCH /api/clinic/slots/:id
 * - POST /api/clinic/walk-in
 * - POST /api/clinic/queue/call-next
 * - POST /api/clinic/queue/no-show
 * - POST /api/clinic/queue/finish
 * - PATCH /api/clinic/settings
 * - GET /api/appointments (staff-scoped)
 * - PATCH /api/appointments/:id/cancel
 *
 * Never log patient or health data to the console and never store it in localStorage.
 */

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

export async function getClinicDashboard({ date } = {}) {
  const params = new URLSearchParams()
  if (typeof date === 'string' && date.trim() !== '') {
    params.set('date', date.trim())
  }
  const queryString = params.toString()
  const path = queryString
    ? `/api/clinic/dashboard?${queryString}`
    : '/api/clinic/dashboard'

  const data = await apiRequest(path, { method: 'GET' })
  return adaptClinicDashboard(data)
}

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

  const data = await apiRequest(path, { method: 'GET' })
  return Array.isArray(data) ? sortSlots(data.map(normalizeSlotRow)) : []
}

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

  const data = await apiRequest(path, { method: 'GET' })
  if (!Array.isArray(data)) return []
  return data
    .map(normalizeClinicAppointment)
    .filter(
      (item) =>
        item.appointmentStatus !== 'cancelled' &&
        item.tokenStatus !== 'cancelled',
    )
}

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

  const data = await apiRequest('/api/clinic/slots', {
    method: 'POST',
    body: JSON.stringify(body),
  })
  return normalizeSlotRow(data)
}

export async function updateClinicSlot(id, { max_patients, status } = {}) {
  const body = {}
  if (max_patients !== undefined) {
    body.max_patients = Number.parseInt(max_patients, 10)
  }
  if (status !== undefined) {
    body.status = status
  }

  const data = await apiRequest(`/api/clinic/slots/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
  return normalizeSlotRow(data)
}

/**
 * POST /api/clinic/walk-in
 * TODO: needs backend — store age or date of birth for walk-ins.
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

  const data = await apiRequest('/api/clinic/walk-in', {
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

export async function callNextPatient({ date } = {}) {
  const body = date ? { date } : {}
  const data = await apiRequest('/api/clinic/queue/call-next', {
    method: 'POST',
    body: JSON.stringify(body),
  })
  return adaptClinicDashboard(data)
}

export async function markNoShow({ date } = {}) {
  const body = date ? { date } : {}
  const data = await apiRequest('/api/clinic/queue/no-show', {
    method: 'POST',
    body: JSON.stringify(body),
  })
  return adaptClinicDashboard(data)
}

export async function finishCurrentPatient({ date } = {}) {
  const body = date ? { date } : {}
  const data = await apiRequest('/api/clinic/queue/finish', {
    method: 'POST',
    body: JSON.stringify(body),
  })
  return adaptClinicDashboard(data)
}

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

  return apiRequest('/api/clinic/settings', {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
}

export async function cancelClinicAppointment(appointmentId, reason = '') {
  const body = {}
  if (typeof reason === 'string' && reason.trim() !== '') {
    body.reason = reason.trim()
  }
  return apiRequest(
    `/api/appointments/${encodeURIComponent(appointmentId)}/cancel`,
    {
      method: 'PATCH',
      body: JSON.stringify(body),
    },
  )
}
