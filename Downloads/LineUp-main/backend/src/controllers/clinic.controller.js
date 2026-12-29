import { query, withTransaction } from '../config/db.js'
import {
  ensureSlotsForDateRange,
  formatSlotRow,
  getClinicDoctors,
  getTodayIsoDate,
  isValidIsoDate,
  isValidUuid,
  normalizeTimeString,
  resolveStaffClinic,
} from '../utils/clinic.js'
import { normalizePhone } from '../utils/validation.js'
import { sendNotification } from '../services/notificationService.js'

function getIstDateAndTime(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(now)
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]))
  const hour = map.hour === '24' ? '00' : map.hour
  return {
    date: `${map.year}-${map.month}-${map.day}`,
    time: `${hour}:${map.minute}:${map.second}`,
  }
}

function createHttpError(status, message) {
  const err = new Error(message)
  err.status = status
  return err
}

function formatTimeLabel(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  })
}

function formatBookingTypeLabel(bookingType) {
  return bookingType === 'walk_in' ? 'Walk-in' : 'Online'
}

function formatHistoryStatus(status) {
  if (status === 'no_show') return 'No-show'
  return 'Done'
}

async function fetchClinicDashboardState(db, clinic, targetDate) {
  const doctors = await getClinicDoctors(clinic.id, db)
  const primaryDoctor =
    doctors.find((d) => d.staffRole === 'doctor')?.fullName ||
    doctors[0]?.fullName ||
    ''

  const tokensRes = await db.query(
    `SELECT qt.id,
            qt.slot_id,
            qt.appointment_id,
            qt.token_number,
            qt.token_code,
            qt.priority,
            qt.priority_rank,
            qt.lane,
            qt.status,
            qt.issued_via,
            qt.issued_at,
            qt.checked_in_at,
            qt.called_at,
            qt.consultation_started_at,
            qt.consultation_ended_at,
            p.full_name AS patient_name,
            p.phone AS patient_mobile,
            a.booking_type,
            a.visit_reason,
            TO_CHAR(s.start_time, 'HH24:MI:SS') AS slot_start_time,
            TO_CHAR(s.end_time, 'HH24:MI:SS') AS slot_end_time,
            su.full_name AS slot_doctor_name
     FROM public.queue_tokens qt
     JOIN public.patients p ON p.id = qt.patient_id
     JOIN public.appointments a ON a.id = qt.appointment_id
     JOIN public.slots s ON s.id = qt.slot_id
     LEFT JOIN public.clinic_staff cs ON cs.id = s.staff_id
     LEFT JOIN public.users su ON su.id = cs.user_id
     WHERE qt.clinic_id = $1
       AND s.slot_date = $2::date
       AND qt.status <> 'cancelled'
     ORDER BY s.start_time ASC, qt.priority_rank ASC,
              COALESCE(qt.checked_in_at, qt.issued_at) ASC,
              qt.token_number ASC`,
    [clinic.id, targetDate],
  )

  const avgMinutes = clinic.default_consult_minutes || 15
  let currentPatient = null
  const waitingRows = []
  const earlierRows = []

  for (const row of tokensRes.rows) {
    if (
      !currentPatient &&
      (row.status === 'in_consultation' || row.status === 'called')
    ) {
      currentPatient = {
        id: row.id,
        slotId: row.slot_id,
        slotStartTime: row.slot_start_time,
        slotEndTime: row.slot_end_time,
        appointmentId: row.appointment_id,
        tokenCode: row.token_code,
        tokenNumber: row.token_number,
        patientName: row.patient_name,
        mobile: row.patient_mobile || '',
        reason: row.visit_reason || 'Consultation',
        type: formatBookingTypeLabel(row.booking_type),
        priority: row.priority,
        lane: row.lane,
        status: row.status,
        checkedInAt: formatTimeLabel(row.checked_in_at || row.issued_at),
      }
      continue
    }

    if (row.status === 'waiting' || row.status === 'booked') {
      waitingRows.push(row)
      continue
    }

    if (
      row.status === 'completed' ||
      row.status === 'no_show' ||
      row.status === 'skipped'
    ) {
      earlierRows.push(row)
    }
  }

  waitingRows.sort((a, b) => {
    const aWaiting = a.status === 'waiting' ? 0 : 1
    const bWaiting = b.status === 'waiting' ? 0 : 1
    if (aWaiting !== bWaiting) return aWaiting - bWaiting
    if (a.priority_rank !== b.priority_rank) {
      return a.priority_rank - b.priority_rank
    }
    const aTime = new Date(a.checked_in_at || a.issued_at).getTime()
    const bTime = new Date(b.checked_in_at || b.issued_at).getTime()
    if (aTime !== bTime) return aTime - bTime
    return a.token_number - b.token_number
  })

  const waitingList = waitingRows.map((row, index) => ({
    id: row.id,
    slotId: row.slot_id,
    slotStartTime: row.slot_start_time,
    slotEndTime: row.slot_end_time,
    appointmentId: row.appointment_id,
    tokenCode: row.token_code,
    tokenNumber: row.token_number,
    patientName: row.patient_name,
    mobile: row.patient_mobile || '',
    reason: row.visit_reason || 'Consultation',
    type: formatBookingTypeLabel(row.booking_type),
    priority: row.priority,
    lane: row.lane,
    status: row.status,
    waitMinutes: (index + (currentPatient ? 1 : 0)) * avgMinutes,
    checkedInAt: formatTimeLabel(row.checked_in_at || row.issued_at),
  }))

  earlierRows.sort((a, b) => {
    const aTime = new Date(
      a.consultation_ended_at || a.called_at || a.issued_at,
    ).getTime()
    const bTime = new Date(
      b.consultation_ended_at || b.called_at || b.issued_at,
    ).getTime()
    return bTime - aTime
  })

  const earlierToday = earlierRows.map((row) => ({
    id: row.id,
    slotId: row.slot_id,
    tokenCode: row.token_code,
    patientName: row.patient_name,
    doctor: row.slot_doctor_name || primaryDoctor || clinic.name,
    time: formatTimeLabel(
      row.consultation_ended_at || row.called_at || row.issued_at,
    ),
    type: formatBookingTypeLabel(row.booking_type),
    reason: row.visit_reason || 'Consultation',
    status: formatHistoryStatus(row.status),
  }))

  return {
    clinicId: clinic.id,
    clinicName: clinic.name,
    doctorName: primaryDoctor,
    doctors,
    avgMinutesPerPatient: avgMinutes,
    onlineBookingEnabled: clinic.online_booking_enabled,
    onBreak: clinic.on_break,
    breakMessage: clinic.break_message,
    currentPatient,
    waitingList,
    earlierToday,
    counts: {
      completed: earlierToday.length,
      inConsultation: currentPatient ? 1 : 0,
      waiting: waitingList.length,
    },
  }
}

/**
 * GET /api/clinic/dashboard
 */
export async function getClinicDashboard(req, res, next) {
  try {
    const staffClinic = await resolveStaffClinic(req.auth.sub)
    if (!staffClinic) {
      return res
        .status(403)
        .json({ message: 'No active clinic membership found.' })
    }

    const targetDate = isValidIsoDate(req.query.date)
      ? req.query.date.trim()
      : getTodayIsoDate()

    const state = await fetchClinicDashboardState(
      { query },
      staffClinic,
      targetDate,
    )
    return res.status(200).json(state)
  } catch (error) {
    return next(error)
  }
}

/**
 * POST /api/clinic/queue/call-next
 */
export async function callNextPatient(req, res, next) {
  try {
    const staffClinic = await resolveStaffClinic(req.auth.sub)
    if (!staffClinic) {
      return res
        .status(403)
        .json({ message: 'No active clinic membership found.' })
    }

    const targetDate = isValidIsoDate(req.body?.date)
      ? req.body.date.trim()
      : getTodayIsoDate()

    let calledTokenId = null
    const state = await withTransaction(async (client) => {
      const currentRes = await client.query(
        `SELECT qt.id, qt.appointment_id
         FROM public.queue_tokens qt
         JOIN public.slots s ON s.id = qt.slot_id
         WHERE qt.clinic_id = $1
           AND s.slot_date = $2::date
           AND qt.status IN ('in_consultation', 'called')
         FOR UPDATE OF qt`,
        [staffClinic.id, targetDate],
      )

      for (const cur of currentRes.rows) {
        await client.query(
          `UPDATE public.queue_tokens
           SET status = 'completed',
               consultation_ended_at = now()
           WHERE id = $1`,
          [cur.id],
        )
        await client.query(
          `UPDATE public.appointments
           SET status = 'completed'
           WHERE id = $1`,
          [cur.appointment_id],
        )
      }

      const nextRes = await client.query(
        `SELECT qt.id, qt.appointment_id
         FROM public.queue_tokens qt
         JOIN public.slots s ON s.id = qt.slot_id
         WHERE qt.clinic_id = $1
           AND s.slot_date = $2::date
           AND qt.status IN ('waiting', 'booked')
         ORDER BY CASE qt.status WHEN 'waiting' THEN 0 ELSE 1 END,
                  s.start_time ASC,
                  qt.priority_rank ASC,
                  COALESCE(qt.checked_in_at, qt.issued_at) ASC,
                  qt.token_number ASC
         LIMIT 1
         FOR UPDATE OF qt SKIP LOCKED`,
        [staffClinic.id, targetDate],
      )

      if (nextRes.rows[0]) {
        const nextTok = nextRes.rows[0]
        calledTokenId = nextTok.id
        await client.query(
          `UPDATE public.queue_tokens
           SET status = 'in_consultation',
               called_at = now(),
               consultation_started_at = now(),
               checked_in_at = COALESCE(checked_in_at, now())
           WHERE id = $1`,
          [nextTok.id],
        )
        await client.query(
          `UPDATE public.appointments
           SET status = 'checked_in'
           WHERE id = $1 AND status = 'booked'`,
          [nextTok.appointment_id],
        )
      }

      return fetchClinicDashboardState(client, staffClinic, targetDate)
    })

    if (calledTokenId) {
      query(
        `SELECT u.id, u.phone, u.email, u.notify_by_email, u.notify_by_sms,
                qt.token_code, c.name AS clinic_name
         FROM public.queue_tokens qt
         JOIN public.patients p ON p.id = qt.patient_id
         JOIN public.users u ON u.id = p.user_id
         JOIN public.clinics c ON c.id = qt.clinic_id
         WHERE qt.id = $1 LIMIT 1`,
        [calledTokenId],
      ).then(({ rows }) => {
        const recipient = rows[0]
        if (recipient) void sendNotification(recipient, 'token_called', {
          tokenCode: recipient.token_code,
          clinicName: recipient.clinic_name,
        })
      }).catch((error) => console.error('[notification] Could not load called-token recipient:', error.message))
    }

    return res.status(200).json(state)
  } catch (error) {
    return next(error)
  }
}

/**
 * POST /api/clinic/queue/no-show
 */
export async function markNoShow(req, res, next) {
  try {
    const staffClinic = await resolveStaffClinic(req.auth.sub)
    if (!staffClinic) {
      return res
        .status(403)
        .json({ message: 'No active clinic membership found.' })
    }

    const targetDate = isValidIsoDate(req.body?.date)
      ? req.body.date.trim()
      : getTodayIsoDate()

    const state = await withTransaction(async (client) => {
      const currentRes = await client.query(
        `SELECT qt.id, qt.appointment_id
         FROM public.queue_tokens qt
         JOIN public.slots s ON s.id = qt.slot_id
         WHERE qt.clinic_id = $1
           AND s.slot_date = $2::date
           AND qt.status IN ('in_consultation', 'called')
         ORDER BY qt.called_at DESC NULLS LAST
         LIMIT 1
         FOR UPDATE OF qt`,
        [staffClinic.id, targetDate],
      )

      const current = currentRes.rows[0]
      if (current) {
        await client.query(
          `UPDATE public.queue_tokens
           SET status = 'no_show',
               consultation_ended_at = now()
           WHERE id = $1`,
          [current.id],
        )
        await client.query(
          `UPDATE public.appointments
           SET status = 'no_show'
           WHERE id = $1`,
          [current.appointment_id],
        )
      }

      const nextRes = await client.query(
        `SELECT qt.id, qt.appointment_id
         FROM public.queue_tokens qt
         JOIN public.slots s ON s.id = qt.slot_id
         WHERE qt.clinic_id = $1
           AND s.slot_date = $2::date
           AND qt.status IN ('waiting', 'booked')
         ORDER BY CASE qt.status WHEN 'waiting' THEN 0 ELSE 1 END,
                  s.start_time ASC,
                  qt.priority_rank ASC,
                  COALESCE(qt.checked_in_at, qt.issued_at) ASC,
                  qt.token_number ASC
         LIMIT 1
         FOR UPDATE OF qt SKIP LOCKED`,
        [staffClinic.id, targetDate],
      )

      if (nextRes.rows[0]) {
        const nextTok = nextRes.rows[0]
        await client.query(
          `UPDATE public.queue_tokens
           SET status = 'in_consultation',
               called_at = now(),
               consultation_started_at = now(),
               checked_in_at = COALESCE(checked_in_at, now())
           WHERE id = $1`,
          [nextTok.id],
        )
        await client.query(
          `UPDATE public.appointments
           SET status = 'checked_in'
           WHERE id = $1 AND status = 'booked'`,
          [nextTok.appointment_id],
        )
      }

      return fetchClinicDashboardState(client, staffClinic, targetDate)
    })

    return res.status(200).json(state)
  } catch (error) {
    return next(error)
  }
}

/**
 * POST /api/clinic/queue/finish
 */
export async function finishCurrentPatient(req, res, next) {
  try {
    const staffClinic = await resolveStaffClinic(req.auth.sub)
    if (!staffClinic) {
      return res
        .status(403)
        .json({ message: 'No active clinic membership found.' })
    }

    const targetDate = isValidIsoDate(req.body?.date)
      ? req.body.date.trim()
      : getTodayIsoDate()

    const state = await withTransaction(async (client) => {
      const currentRes = await client.query(
        `SELECT qt.id, qt.appointment_id
         FROM public.queue_tokens qt
         JOIN public.slots s ON s.id = qt.slot_id
         WHERE qt.clinic_id = $1
           AND s.slot_date = $2::date
           AND qt.status IN ('in_consultation', 'called')
         FOR UPDATE OF qt`,
        [staffClinic.id, targetDate],
      )

      for (const cur of currentRes.rows) {
        await client.query(
          `UPDATE public.queue_tokens
           SET status = 'completed',
               consultation_ended_at = now()
           WHERE id = $1`,
          [cur.id],
        )
        await client.query(
          `UPDATE public.appointments
           SET status = 'completed'
           WHERE id = $1`,
          [cur.appointment_id],
        )
      }

      return fetchClinicDashboardState(client, staffClinic, targetDate)
    })

    return res.status(200).json(state)
  } catch (error) {
    return next(error)
  }
}

/**
 * POST /api/clinic/walk-in
 */
export async function issueWalkInToken(req, res, next) {
  try {
    const staffClinic = await resolveStaffClinic(req.auth.sub)
    if (!staffClinic) {
      return res
        .status(403)
        .json({ message: 'No active clinic membership found.' })
    }

    const body = req.body || {}
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    if (!name || name.length < 2) {
      return res.status(400).json({
        message: 'Patient name is required to issue a walk-in token.',
      })
    }

    const rawMobile = typeof body.mobile === 'string' ? body.mobile.trim() : ''
    const phone = rawMobile ? normalizePhone(rawMobile) : '0000000000'
    const reason =
      typeof body.reason === 'string' && body.reason.trim()
        ? body.reason.trim().slice(0, 255)
        : 'Walk-in visit'
    const priority = ['normal', 'senior', 'emergency'].includes(body.priority)
      ? body.priority
      : 'normal'
    const hasInfectiousSymptoms = Boolean(body.hasInfectiousSymptoms)
    const messagingConsent =
      typeof body.messagingConsent === 'boolean'
        ? body.messagingConsent
        : Boolean(rawMobile)
    const { date: targetDate, time: currentTime } = getIstDateAndTime()

    const outcome = await withTransaction(async (client) => {
      const patientRes = await client.query(
        `INSERT INTO public.patients (
           user_id,
           clinic_id,
           full_name,
           phone,
           messaging_consent
         )
         VALUES (NULL, $1, $2, $3, $4)
         RETURNING *`,
        [staffClinic.id, name, phone, messagingConsent],
      )
      const patient = patientRes.rows[0]

      let slot = null
      if (isValidUuid(body.slotId)) {
        const slotRes = await client.query(
          `SELECT id, clinic_id, template_id, staff_id,
                  TO_CHAR(slot_date, 'YYYY-MM-DD') AS slot_date_str,
                  TO_CHAR(start_time, 'HH24:MI:SS') AS start_time_str,
                  TO_CHAR(end_time, 'HH24:MI:SS') AS end_time_str,
                  max_patients, overflow_count, booked_count,
                  last_token_number, status, created_at
           FROM public.slots
           WHERE id = $1 AND clinic_id = $2
           FOR UPDATE`,
          [body.slotId, staffClinic.id],
        )
        slot = slotRes.rows[0] || null
        if (
          slot &&
          (slot.slot_date_str < targetDate ||
            (slot.slot_date_str === targetDate &&
              slot.end_time_str <= currentTime))
        ) {
          throw createHttpError(
            409,
            'Selected slot has already ended. Please choose an active or upcoming slot.',
          )
        }
      }

      if (!slot) {
        await client.query(`SELECT public.generate_slots($1::date, $1::date)`, [
          targetDate,
        ])

        const slotRes = await client.query(
          `SELECT id, clinic_id, template_id, staff_id,
                  TO_CHAR(slot_date, 'YYYY-MM-DD') AS slot_date_str,
                  TO_CHAR(start_time, 'HH24:MI:SS') AS start_time_str,
                  TO_CHAR(end_time, 'HH24:MI:SS') AS end_time_str,
                  max_patients, overflow_count, booked_count,
                  last_token_number, status, created_at
           FROM public.slots
           WHERE clinic_id = $1
             AND slot_date = $2::date
             AND status IN ('open', 'in_progress', 'full')
             AND end_time > $3::time
           ORDER BY CASE
                      WHEN status IN ('open', 'in_progress')
                           AND booked_count < max_patients + overflow_count THEN 0
                      ELSE 1
                    END,
                    CASE WHEN start_time <= $3::time THEN 0 ELSE 1 END,
                    start_time ASC
           LIMIT 1
           FOR UPDATE`,
          [staffClinic.id, targetDate, currentTime],
        )
        slot = slotRes.rows[0] || null
      }

      if (!slot) {
        const existingTodayRes = await client.query(
          `SELECT COUNT(*)::int AS cnt
           FROM public.slots
           WHERE clinic_id = $1
             AND slot_date = $2::date
             AND status <> 'cancelled'`,
          [staffClinic.id, targetDate],
        )
        if ((existingTodayRes.rows[0]?.cnt || 0) > 0) {
          throw createHttpError(
            409,
            'All clinic slots for today have already ended. Add a new slot to issue a walk-in token.',
          )
        }

        const fallbackStart = currentTime < '23:30:00' ? currentTime : '23:30:00'
        const fallbackRes = await client.query(
          `INSERT INTO public.slots (clinic_id, slot_date, start_time, end_time, max_patients, status)
           VALUES ($1, $2::date, $3::time, '23:59:00'::time, 50, 'open')
           RETURNING id, clinic_id, template_id, staff_id,
                     TO_CHAR(slot_date, 'YYYY-MM-DD') AS slot_date_str,
                     TO_CHAR(start_time, 'HH24:MI:SS') AS start_time_str,
                     TO_CHAR(end_time, 'HH24:MI:SS') AS end_time_str,
                     max_patients, overflow_count, booked_count,
                     last_token_number, status, created_at`,
          [staffClinic.id, targetDate, fallbackStart],
        )
        slot = fallbackRes.rows[0]
      }

      const needsOverflow =
        slot.booked_count >= slot.max_patients + slot.overflow_count
      const nextOverflow = needsOverflow
        ? slot.overflow_count + 1
        : slot.overflow_count

      const updatedSlotRes = await client.query(
        `UPDATE public.slots
         SET overflow_count = $2,
             booked_count = booked_count + 1,
             last_token_number = last_token_number + 1,
             status = CASE
               WHEN status = 'in_progress' THEN 'in_progress'
               WHEN booked_count + 1 >= max_patients + $2 THEN 'full'
               ELSE status
             END
         WHERE id = $1
         RETURNING id, clinic_id, template_id, staff_id,
                   TO_CHAR(slot_date, 'YYYY-MM-DD') AS slot_date_str,
                   TO_CHAR(start_time, 'HH24:MI:SS') AS start_time_str,
                   TO_CHAR(end_time, 'HH24:MI:SS') AS end_time_str,
                   max_patients, overflow_count, booked_count,
                   last_token_number, status, created_at`,
        [slot.id, nextOverflow],
      )
      const updatedSlot = updatedSlotRes.rows[0]
      const nextTokenNumber = updatedSlot.last_token_number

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
         VALUES ($1, $2, $3, 'walk_in', 'checked_in', $4, $5, $6)
         RETURNING *`,
        [
          staffClinic.id,
          slot.id,
          patient.id,
          hasInfectiousSymptoms,
          reason,
          req.auth.sub,
        ],
      )
      const appointment = apptRes.rows[0]

      const slotHour = updatedSlot.start_time_str.slice(0, 2)
      const tokenCode = `T${slotHour}-${String(nextTokenNumber).padStart(2, '0')}`
      const lane = hasInfectiousSymptoms ? 'isolation' : 'general'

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
           checked_in_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'waiting', 'receptionist_walkin', now())
         RETURNING *`,
        [
          staffClinic.id,
          slot.id,
          patient.id,
          appointment.id,
          nextTokenNumber,
          tokenCode,
          priority,
          lane,
        ],
      )
      const token = tokenRes.rows[0]

      if (needsOverflow) {
        await client.query(
          `INSERT INTO public.queue_audit_log (token_id, action, old_value, new_value, performed_by)
           VALUES ($1, 'overflow_override', $2, $3, $4)`,
          [
            token.id,
            String(slot.overflow_count),
            String(nextOverflow),
            req.auth.sub,
          ],
        )
      }

      const dashboard = await fetchClinicDashboardState(
        client,
        staffClinic,
        targetDate,
      )

      return {
        token,
        appointment,
        patient,
        slot: formatSlotRow(updatedSlot),
        dashboard,
      }
    })

    return res.status(201).json(outcome)
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ message: error.message })
    }
    return next(error)
  }
}

/**
 * PATCH /api/clinic/settings
 */
export async function updateClinicSettings(req, res, next) {
  try {
    const staffClinic = await resolveStaffClinic(req.auth.sub)
    if (!staffClinic) {
      return res
        .status(403)
        .json({ message: 'No active clinic membership found.' })
    }

    const body = req.body || {}
    const onlineBookingEnabled =
      typeof body.onlineBookingEnabled === 'boolean'
        ? body.onlineBookingEnabled
        : typeof body.online_booking_enabled === 'boolean'
          ? body.online_booking_enabled
          : null

    const onBreak =
      typeof body.onBreak === 'boolean'
        ? body.onBreak
        : typeof body.on_break === 'boolean'
          ? body.on_break
          : null

    const breakMessage =
      typeof (body.breakMessage ?? body.break_message) === 'string'
        ? String(body.breakMessage ?? body.break_message).trim()
        : null

    const defaultConsultMinutes =
      body.defaultConsultMinutes !== undefined ||
      body.default_consult_minutes !== undefined
        ? Number.parseInt(
            body.defaultConsultMinutes ?? body.default_consult_minutes,
            10,
          )
        : null

    if (
      defaultConsultMinutes !== null &&
      (!Number.isInteger(defaultConsultMinutes) || defaultConsultMinutes <= 0)
    ) {
      return res
        .status(400)
        .json({ message: 'defaultConsultMinutes must be a positive integer.' })
    }

    const updatedRes = await query(
      `UPDATE public.clinics
       SET online_booking_enabled = COALESCE($1, online_booking_enabled),
           on_break = COALESCE($2, on_break),
           break_message = COALESCE($3, break_message),
           default_consult_minutes = COALESCE($4, default_consult_minutes)
       WHERE id = $5
       RETURNING id, name, default_consult_minutes, online_booking_enabled, on_break, break_message`,
      [
        onlineBookingEnabled,
        onBreak,
        breakMessage,
        defaultConsultMinutes,
        staffClinic.id,
      ],
    )

    const updated = updatedRes.rows[0]
    return res.status(200).json({
      clinicId: updated.id,
      clinicName: updated.name,
      avgMinutesPerPatient: updated.default_consult_minutes,
      onlineBookingEnabled: updated.online_booking_enabled,
      onBreak: updated.on_break,
      breakMessage: updated.break_message,
    })
  } catch (error) {
    return next(error)
  }
}

/**
 * GET /api/clinic/slots
 */
export async function listClinicSlots(req, res, next) {
  try {
    const staffClinic = await resolveStaffClinic(req.auth.sub)
    if (!staffClinic) {
      return res
        .status(403)
        .json({ message: 'No active clinic membership found.' })
    }

    const fromDate = isValidIsoDate(req.query.from)
      ? req.query.from.trim()
      : getTodayIsoDate()
    let toDate = isValidIsoDate(req.query.to) ? req.query.to.trim() : null
    if (!toDate) {
      const end = new Date(`${fromDate}T00:00:00Z`)
      end.setUTCDate(end.getUTCDate() + 6)
      toDate = end.toISOString().slice(0, 10)
    }

    await ensureSlotsForDateRange(staffClinic.id, fromDate, toDate)

    const result = await query(
      `SELECT s.id, s.clinic_id, s.template_id, s.staff_id,
              TO_CHAR(s.slot_date, 'YYYY-MM-DD') AS slot_date_str,
              TO_CHAR(s.start_time, 'HH24:MI:SS') AS start_time_str,
              TO_CHAR(s.end_time, 'HH24:MI:SS') AS end_time_str,
              s.max_patients, s.overflow_count, s.booked_count,
              s.last_token_number, s.status, s.created_at,
              st.slot_label,
              u.full_name AS staff_name
       FROM public.slots s
       LEFT JOIN public.slot_templates st ON st.id = s.template_id
       LEFT JOIN public.clinic_staff cs ON cs.id = s.staff_id
       LEFT JOIN public.users u ON u.id = cs.user_id
       WHERE s.clinic_id = $1
         AND s.slot_date BETWEEN $2::date AND $3::date
       ORDER BY s.slot_date ASC, s.start_time ASC`,
      [staffClinic.id, fromDate, toDate],
    )

    return res.status(200).json(result.rows.map(formatSlotRow))
  } catch (error) {
    return next(error)
  }
}

/**
 * POST /api/clinic/slots
 */
export async function createClinicSlot(req, res, next) {
  try {
    const staffClinic = await resolveStaffClinic(req.auth.sub)
    if (!staffClinic) {
      return res
        .status(403)
        .json({ message: 'No active clinic membership found.' })
    }

    const body = req.body || {}
    const slotDate = body.slot_date || body.slotDate
    const startTime = normalizeTimeString(body.start_time || body.startTime)
    const endTime = normalizeTimeString(body.end_time || body.endTime)
    const maxPatients = Number.parseInt(
      body.max_patients ?? body.maxPatients ?? 8,
      10,
    )

    if (!isValidIsoDate(slotDate)) {
      return res
        .status(400)
        .json({ message: 'slot_date must be YYYY-MM-DD.' })
    }
    if (!startTime || !endTime || endTime <= startTime) {
      return res.status(400).json({
        message: 'Valid start_time and end_time (with end_time > start_time) are required.',
      })
    }
    if (!Number.isInteger(maxPatients) || maxPatients <= 0) {
      return res
        .status(400)
        .json({ message: 'max_patients must be a positive integer.' })
    }

    const dayCountRes = await query(
      `SELECT COUNT(*)::int AS cnt
       FROM public.slots
       WHERE clinic_id = $1
         AND slot_date = $2::date
         AND status <> 'cancelled'`,
      [staffClinic.id, slotDate.trim()],
    )
    if ((dayCountRes.rows[0]?.cnt || 0) >= 7) {
      return res.status(409).json({
        message: 'Maximum 7 active slots per day allowed.',
      })
    }

    const insertRes = await query(
      `INSERT INTO public.slots (
         clinic_id,
         staff_id,
         slot_date,
         start_time,
         end_time,
         max_patients
       )
       VALUES ($1, $2, $3::date, $4::time, $5::time, $6)
       RETURNING id, clinic_id, template_id, staff_id,
                 TO_CHAR(slot_date, 'YYYY-MM-DD') AS slot_date_str,
                 TO_CHAR(start_time, 'HH24:MI:SS') AS start_time_str,
                 TO_CHAR(end_time, 'HH24:MI:SS') AS end_time_str,
                 max_patients, overflow_count, booked_count,
                 last_token_number, status, created_at`,
      [
        staffClinic.id,
        isValidUuid(body.staff_id) ? body.staff_id : null,
        slotDate.trim(),
        startTime,
        endTime,
        maxPatients,
      ],
    )

    return res.status(201).json(formatSlotRow(insertRes.rows[0]))
  } catch (error) {
    if (error.code === '23P01') {
      return res.status(409).json({
        message: 'This time window overlaps with an existing active slot.',
      })
    }
    return next(error)
  }
}

/**
 * PATCH /api/clinic/slots/:id
 */
export async function updateClinicSlot(req, res, next) {
  try {
    const staffClinic = await resolveStaffClinic(req.auth.sub)
    if (!staffClinic) {
      return res
        .status(403)
        .json({ message: 'No active clinic membership found.' })
    }

    const { id } = req.params
    if (!isValidUuid(id)) {
      return res.status(400).json({ message: 'Invalid slot ID.' })
    }

    const body = req.body || {}
    const nextStatus =
      typeof body.status === 'string' ? body.status.trim().toLowerCase() : null
    const allowedStatuses = new Set([
      'open',
      'full',
      'in_progress',
      'closed',
      'cancelled',
    ])
    if (nextStatus !== null && !allowedStatuses.has(nextStatus)) {
      return res.status(400).json({ message: 'Invalid slot status.' })
    }

    const nextMaxPatients =
      body.max_patients !== undefined || body.maxPatients !== undefined
        ? Number.parseInt(body.max_patients ?? body.maxPatients, 10)
        : null
    if (
      nextMaxPatients !== null &&
      (!Number.isInteger(nextMaxPatients) || nextMaxPatients <= 0)
    ) {
      return res
        .status(400)
        .json({ message: 'max_patients must be a positive integer.' })
    }

    const updatedSlot = await withTransaction(async (client) => {
      const slotRes = await client.query(
        `SELECT * FROM public.slots WHERE id = $1 AND clinic_id = $2 FOR UPDATE`,
        [id, staffClinic.id],
      )
      const slot = slotRes.rows[0]
      if (!slot) {
        throw createHttpError(404, 'Slot not found.')
      }

      const effectiveMax = nextMaxPatients ?? slot.max_patients
      if (effectiveMax + slot.overflow_count < slot.booked_count) {
        throw createHttpError(
          409,
          `Cannot reduce max_patients below current booked count (${slot.booked_count}).`,
        )
      }

      let resolvedStatus = nextStatus ?? slot.status
      if (nextStatus === null && nextMaxPatients !== null) {
        if (slot.status === 'full' && effectiveMax + slot.overflow_count > slot.booked_count) {
          resolvedStatus = 'open'
        } else if (
          slot.status === 'open' &&
          slot.booked_count >= effectiveMax + slot.overflow_count
        ) {
          resolvedStatus = 'full'
        }
      }

      const updateRes = await client.query(
        `UPDATE public.slots
         SET max_patients = $1,
             status = $2
         WHERE id = $3
         RETURNING id, clinic_id, template_id, staff_id,
                   TO_CHAR(slot_date, 'YYYY-MM-DD') AS slot_date_str,
                   TO_CHAR(start_time, 'HH24:MI:SS') AS start_time_str,
                   TO_CHAR(end_time, 'HH24:MI:SS') AS end_time_str,
                   max_patients, overflow_count, booked_count,
                   last_token_number, status, created_at`,
        [effectiveMax, resolvedStatus, slot.id],
      )
      return formatSlotRow(updateRes.rows[0])
    })

    return res.status(200).json(updatedSlot)
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ message: error.message })
    }
    return next(error)
  }
}
