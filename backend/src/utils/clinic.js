import { query } from '../config/db.js'

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/

export const CLINIC_ROLES = new Set(['admin', 'receptionist', 'doctor'])

export function isValidUuid(value) {
  return typeof value === 'string' && UUID_PATTERN.test(value.trim())
}

export function isValidIsoDate(value) {
  if (typeof value !== 'string' || !ISO_DATE_PATTERN.test(value.trim())) {
    return false
  }
  const [year, month, day] = value.trim().split('-').map(Number)
  const check = new Date(Date.UTC(year, month - 1, day))
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  )
}

export function normalizeTimeString(value) {
  if (typeof value !== 'string') return null
  const match = value.trim().match(TIME_PATTERN)
  if (!match) return null
  return `${match[1]}:${match[2]}:${match[3] || '00'}`
}

export function getTodayIsoDate() {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function computeAgeYears(dateOfBirth) {
  if (!dateOfBirth) return null
  const raw =
    dateOfBirth instanceof Date
      ? dateOfBirth.toISOString().slice(0, 10)
      : String(dateOfBirth).slice(0, 10)
  if (!ISO_DATE_PATTERN.test(raw)) return null

  const [y, m, d] = raw.split('-').map(Number)
  const now = new Date()
  let age = now.getFullYear() - y
  if (
    now.getMonth() + 1 < m ||
    (now.getMonth() + 1 === m && now.getDate() < d)
  ) {
    age -= 1
  }
  return age >= 0 ? age : null
}

/**
 * Resolves a clinic by UUID, or falls back to the active default clinic when
 * omitted or passed the frontend placeholder ('clinic-lineup-default').
 */
export async function resolveClinic(requestedClinicId = null, db = { query }) {
  if (requestedClinicId && isValidUuid(requestedClinicId)) {
    const res = await db.query(
      `SELECT id, name, phone, address, qr_join_slug, default_consult_minutes,
              cancel_cutoff_minutes, no_show_grace_minutes, notify_when_patients_left,
              online_booking_enabled, on_break, break_message, is_active, created_at
       FROM public.clinics
       WHERE id = $1 AND is_active = TRUE
       LIMIT 1`,
      [requestedClinicId.trim()],
    )
    return res.rows[0] || null
  }

  const res = await db.query(
    `SELECT id, name, phone, address, qr_join_slug, default_consult_minutes,
            cancel_cutoff_minutes, no_show_grace_minutes, notify_when_patients_left,
            online_booking_enabled, on_break, break_message, is_active, created_at
     FROM public.clinics
     WHERE is_active = TRUE
     ORDER BY created_at ASC
     LIMIT 1`,
  )
  return res.rows[0] || null
}

/**
 * Resolves the active clinic membership for a clinic staff user.
 * Falls back to the default active clinic if the staff user has no explicit clinic_staff row yet.
 */
export async function resolveStaffClinic(userId, requestedClinicId = null) {
  const params = [userId]
  let clinicFilter = ''
  if (requestedClinicId && isValidUuid(requestedClinicId)) {
    params.push(requestedClinicId.trim())
    clinicFilter = 'AND c.id = $2'
  }

  const res = await query(
    `SELECT cs.id AS staff_id, cs.staff_role, c.*
     FROM public.clinic_staff cs
     JOIN public.clinics c ON c.id = cs.clinic_id
     WHERE cs.user_id = $1
       AND cs.is_active = TRUE
       AND c.is_active = TRUE
       ${clinicFilter}
     ORDER BY cs.created_at ASC
     LIMIT 1`,
    params,
  )

  if (res.rows[0]) {
    return res.rows[0]
  }

  return null
}

export function formatSlotRow(row) {
  if (!row) return null
  return {
    id: row.id,
    clinic_id: row.clinic_id,
    template_id: row.template_id,
    staff_id: row.staff_id,
    slot_date: row.slot_date_str || row.slot_date,
    start_time: row.start_time_str || row.start_time,
    end_time: row.end_time_str || row.end_time,
    max_patients: row.max_patients,
    overflow_count: row.overflow_count,
    booked_count: row.booked_count,
    last_token_number: row.last_token_number,
    status: row.status,
    created_at: row.created_at,
  }
}

export function formatPatientRow(row) {
  if (!row) return null
  return {
    id: row.id,
    userId: row.user_id,
    clinicId: row.clinic_id,
    fullName: row.full_name,
    phone: row.phone,
    dateOfBirth: row.date_of_birth_str ?? row.date_of_birth ?? '',
    gender: row.gender || '',
    preferredLanguage: row.preferred_language || 'en',
    messagingConsent: Boolean(row.messaging_consent),
    conditions: Array.isArray(row.conditions) ? row.conditions : [],
    otherCondition: row.other_condition || '',
    allergies: row.allergies || '',
    currentMedicines: row.current_medicines || '',
    bloodGroup: row.blood_group || '',
    createdAt: row.created_at,
  }
}
