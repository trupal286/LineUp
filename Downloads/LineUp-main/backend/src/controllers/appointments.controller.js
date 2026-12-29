import { query, withTransaction } from '../config/db.js'
import { sendNotification } from '../services/notificationService.js'
import {
  CLINIC_ROLES,
  computeAgeYears,
  formatSlotRow,
  isValidIsoDate,
  isValidUuid,
  resolveStaffClinic,
} from '../utils/clinic.js'

const ALLOWED_BOOKING_TYPES = new Set(['scheduled', 'same_day', 'walk_in'])

function createHttpError(status, message) {
  const err = new Error(message)
  err.status = status
  return err
}

/**
 * GET /api/appointments
 */
export async function listAppointments(req, res, next) {
  try {
    if (CLINIC_ROLES.has(req.auth.role)) {
      const staffClinic = await resolveStaffClinic(req.auth.sub)
      if (!staffClinic) {
        return res
          .status(403)
          .json({ message: 'No active clinic membership found.' })
      }

      const params = [staffClinic.id]
      const dateConditions = []
      if (isValidIsoDate(req.query.date)) {
        params.push(req.query.date.trim())
        dateConditions.push(`s.slot_date = $${params.length}::date`)
      } else {
        if (isValidIsoDate(req.query.from)) {
          params.push(req.query.from.trim())
          dateConditions.push(`s.slot_date >= $${params.length}::date`)
        }
        if (isValidIsoDate(req.query.to)) {
          params.push(req.query.to.trim())
          dateConditions.push(`s.slot_date <= $${params.length}::date`)
        }
      }
      const dateSql =
        dateConditions.length > 0 ? `AND ${dateConditions.join(' AND ')}` : ''
      const limitSql = dateConditions.length > 0 ? '' : 'LIMIT 100'

      const result = await query(
        `SELECT a.id, a.clinic_id, a.slot_id, a.patient_id, a.booking_type,
                a.status, a.has_infectious_symptoms, a.visit_reason,
                a.cancellation_reason, a.created_at, a.updated_at,
                c.cancel_cutoff_minutes,
                p.full_name AS patient_name, p.phone AS patient_phone,
                TO_CHAR(s.slot_date, 'YYYY-MM-DD') AS slot_date,
                TO_CHAR(s.start_time, 'HH24:MI:SS') AS start_time,
                TO_CHAR(s.end_time, 'HH24:MI:SS') AS end_time,
                qt.id AS token_id, qt.token_number, qt.token_code,
                qt.priority, qt.lane, qt.status AS token_status,
                qt.estimated_wait_minutes
         FROM public.appointments a
         JOIN public.patients p ON p.id = a.patient_id
         JOIN public.clinics c ON c.id = a.clinic_id
         JOIN public.slots s ON s.id = a.slot_id
         LEFT JOIN public.queue_tokens qt ON qt.appointment_id = a.id
         WHERE a.clinic_id = $1
           ${dateSql}
         ORDER BY s.slot_date DESC, s.start_time ASC, a.created_at DESC
         ${limitSql}`,
        params,
      )

      return res.status(200).json(result.rows)
    }

    const result = await query(
      `SELECT a.id, a.clinic_id, a.slot_id, a.patient_id, a.booking_type,
              a.status, a.has_infectious_symptoms, a.visit_reason,
              a.cancellation_reason, a.created_at, a.updated_at,
              c.name AS clinic_name,
              c.cancel_cutoff_minutes,
              p.full_name AS patient_name, p.phone AS patient_phone,
              TO_CHAR(s.slot_date, 'YYYY-MM-DD') AS slot_date,
              TO_CHAR(s.start_time, 'HH24:MI:SS') AS start_time,
              TO_CHAR(s.end_time, 'HH24:MI:SS') AS end_time,
              qt.id AS token_id, qt.token_number, qt.token_code,
              qt.priority, qt.lane, qt.status AS token_status,
              qt.estimated_wait_minutes
       FROM public.appointments a
       JOIN public.patients p ON p.id = a.patient_id
       JOIN public.clinics c ON c.id = a.clinic_id
       JOIN public.slots s ON s.id = a.slot_id
       LEFT JOIN public.queue_tokens qt ON qt.appointment_id = a.id
       WHERE p.user_id = $1
       ORDER BY s.slot_date DESC, s.start_time DESC, a.created_at DESC`,
      [req.auth.sub],
    )

    return res.status(200).json(result.rows)
  } catch (error) {
    return next(error)
  }
}

/**
 * POST /api/appointments
 * Books a slot and issues a slot-wise queue token atomically.
 */
export async function createAppointment(req, res, next) {
  try {
    const body = req.body || {}
    const slotId = body.slot_id || body.slotId
    const patientId = body.patient_id || body.patientId
    const bookingType = body.booking_type || body.bookingType || 'scheduled'
    const hasInfectiousSymptoms = Boolean(
      body.has_infectious_symptoms ?? body.hasInfectiousSymptoms,
    )
    const visitReason =
      typeof (body.visit_reason ?? body.visitReason) === 'string'
        ? String(body.visit_reason ?? body.visitReason).trim().slice(0, 255) ||
          null
        : null

    if (!isValidUuid(slotId)) {
      return res.status(400).json({ message: 'A valid slot_id is required.' })
    }
    if (!isValidUuid(patientId)) {
      return res
        .status(400)
        .json({ message: 'A valid patient_id is required.' })
    }
    if (!ALLOWED_BOOKING_TYPES.has(bookingType)) {
      return res.status(400).json({ message: 'Invalid booking_type.' })
    }

    const isStaff = CLINIC_ROLES.has(req.auth.role)
    if (bookingType === 'walk_in' && !isStaff) {
      return res
        .status(403)
        .json({ message: 'Only clinic staff can create walk-in bookings.' })
    }

    const result = await withTransaction(async (client) => {
      const patientRes = await client.query(
        `SELECT id, user_id, clinic_id, full_name, phone,
                TO_CHAR(date_of_birth, 'YYYY-MM-DD') AS date_of_birth_str
         FROM public.patients
         WHERE id = $1
         LIMIT 1`,
        [patientId],
      )
      const patient = patientRes.rows[0]
      if (!patient) {
        throw createHttpError(404, 'Selected patient profile was not found.')
      }

      if (!isStaff && patient.user_id !== req.auth.sub) {
        throw createHttpError(
          403,
          'You do not have permission to book for this patient profile.',
        )
      }

      const slotRes = await client.query(
        `SELECT id, clinic_id, template_id, staff_id,
                TO_CHAR(slot_date, 'YYYY-MM-DD') AS slot_date_str,
                TO_CHAR(start_time, 'HH24:MI:SS') AS start_time_str,
                TO_CHAR(end_time, 'HH24:MI:SS') AS end_time_str,
                max_patients, overflow_count, booked_count,
                last_token_number, status, created_at
         FROM public.slots
         WHERE id = $1
         FOR UPDATE`,
        [slotId],
      )
      const slot = slotRes.rows[0]
      if (!slot) {
        throw createHttpError(404, 'Selected slot was not found.')
      }

      if (isStaff) {
        const staffClinic = await resolveStaffClinic(req.auth.sub, slot.clinic_id)
        if (!staffClinic) {
          throw createHttpError(
            403,
            'You do not belong to the clinic for this slot.',
          )
        }
      }

      const clinicRes = await client.query(
        `SELECT id, name, default_consult_minutes, online_booking_enabled
         FROM public.clinics
         WHERE id = $1 AND is_active = TRUE
         LIMIT 1`,
        [slot.clinic_id],
      )
      const clinic = clinicRes.rows[0]
      if (!clinic) {
        throw createHttpError(404, 'Clinic is not active.')
      }

      if (bookingType !== 'walk_in' && !clinic.online_booking_enabled) {
        throw createHttpError(
          403,
          'Online booking is currently paused by the clinic.',
        )
      }

      const totalCapacity = slot.max_patients + slot.overflow_count
      if (slot.status !== 'open' || slot.booked_count >= totalCapacity) {
        throw createHttpError(
          409,
          'This slot was just taken. Please select another time.',
        )
      }

      const dupRes = await client.query(
        `SELECT 1
         FROM public.appointments
         WHERE slot_id = $1
           AND patient_id = $2
           AND status IN ('booked', 'checked_in', 'completed')
         LIMIT 1`,
        [slot.id, patient.id],
      )
      if (dupRes.rows.length > 0) {
        throw createHttpError(
          409,
          'This patient already has an appointment in the selected slot.',
        )
      }

      if (bookingType !== 'walk_in') {
        const activeRes = await client.query(
          `SELECT 1
           FROM public.appointments a
           JOIN public.slots s ON s.id = a.slot_id
           WHERE a.patient_id = $1
             AND a.status IN ('booked', 'checked_in')
             AND s.slot_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date
           LIMIT 1`,
          [patient.id],
        )
        if (activeRes.rows.length > 0) {
          throw createHttpError(
            409,
            'This patient already has an active appointment. Cancel it first to book another slot.',
          )
        }
      }

      const updatedSlotRes = await client.query(
        `UPDATE public.slots
         SET booked_count = booked_count + 1,
             last_token_number = last_token_number + 1,
             status = CASE
               WHEN booked_count + 1 >= max_patients + overflow_count THEN 'full'
               ELSE status
             END
         WHERE id = $1
         RETURNING id, clinic_id, template_id, staff_id,
                   TO_CHAR(slot_date, 'YYYY-MM-DD') AS slot_date_str,
                   TO_CHAR(start_time, 'HH24:MI:SS') AS start_time_str,
                   TO_CHAR(end_time, 'HH24:MI:SS') AS end_time_str,
                   max_patients, overflow_count, booked_count,
                   last_token_number, status, created_at`,
        [slot.id],
      )
      const updatedSlot = updatedSlotRes.rows[0]
      const nextTokenNumber = updatedSlot.last_token_number

      const isWalkIn = bookingType === 'walk_in'
      const apptStatus = isWalkIn ? 'checked_in' : 'booked'
      const apptRes = await client.query(
        `INSERT INTO public.appointments (
           clinic_id,
           slot_id,
           patient_id,
           booking_type,
           status,
           has_infectious_symptoms,
           visit_reason,
           booked_by_user_id
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING *`,
        [
          slot.clinic_id,
          slot.id,
          patient.id,
          bookingType,
          apptStatus,
          hasInfectiousSymptoms,
          visitReason,
          req.auth.sub,
        ],
      )
      const appointment = apptRes.rows[0]

      const ageYears = computeAgeYears(patient.date_of_birth_str)
      const priority = ageYears !== null && ageYears >= 60 ? 'senior' : 'normal'
      const lane = hasInfectiousSymptoms ? 'isolation' : 'general'
      const slotHour = slot.start_time_str.slice(0, 2)
      const tokenCode = `T${slotHour}-${String(nextTokenNumber).padStart(2, '0')}`
      const tokenStatus = isWalkIn ? 'waiting' : 'booked'
      const issuedVia = isWalkIn ? 'receptionist_walkin' : 'online'

      const aheadRes = await client.query(
        `SELECT COUNT(*)::int AS ahead
         FROM public.queue_tokens
         WHERE slot_id = $1
           AND status IN ('booked', 'waiting', 'called', 'in_consultation')`,
        [slot.id],
      )
      const peopleAhead = aheadRes.rows[0]?.ahead || 0
      const estimatedWaitMinutes = peopleAhead * clinic.default_consult_minutes

      const tokenRes = await client.query(
        `INSERT INTO public.queue_tokens (
           clinic_id,
           slot_id,
           patient_id,
           appointment_id,
           token_number,
           token_code,
           priority,
           lane,
           status,
           issued_via,
           estimated_wait_minutes,
           checked_in_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         RETURNING *`,
        [
          slot.clinic_id,
          slot.id,
          patient.id,
          appointment.id,
          nextTokenNumber,
          tokenCode,
          priority,
          lane,
          tokenStatus,
          issuedVia,
          estimatedWaitMinutes,
          isWalkIn ? new Date() : null,
        ],
      )

      return {
        appointment,
        queue_token: tokenRes.rows[0],
        slot: formatSlotRow(updatedSlot),
        patientUserId: patient.user_id,
        clinicName: clinic.name,
      }
    })

    if (result.patientUserId) {
      query(
        `SELECT id, phone, email, notify_by_email, notify_by_sms
         FROM public.users WHERE id = $1 LIMIT 1`,
        [result.patientUserId],
      ).then(({ rows }) => {
        void sendNotification(rows[0], 'booking_confirmed', {
          tokenCode: result.queue_token.token_code,
          clinicName: result.clinicName,
        })
      }).catch((error) => console.error('[notification] Could not load booking recipient:', error.message))
    }
    delete result.patientUserId
    delete result.clinicName

    return res.status(201).json(result)
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ message: error.message })
    }
    if (error.code === '23505') {
      return res.status(409).json({
        message: 'This patient already has an active appointment in this slot.',
      })
    }
    return next(error)
  }
}

/**
 * PATCH /api/appointments/:id/cancel
 */
export async function cancelAppointment(req, res, next) {
  try {
    const { id } = req.params
    if (!isValidUuid(id)) {
      return res.status(400).json({ message: 'Invalid appointment ID.' })
    }

    const reason =
      typeof req.body?.reason === 'string' ? req.body.reason.trim() : null
    const isStaff = CLINIC_ROLES.has(req.auth.role)

    const result = await withTransaction(async (client) => {
      const apptRes = await client.query(
        `SELECT a.*, p.user_id AS patient_user_id
         FROM public.appointments a
         JOIN public.patients p ON p.id = a.patient_id
         WHERE a.id = $1
         FOR UPDATE`,
        [id],
      )
      const appt = apptRes.rows[0]
      if (!appt) {
        throw createHttpError(404, 'Appointment not found.')
      }

      if (!isStaff && appt.patient_user_id !== req.auth.sub) {
        throw createHttpError(
          403,
          'You do not have permission to cancel this appointment.',
        )
      }

      if (!['booked', 'checked_in'].includes(appt.status)) {
        throw createHttpError(
          409,
          `Cannot cancel an appointment with status "${appt.status}".`,
        )
      }

      const slotRes = await client.query(
        `SELECT *,
                TO_CHAR(slot_date, 'YYYY-MM-DD') AS slot_date_str
         FROM public.slots
         WHERE id = $1
         FOR UPDATE`,
        [appt.slot_id],
      )
      const slot = slotRes.rows[0]

      if (!isStaff && slot) {
        const clinicRes = await client.query(
          `SELECT cancel_cutoff_minutes FROM public.clinics WHERE id = $1`,
          [appt.clinic_id],
        )
        const cutoffMins = clinicRes.rows[0]?.cancel_cutoff_minutes ?? 30
        const slotStart = new Date(
          `${slot.slot_date_str}T${slot.start_time}+05:30`,
        )
        const diffMins = (slotStart.getTime() - Date.now()) / 60000
        if (!Number.isNaN(diffMins) && diffMins < cutoffMins) {
          throw createHttpError(
            409,
            `Cancellations are closed within ${cutoffMins} minutes of the slot start time.`,
          )
        }
      }

      const updatedApptRes = await client.query(
        `UPDATE public.appointments
         SET status = 'cancelled',
             cancellation_reason = COALESCE($2, cancellation_reason)
         WHERE id = $1
         RETURNING *`,
        [appt.id, reason],
      )

      const updatedTokenRes = await client.query(
        `UPDATE public.queue_tokens
         SET status = 'cancelled'
         WHERE appointment_id = $1
           AND status IN ('booked', 'waiting')
         RETURNING *`,
        [appt.id],
      )

      if (updatedTokenRes.rows[0]) {
        await client.query(
          `INSERT INTO public.queue_audit_log (token_id, action, old_value, new_value, performed_by)
           VALUES ($1, 'cancelled', $2, 'cancelled', $3)`,
          [
            updatedTokenRes.rows[0].id,
            appt.status,
            req.auth.sub,
          ],
        )
      }

      let updatedSlot = null
      if (slot && slot.booked_count > 0) {
        const nextSlotRes = await client.query(
          `UPDATE public.slots
           SET booked_count = GREATEST(0, booked_count - 1),
               status = CASE
                 WHEN status = 'full' AND booked_count - 1 < max_patients + overflow_count
                 THEN 'open'
                 ELSE status
               END
           WHERE id = $1
           RETURNING id, clinic_id, template_id, staff_id,
                     TO_CHAR(slot_date, 'YYYY-MM-DD') AS slot_date_str,
                     TO_CHAR(start_time, 'HH24:MI:SS') AS start_time_str,
                     TO_CHAR(end_time, 'HH24:MI:SS') AS end_time_str,
                     max_patients, overflow_count, booked_count,
                     last_token_number, status, created_at`,
          [slot.id],
        )
        updatedSlot = formatSlotRow(nextSlotRes.rows[0])
      }

      return {
        appointment: updatedApptRes.rows[0],
        queue_token: updatedTokenRes.rows[0] || null,
        slot: updatedSlot,
      }
    })

    return res.status(200).json(result)
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ message: error.message })
    }
    return next(error)
  }
}
