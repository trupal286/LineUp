import { query } from '../config/db.js'
import {
  CLINIC_ROLES,
  formatPatientRow,
  getTodayIsoDate,
  isValidIsoDate,
  isValidUuid,
  resolveClinic,
  resolveStaffClinic,
} from '../utils/clinic.js'
import { isValidPhone, normalizePhone } from '../utils/validation.js'

const ALLOWED_GENDERS = new Set(['male', 'female', 'other'])
const ALLOWED_LANGUAGES = new Set(['en', 'hi', 'gu'])
const ALLOWED_BLOOD_GROUPS = new Set([
  '',
  'A+',
  'A-',
  'B+',
  'B-',
  'AB+',
  'AB-',
  'O+',
  'O-',
])

const PATIENT_SELECT_COLUMNS = `
  id,
  user_id,
  clinic_id,
  full_name,
  phone,
  TO_CHAR(date_of_birth, 'YYYY-MM-DD') AS date_of_birth_str,
  gender,
  preferred_language,
  messaging_consent,
  conditions,
  other_condition,
  allergies,
  current_medicines,
  blood_group,
  created_at
`

function validatePatientPayload(body = {}, { isUpdate = false } = {}) {
  const errors = {}

  const fullName =
    typeof body.fullName === 'string' ? body.fullName.trim() : ''
  if (!fullName) {
    errors.fullName = 'Full name is required.'
  } else if (fullName.length < 2) {
    errors.fullName = 'Enter at least 2 characters for the full name.'
  } else if (fullName.length > 120) {
    errors.fullName = 'Full name must be 120 characters or fewer.'
  }

  const dateOfBirth =
    typeof body.dateOfBirth === 'string' ? body.dateOfBirth.trim() : ''
  if (!dateOfBirth) {
    errors.dateOfBirth = 'Date of birth is required.'
  } else if (!isValidIsoDate(dateOfBirth)) {
    errors.dateOfBirth = 'Enter a valid date of birth (YYYY-MM-DD).'
  } else if (dateOfBirth > getTodayIsoDate()) {
    errors.dateOfBirth = 'Date of birth cannot be in the future.'
  }

  const gender =
    typeof body.gender === 'string' ? body.gender.trim().toLowerCase() : ''
  if (!gender || !ALLOWED_GENDERS.has(gender)) {
    errors.gender = 'Gender must be male, female, or other.'
  }

  const messagingConsent = Boolean(body.messagingConsent)
  if (!isUpdate && !messagingConsent) {
    errors.messagingConsent =
      'Please agree to the consent terms before saving this patient profile.'
  }

  const preferredLanguage =
    typeof body.preferredLanguage === 'string' && body.preferredLanguage.trim()
      ? body.preferredLanguage.trim().toLowerCase()
      : 'en'
  if (!ALLOWED_LANGUAGES.has(preferredLanguage)) {
    errors.preferredLanguage = 'Preferred language must be en, hi, or gu.'
  }

  const bloodGroup =
    typeof body.bloodGroup === 'string' ? body.bloodGroup.trim().toUpperCase() : ''
  if (!ALLOWED_BLOOD_GROUPS.has(bloodGroup)) {
    errors.bloodGroup = 'Invalid blood group.'
  }

  const conditions = Array.isArray(body.conditions)
    ? body.conditions
        .map((item) => String(item || '').trim())
        .filter(Boolean)
        .slice(0, 20)
    : []

  const otherCondition =
    typeof body.otherCondition === 'string' ? body.otherCondition.trim() : ''
  const allergies =
    typeof body.allergies === 'string' ? body.allergies.trim() : ''
  const currentMedicines =
    typeof body.currentMedicines === 'string'
      ? body.currentMedicines.trim()
      : ''

  let phone = null
  if (typeof body.phone === 'string' && body.phone.trim() !== '') {
    if (!isValidPhone(body.phone)) {
      errors.phone = 'Enter a valid phone number (10 to 15 digits).'
    } else {
      phone = normalizePhone(body.phone)
    }
  }

  const clinicId =
    typeof body.clinicId === 'string' && body.clinicId.trim()
      ? body.clinicId.trim()
      : null

  return {
    errors,
    data: {
      fullName,
      phone,
      dateOfBirth,
      gender,
      preferredLanguage,
      messagingConsent,
      conditions,
      otherCondition,
      allergies,
      currentMedicines,
      bloodGroup,
      clinicId,
    },
  }
}

async function findAuthorizedPatient(patientId, auth) {
  if (CLINIC_ROLES.has(auth.role)) {
    const staffClinic = await resolveStaffClinic(auth.sub)
    if (!staffClinic) return { errorStatus: 403, errorMessage: 'No active clinic membership found.' }
    const res = await query(
      `SELECT ${PATIENT_SELECT_COLUMNS}
       FROM public.patients
       WHERE id = $1 AND clinic_id = $2
       LIMIT 1`,
      [patientId, staffClinic.id],
    )
    return { patient: res.rows[0] || null }
  }

  const res = await query(
    `SELECT ${PATIENT_SELECT_COLUMNS}
     FROM public.patients
     WHERE id = $1 AND user_id = $2
     LIMIT 1`,
    [patientId, auth.sub],
  )
  return { patient: res.rows[0] || null }
}

/**
 * GET /api/patients
 */
export async function listPatients(req, res, next) {
  try {
    if (CLINIC_ROLES.has(req.auth.role)) {
      const staffClinic = await resolveStaffClinic(req.auth.sub)
      if (!staffClinic) {
        return res
          .status(403)
          .json({ message: 'No active clinic membership found.' })
      }

      const search =
        typeof req.query.search === 'string' ? req.query.search.trim() : ''
      const params = [staffClinic.id]
      let searchSql = ''
      if (search) {
        params.push(`%${search}%`)
        searchSql = `AND (full_name ILIKE $2 OR phone ILIKE $2)`
      }

      const result = await query(
        `SELECT ${PATIENT_SELECT_COLUMNS}
         FROM public.patients
         WHERE clinic_id = $1 ${searchSql}
         ORDER BY created_at DESC`,
        params,
      )
      return res.status(200).json(result.rows.map(formatPatientRow))
    }

    const result = await query(
      `SELECT ${PATIENT_SELECT_COLUMNS}
       FROM public.patients
       WHERE user_id = $1
       ORDER BY created_at ASC`,
      [req.auth.sub],
    )
    return res.status(200).json(result.rows.map(formatPatientRow))
  } catch (error) {
    return next(error)
  }
}

/**
 * GET /api/patients/:id
 */
export async function getPatientById(req, res, next) {
  try {
    const { id } = req.params
    if (!isValidUuid(id)) {
      return res.status(400).json({ message: 'Invalid patient ID.' })
    }

    const { patient, errorStatus, errorMessage } = await findAuthorizedPatient(
      id,
      req.auth,
    )
    if (errorStatus) {
      return res.status(errorStatus).json({ message: errorMessage })
    }
    if (!patient) {
      return res.status(404).json({ message: 'Patient profile not found.' })
    }

    return res.status(200).json(formatPatientRow(patient))
  } catch (error) {
    return next(error)
  }
}

/**
 * POST /api/patients
 */
export async function createPatient(req, res, next) {
  try {
    const { errors, data } = validatePatientPayload(req.body)
    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ message: 'Validation failed.', errors })
    }

    const userRes = await query(
      `SELECT phone, preferred_language FROM public.users WHERE id = $1 LIMIT 1`,
      [req.auth.sub],
    )
    const authUser = userRes.rows[0]
    if (!authUser) {
      return res.status(401).json({ message: 'Authenticated user not found.' })
    }

    let targetClinicId = null
    let ownerUserId = req.auth.sub

    if (CLINIC_ROLES.has(req.auth.role)) {
      const staffClinic = await resolveStaffClinic(req.auth.sub, data.clinicId)
      if (!staffClinic) {
        return res
          .status(403)
          .json({ message: 'No active clinic membership found.' })
      }
      targetClinicId = staffClinic.id
      ownerUserId = isValidUuid(req.body?.userId) ? req.body.userId.trim() : null
    } else {
      const clinic = await resolveClinic(data.clinicId)
      targetClinicId = clinic?.id || null
    }

    const resolvedPhone = data.phone || authUser.phone
    if (!resolvedPhone) {
      return res.status(400).json({
        message: 'Validation failed.',
        errors: { phone: 'Phone number is required.' },
      })
    }

    const preferredLanguage =
      data.preferredLanguage || authUser.preferred_language || 'en'

    const insertRes = await query(
      `INSERT INTO public.patients (
         user_id,
         clinic_id,
         full_name,
         phone,
         date_of_birth,
         gender,
         preferred_language,
         messaging_consent,
         conditions,
         other_condition,
         allergies,
         current_medicines,
         blood_group
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING ${PATIENT_SELECT_COLUMNS}`,
      [
        ownerUserId,
        targetClinicId,
        data.fullName,
        resolvedPhone,
        data.dateOfBirth,
        data.gender,
        preferredLanguage,
        data.messagingConsent,
        data.conditions,
        data.otherCondition,
        data.allergies,
        data.currentMedicines,
        data.bloodGroup,
      ],
    )

    return res.status(201).json(formatPatientRow(insertRes.rows[0]))
  } catch (error) {
    if (error.code === '23503') {
      return res.status(400).json({ message: 'Invalid clinic or user reference.' })
    }
    return next(error)
  }
}

/**
 * PUT /api/patients/:id
 */
export async function updatePatient(req, res, next) {
  try {
    const { id } = req.params
    if (!isValidUuid(id)) {
      return res.status(400).json({ message: 'Invalid patient ID.' })
    }

    const { patient, errorStatus, errorMessage } = await findAuthorizedPatient(
      id,
      req.auth,
    )
    if (errorStatus) {
      return res.status(errorStatus).json({ message: errorMessage })
    }
    if (!patient) {
      return res.status(404).json({ message: 'Patient profile not found.' })
    }

    const { errors, data } = validatePatientPayload(req.body, { isUpdate: true })
    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ message: 'Validation failed.', errors })
    }

    const updateRes = await query(
      `UPDATE public.patients
       SET full_name = $1,
           phone = COALESCE($2, phone),
           date_of_birth = $3,
           gender = $4,
           preferred_language = $5,
           messaging_consent = $6,
           conditions = $7,
           other_condition = $8,
           allergies = $9,
           current_medicines = $10,
           blood_group = $11
       WHERE id = $12
       RETURNING ${PATIENT_SELECT_COLUMNS}`,
      [
        data.fullName,
        data.phone,
        data.dateOfBirth,
        data.gender,
        data.preferredLanguage || patient.preferred_language,
        data.messagingConsent,
        data.conditions,
        data.otherCondition,
        data.allergies,
        data.currentMedicines,
        data.bloodGroup,
        patient.id,
      ],
    )

    return res.status(200).json(formatPatientRow(updateRes.rows[0]))
  } catch (error) {
    return next(error)
  }
}

/**
 * DELETE /api/patients/:id
 */
export async function deletePatient(req, res, next) {
  try {
    const { id } = req.params
    if (!isValidUuid(id)) {
      return res.status(400).json({ message: 'Invalid patient ID.' })
    }

    const { patient, errorStatus, errorMessage } = await findAuthorizedPatient(
      id,
      req.auth,
    )
    if (errorStatus) {
      return res.status(errorStatus).json({ message: errorMessage })
    }
    if (!patient) {
      return res.status(404).json({ message: 'Patient profile not found.' })
    }

    await query(`DELETE FROM public.patients WHERE id = $1`, [patient.id])
    return res.status(200).json({ deleted: true, id: patient.id })
  } catch (error) {
    if (error.code === '23503') {
      return res.status(409).json({
        message:
          'Cannot delete a patient profile that already has appointments.',
      })
    }
    return next(error)
  }
}
