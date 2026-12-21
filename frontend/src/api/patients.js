import { getAuthSession } from '../utils/authApi'
import { formatPhoneForApi } from '../utils/authValidation'

/**
 * Patient profile API layer.
 *
 * Wired to backend /api/patients endpoints.
 * Response shape matches formatPatientRow() in backend/src/utils/clinic.js:
 * - id, userId, clinicId, fullName, phone, dateOfBirth, gender,
 *   preferredLanguage, messagingConsent, conditions, otherCondition,
 *   allergies, currentMedicines, bloodGroup, createdAt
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

function fromPatientResponse(row) {
  if (!row) return null
  return {
    id: row.id,
    userId: row.userId ?? null,
    clinicId: row.clinicId ?? null,
    fullName: row.fullName || '',
    phone: row.phone || '',
    dateOfBirth: row.dateOfBirth || '',
    gender: row.gender || '',
    preferredLanguage: row.preferredLanguage || 'en',
    messagingConsent: Boolean(row.messagingConsent),
    conditions: Array.isArray(row.conditions) ? [...row.conditions] : [],
    otherCondition: row.otherCondition || '',
    allergies: row.allergies || '',
    currentMedicines: row.currentMedicines || '',
    bloodGroup: row.bloodGroup || '',
    createdAt: row.createdAt || '',
  }
}

function toPatientPayload(payload = {}, { isUpdate = false } = {}) {
  const body = {
    fullName: typeof payload.fullName === 'string' ? payload.fullName.trim() : '',
    dateOfBirth:
      typeof payload.dateOfBirth === 'string' ? payload.dateOfBirth.trim() : '',
    gender:
      typeof payload.gender === 'string' ? payload.gender.trim().toLowerCase() : '',
    messagingConsent: Boolean(payload.messagingConsent),
    conditions: Array.isArray(payload.conditions) ? [...payload.conditions] : [],
    otherCondition:
      typeof payload.otherCondition === 'string'
        ? payload.otherCondition.trim()
        : '',
    allergies:
      typeof payload.allergies === 'string' ? payload.allergies.trim() : '',
    currentMedicines:
      typeof payload.currentMedicines === 'string'
        ? payload.currentMedicines.trim()
        : '',
    bloodGroup:
      typeof payload.bloodGroup === 'string' ? payload.bloodGroup.trim() : '',
  }

  if (typeof payload.phone === 'string' && payload.phone.trim() !== '') {
    body.phone = formatPhoneForApi(payload.phone)
  }

  if (isUpdate) {
    // On edit (PUT), always send the loaded patient's own preferredLanguage, never the account's.
    if (
      typeof payload.preferredLanguage === 'string' &&
      payload.preferredLanguage.trim() !== ''
    ) {
      body.preferredLanguage = payload.preferredLanguage.trim().toLowerCase()
    }
  } else {
    // On create (POST), fall back to the authenticated account's preferredLanguage.
    const accountLanguage = getAuthSession()?.user?.preferredLanguage
    body.preferredLanguage = (
      payload.preferredLanguage ||
      accountLanguage ||
      'en'
    )
      .trim()
      .toLowerCase()

    if (typeof payload.clinicId === 'string' && payload.clinicId.trim() !== '') {
      body.clinicId = payload.clinicId.trim()
    }
  }

  return body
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
  const data = await request('/api/patients', { method: 'GET' })
  return Array.isArray(data) ? data.map(fromPatientResponse) : []
}

export async function createPatient(payload) {
  const body = toPatientPayload(payload, { isUpdate: false })
  const data = await request('/api/patients', {
    method: 'POST',
    body: JSON.stringify(body),
  })
  return fromPatientResponse(data)
}

export async function updatePatient(id, payload) {
  const body = toPatientPayload(payload, { isUpdate: true })
  const data = await request(`/api/patients/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  })
  return fromPatientResponse(data)
}

export async function deletePatient(id) {
  try {
    return await request(`/api/patients/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
  } catch (error) {
    if (error.status === 409) {
      const conflictError = new Error(
        "This patient has appointments and can't be deleted.",
      )
      conflictError.status = 409
      conflictError.fieldErrors = error.fieldErrors || {}
      throw conflictError
    }
    throw error
  }
}
