import { getAuthSession } from '../utils/authApi'

/**
 * Patient profile API layer.
 *
 * Field names are aligned with public.patients in supabase/migrations/schema.sql:
 * - id, userId, clinicId, fullName, phone, dateOfBirth, gender,
 *   preferredLanguage, messagingConsent, createdAt
 * Plus optional clinical intake fields:
 * - conditions, otherCondition, allergies, currentMedicines, bloodGroup
 *
 * TODO: replace with real API endpoints (/api/patients) once backend routes exist.
 * Note: Stored strictly in memory (never in localStorage) and never logged to console.
 */

let inMemoryPatients = []
let nextMockId = 1

function simulateNetworkDelay(ms = 220) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

function getCurrentOwnerId() {
  return getAuthSession()?.user?.id || 'anonymous'
}

function parseDobParts(dateOfBirth) {
  if (!dateOfBirth) return null

  if (dateOfBirth instanceof Date) {
    if (Number.isNaN(dateOfBirth.getTime())) return null
    return {
      year: dateOfBirth.getFullYear(),
      month: dateOfBirth.getMonth() + 1,
      day: dateOfBirth.getDate(),
    }
  }

  const raw = String(dateOfBirth).trim()
  if (!raw) return null

  const isoMatch = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  const dmyMatch = !isoMatch && raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/)

  let year
  let month
  let day

  if (isoMatch) {
    year = Number(isoMatch[1])
    month = Number(isoMatch[2])
    day = Number(isoMatch[3])
  } else if (dmyMatch) {
    day = Number(dmyMatch[1])
    month = Number(dmyMatch[2])
    year = Number(dmyMatch[3])
  } else {
    const parsed = new Date(raw)
    if (Number.isNaN(parsed.getTime())) return null
    year = parsed.getFullYear()
    month = parsed.getMonth() + 1
    day = parsed.getDate()
  }

  const check = new Date(year, month - 1, day)
  if (
    check.getFullYear() !== year ||
    check.getMonth() !== month - 1 ||
    check.getDate() !== day
  ) {
    return null
  }

  return { year, month, day }
}

export function calculateAge(dateOfBirth) {
  const dob = parseDobParts(dateOfBirth)
  if (!dob) return null

  const today = new Date()
  const todayYear = today.getFullYear()
  const todayMonth = today.getMonth() + 1
  const todayDay = today.getDate()

  let years = todayYear - dob.year
  if (
    todayMonth < dob.month ||
    (todayMonth === dob.month && todayDay < dob.day)
  ) {
    years -= 1
  }

  if (years < 0) return null

  if (years >= 1) {
    return `${years} ${years === 1 ? 'yr' : 'yrs'}`
  }

  let months = (todayYear - dob.year) * 12 + (todayMonth - dob.month)
  if (todayDay < dob.day) {
    months -= 1
  }

  if (months < 0) return null
  return `${months} mo`
}

export function getInitials(fullName = '') {
  const parts = fullName.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

export async function getPatients() {
  // TODO: replace with real API: return request('/api/patients', { headers: authHeaders() })
  await simulateNetworkDelay(180)
  const ownerId = getCurrentOwnerId()
  return inMemoryPatients
    .filter((patient) => patient.ownerId === ownerId)
    .map((patient) => ({ ...patient, conditions: [...(patient.conditions || [])] }))
}

export async function createPatient(payload) {
  // TODO: replace with real API: return request('/api/patients', { method: 'POST', body: JSON.stringify(payload) })
  await simulateNetworkDelay(260)
  const session = getAuthSession()
  const ownerId = getCurrentOwnerId()

  const record = {
    id: `patient-${nextMockId++}`,
    ownerId,
    userId: session?.user?.id || null,
    clinicId: session?.patient?.clinicId || null,
    fullName: payload.fullName.trim(),
    phone: payload.phone || session?.user?.phone || '',
    dateOfBirth: payload.dateOfBirth,
    gender: payload.gender,
    preferredLanguage: session?.user?.preferredLanguage || 'en',
    messagingConsent: Boolean(payload.messagingConsent),
    conditions: Array.isArray(payload.conditions) ? [...payload.conditions] : [],
    otherCondition: (payload.otherCondition || '').trim(),
    allergies: (payload.allergies || '').trim(),
    currentMedicines: (payload.currentMedicines || '').trim(),
    bloodGroup: payload.bloodGroup || '',
    createdAt: new Date().toISOString(),
  }

  inMemoryPatients = [...inMemoryPatients, record]
  return { ...record, conditions: [...record.conditions] }
}

export async function updatePatient(id, payload) {
  // TODO: replace with real API: return request(`/api/patients/${id}`, { method: 'PUT', body: JSON.stringify(payload) })
  await simulateNetworkDelay(260)
  const ownerId = getCurrentOwnerId()
  const existingIndex = inMemoryPatients.findIndex(
    (patient) => patient.id === id && patient.ownerId === ownerId,
  )

  if (existingIndex === -1) {
    const error = new Error('Patient profile not found.')
    error.status = 404
    throw error
  }

  const existing = inMemoryPatients[existingIndex]
  const updated = {
    ...existing,
    fullName: payload.fullName.trim(),
    dateOfBirth: payload.dateOfBirth,
    gender: payload.gender,
    messagingConsent: Boolean(payload.messagingConsent),
    conditions: Array.isArray(payload.conditions) ? [...payload.conditions] : [],
    otherCondition: (payload.otherCondition || '').trim(),
    allergies: (payload.allergies || '').trim(),
    currentMedicines: (payload.currentMedicines || '').trim(),
    bloodGroup: payload.bloodGroup || '',
  }

  inMemoryPatients = inMemoryPatients.map((patient, idx) =>
    idx === existingIndex ? updated : patient,
  )

  return { ...updated, conditions: [...updated.conditions] }
}

export async function deletePatient(id) {
  // TODO: replace with real API: return request(`/api/patients/${id}`, { method: 'DELETE' })
  await simulateNetworkDelay(220)
  const ownerId = getCurrentOwnerId()
  const exists = inMemoryPatients.some(
    (patient) => patient.id === id && patient.ownerId === ownerId,
  )

  if (!exists) {
    const error = new Error('Patient profile not found.')
    error.status = 404
    throw error
  }

  inMemoryPatients = inMemoryPatients.filter(
    (patient) => !(patient.id === id && patient.ownerId === ownerId),
  )

  return { deleted: true, id }
}
