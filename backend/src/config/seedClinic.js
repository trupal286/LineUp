import bcrypt from 'bcryptjs'
import { withTransaction } from './db.js'

const DEFAULT_CLINIC = {
  name: 'LineUp Care Clinic',
  phone: '+91 98200 11223',
  address: 'CG Road, Ahmedabad',
  qrJoinSlug: 'lineup-care-clinic',
  defaultConsultMinutes: 7,
}

export function getFixedClinicCredentials() {
  return {
    email: (process.env.CLINIC_LOGIN_EMAIL || 'clinic@lineup.com')
      .trim()
      .toLowerCase(),
    phone: (process.env.CLINIC_LOGIN_PHONE || '9820011223').trim(),
    password: process.env.CLINIC_LOGIN_PASSWORD || 'Clinic@123',
    fullName: process.env.CLINIC_LOGIN_NAME || 'LineUp Care Clinic Admin',
  }
}

/**
 * Idempotently ensures a default clinic, fixed clinic admin user/password,
 * and clinic_staff membership exist in PostgreSQL.
 */
export async function ensureFixedClinicAccount() {
  const creds = getFixedClinicCredentials()
  const passwordHash = await bcrypt.hash(creds.password, 10)

  return withTransaction(async (client) => {
    let clinicRes = await client.query(
      `SELECT id FROM public.clinics WHERE is_active = TRUE ORDER BY created_at ASC LIMIT 1`,
    )

    if (!clinicRes.rows[0]) {
      clinicRes = await client.query(
        `INSERT INTO public.clinics (
           name,
           phone,
           address,
           qr_join_slug,
           default_consult_minutes
         )
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [
          DEFAULT_CLINIC.name,
          DEFAULT_CLINIC.phone,
          DEFAULT_CLINIC.address,
          DEFAULT_CLINIC.qrJoinSlug,
          DEFAULT_CLINIC.defaultConsultMinutes,
        ],
      )
    }

    const clinicId = clinicRes.rows[0].id

    const existingUser = await client.query(
      `SELECT id
       FROM public.users
       WHERE LOWER(email) = $1 OR phone = $2
       LIMIT 1`,
      [creds.email, creds.phone],
    )

    let userId
    if (existingUser.rows[0]) {
      const updatedUser = await client.query(
        `UPDATE public.users
         SET email = $1,
             phone = $2,
             password_hash = $3,
             full_name = $4,
             role = 'admin',
             is_active = TRUE
         WHERE id = $5
         RETURNING id`,
        [creds.email, creds.phone, passwordHash, creds.fullName, existingUser.rows[0].id],
      )
      userId = updatedUser.rows[0].id
    } else {
      const insertedUser = await client.query(
        `INSERT INTO public.users (
           phone,
           email,
           password_hash,
           full_name,
           role,
           is_active
         )
         VALUES ($1, $2, $3, $4, 'admin', TRUE)
         RETURNING id`,
        [creds.phone, creds.email, passwordHash, creds.fullName],
      )
      userId = insertedUser.rows[0].id
    }

    await client.query(
      `INSERT INTO public.clinic_staff (clinic_id, user_id, staff_role, is_active)
       VALUES ($1, $2, 'admin', TRUE)
       ON CONFLICT (clinic_id, user_id)
       DO UPDATE SET staff_role = 'admin', is_active = TRUE`,
      [clinicId, userId],
    )

    await client.query(
      `UPDATE public.patients
       SET clinic_id = $1
       WHERE clinic_id IS NULL`,
      [clinicId],
    )

    return { clinicId, userId, email: creds.email, phone: creds.phone }
  })
}
