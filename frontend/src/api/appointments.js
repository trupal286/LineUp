/**
 * Appointments & Slots API layer.
 *
 * All field names, data types and allowed status values are taken directly from
 * supabase/migrations/schema.sql:
 * - public.slots: id, clinic_id, template_id, staff_id, slot_date, start_time,
 *   end_time, max_patients, overflow_count, booked_count, last_token_number, status
 *   ('open' | 'full' | 'in_progress' | 'closed' | 'cancelled')
 * - public.appointments: id, clinic_id, slot_id, patient_id, booking_type
 *   ('scheduled' | 'same_day' | 'walk_in'), status
 *   ('booked' | 'checked_in' | 'completed' | 'cancelled' | 'rescheduled' | 'no_show'),
 *   has_infectious_symptoms (boolean)
 * - public.queue_tokens: id, clinic_id, slot_id, patient_id, appointment_id,
 *   token_number, token_code, priority, lane ('general' | 'isolation'), status,
 *   issued_via, estimated_wait_minutes, issued_at
 *
 * TODO: replace with real API endpoints (GET /api/slots?date=YYYY-MM-DD and POST /api/appointments).
 * Never log patient or health data to the console and never store it in localStorage.
 */

const DEFAULT_CLINIC_ID = 'clinic-lineup-default'

function formatLocalIsoDate(date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function formatDayChipLabel(date) {
  const weekday = date.toLocaleDateString('en-US', { weekday: 'short' })
  const day = date.getDate()
  const month = date.toLocaleDateString('en-US', { month: 'short' })
  return `${weekday} ${day} ${month}`
}

export function getBookableDays(referenceDate = new Date()) {
  const base = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
  )

  return [0, 1, 2].map((offset) => {
    const dayDate = new Date(base)
    dayDate.setDate(base.getDate() + offset)
    const slot_date = formatLocalIsoDate(dayDate)

    let label = formatDayChipLabel(dayDate)
    if (offset === 0) label = 'Today'
    if (offset === 1) label = 'Tomorrow'

    return {
      offset,
      slot_date,
      label,
      isToday: offset === 0,
    }
  })
}

export function isSlotTimePassed(slot_date, start_time, now = new Date()) {
  const todayIso = formatLocalIsoDate(now)
  if (slot_date !== todayIso) return false

  const [hoursStr = '0', minutesStr = '0'] = String(start_time).split(':')
  const slotMinutes = Number(hoursStr) * 60 + Number(minutesStr)
  const nowMinutes = now.getHours() * 60 + now.getMinutes()
  return slotMinutes <= nowMinutes
}

export function formatSlotTime(start_time) {
  const [hoursStr = '0', minutesStr = '0'] = String(start_time).split(':')
  const hours24 = Number(hoursStr)
  const minutes = minutesStr.padStart(2, '0')
  const suffix = hours24 >= 12 ? 'PM' : 'AM'
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12
  return `${hours12}:${minutes} ${suffix}`
}

function buildSeedSlotsForDays() {
  const days = getBookableDays()
  const windows = [
    { start_time: '09:00:00', end_time: '09:30:00', max_patients: 8 },
    { start_time: '10:30:00', end_time: '11:00:00', max_patients: 8 },
    { start_time: '11:30:00', end_time: '12:00:00', max_patients: 8 },
    { start_time: '14:00:00', end_time: '14:30:00', max_patients: 8 },
    { start_time: '15:30:00', end_time: '16:00:00', max_patients: 8 },
    { start_time: '17:00:00', end_time: '17:30:00', max_patients: 8 },
    { start_time: '18:30:00', end_time: '19:00:00', max_patients: 8 },
  ]

  const slotsByDate = {}

  days.forEach((day, dayIndex) => {
    slotsByDate[day.slot_date] = windows.map((win, idx) => {
      const isMarkedFull =
        (dayIndex === 0 && idx === 3) || (dayIndex === 1 && idx === 1)
      const booked_count = isMarkedFull
        ? win.max_patients
        : (dayIndex + idx * 2) % 6

      return {
        id: `slot-${day.slot_date}-${win.start_time.slice(0, 5)}`,
        clinic_id: DEFAULT_CLINIC_ID,
        template_id: null,
        staff_id: null,
        slot_date: day.slot_date,
        start_time: win.start_time,
        end_time: win.end_time,
        max_patients: win.max_patients,
        overflow_count: 0,
        booked_count,
        last_token_number: booked_count,
        status: isMarkedFull ? 'full' : 'open',
        created_at: new Date().toISOString(),
      }
    })
  })

  return slotsByDate
}

let inMemorySlotsByDate = buildSeedSlotsForDays()
let inMemoryAppointments = []
let nextAppointmentSeq = 1

function simulateNetworkDelay(ms = 220) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

export async function getSlots(slotDate) {
  // TODO: replace with real API: return request(`/api/slots?date=${encodeURIComponent(slotDate)}`)
  await simulateNetworkDelay(200)

  if (!inMemorySlotsByDate[slotDate]) {
    return []
  }

  return inMemorySlotsByDate[slotDate].map((slot) => ({ ...slot }))
}

export async function createAppointment(payload) {
  // TODO: replace with real API: return request('/api/appointments', { method: 'POST', body: JSON.stringify(payload) })
  await simulateNetworkDelay(280)

  const {
    clinic_id = DEFAULT_CLINIC_ID,
    slot_id,
    patient_id,
    booking_type,
    has_infectious_symptoms,
  } = payload

  let targetDate = null
  let targetSlot = null

  for (const [dateKey, slotList] of Object.entries(inMemorySlotsByDate)) {
    const found = slotList.find((slot) => slot.id === slot_id)
    if (found) {
      targetDate = dateKey
      targetSlot = found
      break
    }
  }

  if (!targetSlot) {
    const error = new Error('Selected slot was not found.')
    error.status = 404
    throw error
  }

  if (
    targetSlot.status !== 'open' ||
    targetSlot.booked_count >=
      targetSlot.max_patients + targetSlot.overflow_count
  ) {
    const error = new Error(
      'This slot was just taken. Please select another time.',
    )
    error.status = 409
    throw error
  }

  const duplicateActive = inMemoryAppointments.some(
    (appt) =>
      appt.slot_id === slot_id &&
      appt.patient_id === patient_id &&
      ['booked', 'checked_in', 'completed'].includes(appt.status),
  )

  if (duplicateActive) {
    const error = new Error(
      'This patient already has an appointment in the selected slot.',
    )
    error.status = 409
    throw error
  }

  const nextBookedCount = targetSlot.booked_count + 1
  const nextTokenNumber = targetSlot.last_token_number + 1
  const totalCapacity = targetSlot.max_patients + targetSlot.overflow_count
  const updatedSlot = {
    ...targetSlot,
    booked_count: nextBookedCount,
    last_token_number: nextTokenNumber,
    status: nextBookedCount >= totalCapacity ? 'full' : 'open',
  }

  inMemorySlotsByDate[targetDate] = inMemorySlotsByDate[targetDate].map(
    (slot) => (slot.id === slot_id ? updatedSlot : slot),
  )

  const nowIso = new Date().toISOString()
  const appointmentId = `appt-${nextAppointmentSeq++}`
  const appointment = {
    id: appointmentId,
    clinic_id,
    slot_id,
    patient_id,
    booking_type,
    status: 'booked',
    has_infectious_symptoms: Boolean(has_infectious_symptoms),
    rescheduled_from_id: null,
    cancellation_reason: null,
    booked_by_user_id: null,
    created_at: nowIso,
    updated_at: nowIso,
  }

  inMemoryAppointments = [...inMemoryAppointments, appointment]

  const slotHour = targetSlot.start_time.slice(0, 2)
  const queue_token = {
    id: `tok-${appointmentId}`,
    clinic_id,
    slot_id,
    patient_id,
    appointment_id: appointmentId,
    token_number: nextTokenNumber,
    token_code: `T${slotHour}-${String(nextTokenNumber).padStart(2, '0')}`,
    priority: 'normal',
    lane: has_infectious_symptoms ? 'isolation' : 'general',
    status: 'booked',
    issued_via: 'online',
    estimated_wait_minutes: Math.max(0, (nextTokenNumber - 1) * 7),
    issued_at: nowIso,
  }

  return {
    appointment,
    queue_token,
    slot: updatedSlot,
  }
}
