import { getAuthSession } from '../utils/authApi'

/**
 * Clinic dashboard & slots API layer.
 *
 * Wired to:
 * - GET /api/clinic/dashboard (read-only)
 * - GET /api/clinic/slots
 * - POST /api/clinic/slots
 * - PATCH /api/clinic/slots/:id
 *
 * Field names match supabase/migrations/schema.sql,
 * 20261218053345_add_frontend_support_and_indexes.sql, and
 * backend/src/controllers/clinic.controller.js.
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
    // TODO: needs backend field — backend currently sets earlierToday[].doctor to clinic.name
    doctor: item.doctor || '',
    time: item.time || '',
    type: item.type || 'Online',
    reason: item.reason || 'Consultation',
    status: item.status || 'Done',
  }
}

function normalizeSlotRow(row) {
  return {
    id: row.id,
    clinic_id: row.clinic_id,
    template_id: row.template_id ?? null,
    staff_id: row.staff_id ?? null,
    slot_date: String(row.slot_date || '').slice(0, 10),
    start_time: String(row.start_time || ''),
    end_time: String(row.end_time || ''),
    max_patients: Number(row.max_patients) || 0,
    overflow_count: Number(row.overflow_count) || 0,
    booked_count: Number(row.booked_count) || 0,
    last_token_number: Number(row.last_token_number) || 0,
    status: row.status || 'open',
    created_at: row.created_at || '',
  }
}

/**
 * Adapts the GET /api/clinic/dashboard payload to the shape ClinicDashboardPage expects.
 */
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

export function getTodayIsoDate(referenceDate = new Date()) {
  const year = referenceDate.getFullYear()
  const month = String(referenceDate.getMonth() + 1).padStart(2, '0')
  const day = String(referenceDate.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function addDaysIso(isoDate, days) {
  const [y, m, d] = isoDate.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

export function formatSlotTimeLabel(timeStr = '') {
  const [hoursStr = '0', minutesStr = '0'] = String(timeStr).split(':')
  const hours24 = Number(hoursStr)
  const minutes = minutesStr.padStart(2, '0')
  if (Number.isNaN(hours24)) return timeStr
  const suffix = hours24 >= 12 ? 'PM' : 'AM'
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12
  return `${hours12}:${minutes} ${suffix}`
}

export function formatDayChipLabel(isoDate, todayIso) {
  if (isoDate === todayIso) return 'Today'
  if (isoDate === addDaysIso(todayIso, 1)) return 'Tomorrow'
  const [y, m, d] = isoDate.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  return date.toLocaleDateString('en-US', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
}

export function deriveTodayWorkingHours(slots = [], todayIso = '') {
  const activeToday = slots.filter(
    (slot) => slot.slot_date === todayIso && slot.status !== 'cancelled',
  )
  if (activeToday.length === 0) return ''

  let earliest = activeToday[0].start_time
  let latest = activeToday[0].end_time

  for (const slot of activeToday) {
    if (slot.start_time && slot.start_time < earliest) {
      earliest = slot.start_time
    }
    if (slot.end_time && slot.end_time > latest) {
      latest = slot.end_time
    }
  }

  return `${formatSlotTimeLabel(earliest)} – ${formatSlotTimeLabel(latest)}`
}

export function countOpenSlotsForDate(slots = [], targetDate = '') {
  return slots.filter(
    (slot) =>
      slot.slot_date === targetDate &&
      slot.status === 'open' &&
      slot.booked_count < slot.max_patients + slot.overflow_count,
  ).length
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
  return Array.isArray(data) ? data.map(normalizeSlotRow) : []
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

// TODO: wire to API — POST /api/clinic/queue/call-next
// TODO: wire to API — POST /api/clinic/queue/no-show
// TODO: wire to API — POST /api/clinic/queue/finish
// TODO: wire to API — POST /api/clinic/walk-in
// TODO: wire to API — PATCH /api/clinic/settings
