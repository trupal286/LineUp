import bcrypt from 'bcryptjs'
import { query, withTransaction } from '../config/db.js'
import { signAuthToken } from '../middleware/auth.middleware.js'
import { resolveClinic } from '../utils/clinic.js'
import {
  validateLoginPayload,
  validateSignupPayload,
} from '../utils/validation.js'

const CLINIC_ROLES = new Set(['admin', 'receptionist', 'doctor'])

function formatUser(row) {
  return {
    id: row.id,
    phone: row.phone,
    email: row.email,
    notifyByEmail: row.notify_by_email ?? true,
    notifyBySms: row.notify_by_sms ?? true,
    fullName: row.full_name,
    role: row.role,
    preferredLanguage: row.preferred_language,
    isActive: row.is_active,
    createdAt: row.created_at,
  }
}

function formatPatient(row) {
  if (!row) return null
  return {
    id: row.id,
    userId: row.user_id,
    clinicId: row.clinic_id,
    fullName: row.full_name,
    phone: row.phone,
    dateOfBirth: row.date_of_birth,
    gender: row.gender,
    preferredLanguage: row.preferred_language,
    messagingConsent: row.messaging_consent,
    createdAt: row.created_at,
  }
}

function isRoleAuthorized(requestedRole, actualRole) {
  if (!requestedRole) return true
  if (requestedRole === 'clinic') return CLINIC_ROLES.has(actualRole)
  return requestedRole === actualRole
}

/**
 * POST /api/auth/signup
 * Creates a patient user account and linked patient profile in one transaction.
 */
export async function signup(req, res, next) {
  try {
    const { errors, data } = validateSignupPayload(req.body)
    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ message: 'Validation failed.', errors })
    }

    const passwordHash = await bcrypt.hash(data.password, 10)

    const { user, patient } = await withTransaction(async (client) => {
      const userInsert = await client.query(
        `INSERT INTO public.users (
           phone,
           email,
           password_hash,
           full_name,
           role,
           preferred_language
         )
         VALUES ($1, $2, $3, $4, 'patient', $5)
         RETURNING id, phone, email, full_name, role, preferred_language, is_active, notify_by_email, notify_by_sms, created_at`,
        [
          data.phone,
          data.email,
          passwordHash,
          data.fullName,
          data.preferredLanguage,
        ],
      )

      const createdUser = userInsert.rows[0]
      const clinic = await resolveClinic(data.clinicId, client)
      const resolvedClinicId = clinic?.id || null

      const patientInsert = await client.query(
        `INSERT INTO public.patients (
           user_id,
           clinic_id,
           full_name,
           phone,
           date_of_birth,
           gender,
           preferred_language,
           messaging_consent
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id, user_id, clinic_id, full_name, phone, date_of_birth, gender, preferred_language, messaging_consent, created_at`,
        [
          createdUser.id,
          resolvedClinicId,
          data.fullName,
          data.phone,
          data.dateOfBirth,
          data.gender,
          data.preferredLanguage,
          data.consent,
        ],
      )

      return {
        user: createdUser,
        patient: patientInsert.rows[0],
      }
    })

    const token = signAuthToken({
      sub: user.id,
      role: user.role,
      patientId: patient.id,
    })

    return res.status(201).json({
      message: 'Account created successfully.',
      token,
      user: formatUser(user),
      patient: formatPatient(patient),
    })
  } catch (error) {
    if (error.code === '23505') {
      const detail = String(error.detail || '')
      const field = detail.includes('(email)') ? 'email' : 'phone'
      return res.status(409).json({
        message:
          field === 'email'
            ? 'An account with this email already exists.'
            : 'An account with this phone number already exists.',
        errors: {
          [field]:
            field === 'email'
              ? 'Email is already registered.'
              : 'Phone number is already registered.',
        },
      })
    }

    if (error.code === '23503') {
      return res.status(400).json({
        message: 'Invalid clinic reference.',
      })
    }

    return next(error)
  }
}

/**
 * POST /api/auth/login
 * Authenticates a patient or clinic staff user by email or phone and password.
 */
export async function login(req, res, next) {
  try {
    const { errors, data } = validateLoginPayload(req.body)
    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ message: 'Validation failed.', errors })
    }

    const userResult = await query(
      `SELECT id, phone, email, password_hash, full_name, role, preferred_language, is_active, notify_by_email, notify_by_sms, created_at
       FROM public.users
       WHERE ${data.isEmail ? 'LOWER(email) = $1' : 'phone = $1'}
       LIMIT 1`,
      [data.identifier],
    )

    const user = userResult.rows[0]
    if (!user || !user.password_hash) {
      return res.status(401).json({ message: 'Invalid credentials.' })
    }

    const passwordMatches = await bcrypt.compare(
      data.password,
      user.password_hash,
    )
    if (!passwordMatches) {
      return res.status(401).json({ message: 'Invalid credentials.' })
    }

    if (!user.is_active) {
      return res.status(403).json({ message: 'This account is inactive.' })
    }

    if (!isRoleAuthorized(data.role, user.role)) {
      return res.status(403).json({
        message:
          data.role === 'patient'
            ? 'Please use the Clinic portal to sign in with a staff account.'
            : 'Please use the Patient portal to sign in with a patient account.',
      })
    }

    let patient = null
    let clinicStaff = []

    if (user.role === 'patient') {
      const patientResult = await query(
        `SELECT id, user_id, clinic_id, full_name, phone, date_of_birth, gender, preferred_language, messaging_consent, created_at
         FROM public.patients
         WHERE user_id = $1
         LIMIT 1`,
        [user.id],
      )
      patient = formatPatient(patientResult.rows[0])
    } else {
      const staffResult = await query(
        `SELECT cs.id, cs.clinic_id, cs.staff_role, c.name AS clinic_name, c.qr_join_slug
         FROM public.clinic_staff cs
         JOIN public.clinics c ON c.id = cs.clinic_id
         WHERE cs.user_id = $1 AND cs.is_active = TRUE AND c.is_active = TRUE`,
        [user.id],
      )
      clinicStaff = staffResult.rows.map((row) => ({
        id: row.id,
        clinicId: row.clinic_id,
        clinicName: row.clinic_name,
        qrJoinSlug: row.qr_join_slug,
        staffRole: row.staff_role,
      }))
    }

    const token = signAuthToken({
      sub: user.id,
      role: user.role,
      patientId: patient?.id || null,
    })

    return res.status(200).json({
      message: 'Login successful.',
      token,
      user: formatUser(user),
      patient,
      clinicStaff,
    })
  } catch (error) {
    return next(error)
  }
}

/**
 * GET /api/auth/me
 * Returns the authenticated user's profile.
 */
export async function me(req, res, next) {
  try {
    const userResult = await query(
      `SELECT id, phone, email, full_name, role, preferred_language, is_active, notify_by_email, notify_by_sms, created_at
       FROM public.users
       WHERE id = $1
       LIMIT 1`,
      [req.auth.sub],
    )

    const user = userResult.rows[0]
    if (!user || !user.is_active) {
      return res.status(401).json({ message: 'Account not found or inactive.' })
    }

    let patient = null
    if (user.role === 'patient') {
      const patientResult = await query(
        `SELECT id, user_id, clinic_id, full_name, phone, date_of_birth, gender, preferred_language, messaging_consent, created_at
         FROM public.patients
         WHERE user_id = $1
         LIMIT 1`,
        [user.id],
      )
      patient = formatPatient(patientResult.rows[0])
    }

    return res.status(200).json({
      user: formatUser(user),
      patient,
    })
  } catch (error) {
    return next(error)
  }
}
