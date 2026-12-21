import { query } from '../config/db.js'
import {
  formatSlotRow,
  getTodayIsoDate,
  isValidIsoDate,
  resolveClinic,
  resolveStaffClinic,
} from '../utils/clinic.js'

const SLOT_SELECT_COLUMNS = `
  id,
  clinic_id,
  template_id,
  staff_id,
  TO_CHAR(slot_date, 'YYYY-MM-DD') AS slot_date_str,
  TO_CHAR(start_time, 'HH24:MI:SS') AS start_time_str,
  TO_CHAR(end_time, 'HH24:MI:SS') AS end_time_str,
  max_patients,
  overflow_count,
  booked_count,
  last_token_number,
  status,
  created_at
`

/**
 * GET /api/slots?date=YYYY-MM-DD
 * Optional: ?from=YYYY-MM-DD&to=YYYY-MM-DD&clinicId=<uuid>
 */
export async function listSlots(req, res, next) {
  try {
    const clinic = await resolveClinic(req.query.clinicId)
    if (!clinic) {
      return res.status(404).json({ message: 'Clinic not found.' })
    }

    const { date, from, to } = req.query

    if (date !== undefined) {
      if (!isValidIsoDate(date)) {
        return res
          .status(400)
          .json({ message: 'Query parameter "date" must be YYYY-MM-DD.' })
      }

      const slotDate = date.trim()
      const existingCheck = await query(
        `SELECT 1 FROM public.slots WHERE clinic_id = $1 AND slot_date = $2::date LIMIT 1`,
        [clinic.id, slotDate],
      )

      if (existingCheck.rows.length === 0) {
        const today = getTodayIsoDate()
        const maxAutoDate = new Date()
        maxAutoDate.setDate(maxAutoDate.getDate() + 30)
        const maxAutoIso = maxAutoDate.toISOString().slice(0, 10)
        if (slotDate >= today && slotDate <= maxAutoIso) {
          await query(`SELECT public.generate_slots($1::date, $1::date)`, [
            slotDate,
          ])
        }
      }

      const slotsRes = await query(
        `SELECT ${SLOT_SELECT_COLUMNS}
         FROM public.slots
         WHERE clinic_id = $1
           AND slot_date = $2::date
           AND status <> 'cancelled'
         ORDER BY start_time ASC`,
        [clinic.id, slotDate],
      )

      return res.status(200).json(slotsRes.rows.map(formatSlotRow))
    }

    const fromDate = isValidIsoDate(from) ? from.trim() : getTodayIsoDate()
    let toDate = isValidIsoDate(to) ? to.trim() : null
    if (!toDate) {
      const end = new Date(`${fromDate}T00:00:00Z`)
      end.setUTCDate(end.getUTCDate() + 6)
      toDate = end.toISOString().slice(0, 10)
    }

    const slotsRes = await query(
      `SELECT ${SLOT_SELECT_COLUMNS}
       FROM public.slots
       WHERE clinic_id = $1
         AND slot_date BETWEEN $2::date AND $3::date
         AND status <> 'cancelled'
       ORDER BY slot_date ASC, start_time ASC`,
      [clinic.id, fromDate, toDate],
    )

    return res.status(200).json(slotsRes.rows.map(formatSlotRow))
  } catch (error) {
    return next(error)
  }
}

/**
 * POST /api/slots/generate
 * Generates slot instances from active templates for [from, to].
 */
export async function generateSlotsHandler(req, res, next) {
  try {
    const staffClinic = await resolveStaffClinic(req.auth.sub)
    if (!staffClinic) {
      return res
        .status(403)
        .json({ message: 'No active clinic membership found.' })
    }

    const fromDate = isValidIsoDate(req.body?.from)
      ? req.body.from.trim()
      : getTodayIsoDate()
    let toDate = isValidIsoDate(req.body?.to) ? req.body.to.trim() : null
    if (!toDate) {
      const end = new Date(`${fromDate}T00:00:00Z`)
      end.setUTCDate(end.getUTCDate() + 14)
      toDate = end.toISOString().slice(0, 10)
    }

    if (toDate < fromDate) {
      return res
        .status(400)
        .json({ message: '"to" date must be on or after "from" date.' })
    }

    const genRes = await query(
      `SELECT public.generate_slots($1::date, $2::date) AS generated_count`,
      [fromDate, toDate],
    )

    return res.status(200).json({
      from: fromDate,
      to: toDate,
      generatedCount: genRes.rows[0]?.generated_count || 0,
    })
  } catch (error) {
    return next(error)
  }
}
