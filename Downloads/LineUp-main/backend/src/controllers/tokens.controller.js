import { query, withTransaction } from '../config/db.js'
import {
  CLINIC_ROLES,
  isValidUuid,
  resolveStaffClinic,
} from '../utils/clinic.js'

const ALLOWED_PRIORITIES = new Set(['normal', 'senior', 'emergency'])
const CHECK_IN_EARLY_MINUTES = 30

function createHttpError(status, message) {
  const err = new Error(message)
  err.status = status
  return err
}

/**
 * GET /api/tokens/my
 * Optional: ?patientId=<uuid> or ?tokenId=<uuid>
 * Returns the authenticated patient's active live queue token and position.
 */
export async function getMyToken(req, res, next) {
  try {
    const { patientId, tokenId } = req.query
    if (patientId !== undefined && patientId !== '' && !isValidUuid(patientId)) {
      return res.status(400).json({ message: 'Invalid patientId.' })
    }
    if (tokenId !== undefined && tokenId !== '' && !isValidUuid(tokenId)) {
      return res.status(400).json({ message: 'Invalid tokenId.' })
    }

    const params = [req.auth.sub]
    const filters = [
      `p.user_id = $1`,
      `qt.status IN ('booked', 'waiting', 'called', 'in_consultation')`,
    ]
    if (patientId) {
      params.push(patientId.trim())
      filters.push(`qt.patient_id = $${params.length}`)
    }
    if (tokenId) {
      params.push(tokenId.trim())
      filters.push(`qt.id = $${params.length}`)
    }

    const tokenRes = await query(
      `SELECT qt.*,
              p.full_name AS patient_name,
              c.name AS clinic_name,
              c.default_consult_minutes,
              c.cancel_cutoff_minutes,
              c.on_break,
              c.break_message,
              TO_CHAR(s.slot_date, 'YYYY-MM-DD') AS slot_date,
              TO_CHAR(s.start_time, 'HH24:MI:SS') AS start_time,
              TO_CHAR(s.end_time, 'HH24:MI:SS') AS end_time
       FROM public.queue_tokens qt
       JOIN public.patients p ON p.id = qt.patient_id
       JOIN public.clinics c ON c.id = qt.clinic_id
       JOIN public.slots s ON s.id = qt.slot_id
       WHERE ${filters.join(' AND ')}
       ORDER BY CASE WHEN s.slot_date >= CURRENT_DATE THEN 0 ELSE 1 END,
                s.slot_date ASC,
                s.start_time ASC,
                qt.issued_at DESC
       LIMIT 1`,
      params,
    )

    const token = tokenRes.rows[0]
    if (!token) {
      return res.status(200).json({
        hasToken: false,
        yourToken: null,
        nowServing: null,
        peopleAhead: 0,
        waitMinutes: 0,
        token: null,
      })
    }

    const activeRes = await query(
      `SELECT id, token_code
       FROM public.queue_tokens
       WHERE slot_id = $1
         AND status IN ('in_consultation', 'called')
       ORDER BY called_at DESC NULLS LAST
       LIMIT 1`,
      [token.slot_id],
    )
    const activeToken = activeRes.rows[0] || null

    let nowServing = activeToken?.token_code || null
    if (!nowServing) {
      const lastCompletedRes = await query(
        `SELECT token_code
         FROM public.queue_tokens
         WHERE slot_id = $1 AND status = 'completed'
         ORDER BY consultation_ended_at DESC NULLS LAST
         LIMIT 1`,
        [token.slot_id],
      )
      nowServing = lastCompletedRes.rows[0]?.token_code || '—'
    }

    let peopleAhead = 0
    if (!['in_consultation', 'called'].includes(token.status)) {
      const aheadRes = await query(
        `SELECT COUNT(*)::int AS cnt
         FROM public.queue_tokens
         WHERE slot_id = $1
           AND id <> $2
           AND status IN ('waiting', 'booked')
           AND (
             priority_rank < $3
             OR (
               priority_rank = $3
               AND COALESCE(checked_in_at, issued_at) < COALESCE($4::timestamptz, $5::timestamptz)
             )
             OR (
               priority_rank = $3
               AND COALESCE(checked_in_at, issued_at) = COALESCE($4::timestamptz, $5::timestamptz)
               AND token_number < $6
             )
           )`,
        [
          token.slot_id,
          token.id,
          token.priority_rank,
          token.checked_in_at,
          token.issued_at,
          token.token_number,
        ],
      )
      peopleAhead =
        (aheadRes.rows[0]?.cnt || 0) +
        (activeToken && activeToken.id !== token.id ? 1 : 0)
    }

    const waitMinutes = peopleAhead * (token.default_consult_minutes || 15)

    return res.status(200).json({
      hasToken: true,
      yourToken: token.token_code,
      nowServing,
      peopleAhead,
      waitMinutes,
      onBreak: token.on_break,
      breakMessage: token.break_message,
      clinicName: token.clinic_name,
      cancel_cutoff_minutes: token.cancel_cutoff_minutes ?? 30,
      token: {
        id: token.id,
        tokenNumber: token.token_number,
        tokenCode: token.token_code,
        priority: token.priority,
        lane: token.lane,
        status: token.status,
        issuedVia: token.issued_via,
        issuedAt: token.issued_at,
        checkedInAt: token.checked_in_at,
        calledAt: token.called_at,
        patientId: token.patient_id,
        patientName: token.patient_name,
        slotId: token.slot_id,
        slotDate: token.slot_date,
        startTime: token.start_time,
        endTime: token.end_time,
      },
    })
  } catch (error) {
    return next(error)
  }
}

/**
 * POST /api/tokens/:id/check-in
 */
export async function checkInToken(req, res, next) {
  try {
    const { id } = req.params
    if (!isValidUuid(id)) {
      return res.status(400).json({ message: 'Invalid token ID.' })
    }

    const isStaff = CLINIC_ROLES.has(req.auth.role)

    const updated = await withTransaction(async (client) => {
      const tokRes = await client.query(
        `SELECT qt.*, p.user_id AS patient_user_id,
                TO_CHAR(s.slot_date, 'YYYY-MM-DD') AS slot_date_str,
                TO_CHAR(s.start_time, 'HH24:MI:SS') AS start_time_str,
                TO_CHAR(s.end_time, 'HH24:MI:SS') AS end_time_str
         FROM public.queue_tokens qt
         JOIN public.patients p ON p.id = qt.patient_id
         JOIN public.slots s ON s.id = qt.slot_id
         WHERE qt.id = $1
         FOR UPDATE`,
        [id],
      )
      const token = tokRes.rows[0]
      if (!token) {
        throw createHttpError(404, 'Queue token not found.')
      }

      if (isStaff) {
        const staffClinic = await resolveStaffClinic(req.auth.sub, token.clinic_id)
        if (!staffClinic) {
          throw createHttpError(403, 'Token belongs to another clinic.')
        }
      } else if (token.patient_user_id !== req.auth.sub) {
        throw createHttpError(403, 'You cannot check in another patient token.')
      }

      if (token.status !== 'booked') {
        throw createHttpError(
          409,
          `Token cannot be checked in from status "${token.status}".`,
        )
      }

      if (!isStaff) {
        const slotStart = new Date(
          `${token.slot_date_str}T${token.start_time_str}+05:30`,
        )
        const slotEnd = new Date(
          `${token.slot_date_str}T${token.end_time_str}+05:30`,
        )
        const opensAt = slotStart.getTime() - CHECK_IN_EARLY_MINUTES * 60000
        const now = Date.now()
        if (now < opensAt) {
          throw createHttpError(
            409,
            `Check-in opens ${CHECK_IN_EARLY_MINUTES} minutes before your slot.`,
          )
        }
        if (now > slotEnd.getTime()) {
          throw createHttpError(409, 'Check-in is closed because this slot has ended.')
        }
      }

      const nextTokRes = await client.query(
        `UPDATE public.queue_tokens
         SET status = 'waiting',
             checked_in_at = COALESCE(checked_in_at, now())
         WHERE id = $1
         RETURNING *`,
        [token.id],
      )

      await client.query(
        `UPDATE public.appointments
         SET status = 'checked_in'
         WHERE id = $1 AND status = 'booked'`,
        [token.appointment_id],
      )

      return nextTokRes.rows[0]
    })

    return res.status(200).json({ token: updated })
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ message: error.message })
    }
    return next(error)
  }
}

/**
 * PATCH /api/tokens/:id/priority
 */
export async function updateTokenPriority(req, res, next) {
  try {
    const { id } = req.params
    const priority =
      typeof req.body?.priority === 'string'
        ? req.body.priority.trim().toLowerCase()
        : ''

    if (!isValidUuid(id)) {
      return res.status(400).json({ message: 'Invalid token ID.' })
    }
    if (!ALLOWED_PRIORITIES.has(priority)) {
      return res
        .status(400)
        .json({ message: 'Priority must be normal, senior, or emergency.' })
    }

    const updated = await withTransaction(async (client) => {
      const tokRes = await client.query(
        `SELECT * FROM public.queue_tokens WHERE id = $1 FOR UPDATE`,
        [id],
      )
      const token = tokRes.rows[0]
      if (!token) {
        throw createHttpError(404, 'Queue token not found.')
      }

      const staffClinic = await resolveStaffClinic(req.auth.sub, token.clinic_id)
      if (!staffClinic) {
        throw createHttpError(403, 'Token belongs to another clinic.')
      }

      if (token.priority === priority) {
        return token
      }

      const nextRes = await client.query(
        `UPDATE public.queue_tokens
         SET priority = $1
         WHERE id = $2
         RETURNING *`,
        [priority, token.id],
      )

      await client.query(
        `INSERT INTO public.queue_audit_log (token_id, action, old_value, new_value, performed_by)
         VALUES ($1, 'priority_changed', $2, $3, $4)`,
        [token.id, token.priority, priority, req.auth.sub],
      )

      return nextRes.rows[0]
    })

    return res.status(200).json({ token: updated })
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ message: error.message })
    }
    return next(error)
  }
}
