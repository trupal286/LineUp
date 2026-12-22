import bcrypt from 'bcryptjs'
import { withTransaction } from './db.js'

const DEFAULT_CLINIC = {
  name: 'LineUp Care Clinic',
  phone: '+91 98200 11223',
  address: 'CG Road, Ahmedabad',
  qrJoinSlug: 'lineup-care-clinic',
  defaultConsultMinutes: 7,
  cancelCutoffMinutes: 30,
}

const DEFAULT_DAILY_WINDOWS = [
  { start: '09:00:00', end: '09:30:00', max: 8, label: '09:00 AM' },
  { start: '10:30:00', end: '11:00:00', max: 8, label: '10:30 AM' },
  { start: '11:30:00', end: '12:00:00', max: 8, label: '11:30 AM' },
  { start: '14:00:00', end: '14:30:00', max: 8, label: '02:00 PM' },
  { start: '15:30:00', end: '16:00:00', max: 8, label: '03:30 PM' },
  { start: '17:00:00', end: '17:30:00', max: 8, label: '05:00 PM' },
  { start: '18:30:00', end: '19:00:00', max: 8, label: '06:30 PM' },
]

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
 * Idempotently ensures a default clinic, 7 daily slot templates, fixed clinic
 * admin user/password, and clinic_staff membership exist in PostgreSQL.
 */
export async function ensureFixedClinicAccount() {
  const creds = getFixedClinicCredentials()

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
           default_consult_minutes,
           cancel_cutoff_minutes
         )
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id`,
        [
          DEFAULT_CLINIC.name,
          DEFAULT_CLINIC.phone,
          DEFAULT_CLINIC.address,
          DEFAULT_CLINIC.qrJoinSlug,
          DEFAULT_CLINIC.defaultConsultMinutes,
          DEFAULT_CLINIC.cancelCutoffMinutes,
        ],
      )
    }

    const clinicId = clinicRes.rows[0].id

    const tplCountRes = await client.query(
      `SELECT COUNT(*)::int AS cnt FROM public.slot_templates WHERE clinic_id = $1`,
      [clinicId],
    )
    if ((tplCountRes.rows[0]?.cnt || 0) === 0) {
      for (let dayOfWeek = 0; dayOfWeek <= 6; dayOfWeek += 1) {
        for (const win of DEFAULT_DAILY_WINDOWS) {
          await client.query(
            `INSERT INTO public.slot_templates (
               clinic_id,
               day_of_week,
               start_time,
               end_time,
               max_patients,
               slot_label
             )
             VALUES ($1, $2, $3::time, $4::time, $5, $6)`,
            [clinicId, dayOfWeek, win.start, win.end, win.max, win.label],
          )
        }
      }
    }

    const existingUserRes = await client.query(
      `SELECT id, email, phone, password_hash, full_name, role, is_active
       FROM public.users
       WHERE LOWER(email) = $1 OR phone = $2
       LIMIT 1`,
      [creds.email, creds.phone],
    )

    let userId
    const existingUser = existingUserRes.rows[0]
    if (existingUser) {
      userId = existingUser.id
      const passwordOk = existingUser.password_hash
        ? await bcrypt.compare(creds.password, existingUser.password_hash)
        : false

      if (
        !passwordOk ||
        String(existingUser.email || '').toLowerCase() !== creds.email ||
        existingUser.phone !== creds.phone ||
        existingUser.role !== 'admin' ||
        !existingUser.is_active
      ) {
        const passwordHash = passwordOk
          ? existingUser.password_hash
          : await bcrypt.hash(creds.password, 10)
        await client.query(
          `UPDATE public.users
           SET email = $1,
               phone = $2,
               password_hash = $3,
               full_name = $4,
               role = 'admin',
               is_active = TRUE
           WHERE id = $5`,
          [creds.email, creds.phone, passwordHash, creds.fullName, userId],
        )
      }
    } else {
      const passwordHash = await bcrypt.hash(creds.password, 10)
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
