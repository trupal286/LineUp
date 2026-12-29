import { query } from '../config/db.js'
import {
  ensureSlotsForDateRange,
  formatSlotRow,
  getClinicDoctors,
  getTodayIsoDate,
  isValidIsoDate,
  resolveClinic,
  resolveStaffClinic,
} from '../utils/clinic.js'

const SLOT_SELECT_COLUMNS = `
  s.id,
  s.clinic_id,
  s.template_id,
  s.staff_id,
  TO_CHAR(s.slot_date, 'YYYY-MM-DD') AS slot_date_str,
  TO_CHAR(s.start_time, 'HH24:MI:SS') AS start_time_str,
  TO_CHAR(s.end_time, 'HH24:MI:SS') AS end_time_str,
  s.max_patients,
  s.overflow_count,
  s.booked_count,
  s.last_token_number,
  s.status,
  s.created_at,
  st.slot_label,
  u.full_name AS staff_name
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

    const doctors = await getClinicDoctors(clinic.id)
    const defaultDoctorName =
      doctors.find((d) => d.staffRole === 'doctor')?.fullName ||
      doctors[0]?.fullName ||
      ''

    const { date, from, to } = req.query

    if (date !== undefined) {
      if (!isValidIsoDate(date)) {
        return res
          .status(400)
          .json({ message: 'Query parameter "date" must be YYYY-MM-DD.' })
      }

      const slotDate = date.trim()
      await ensureSlotsForDateRange(clinic.id, slotDate, slotDate)

      const slotsRes = await query(
        `SELECT ${SLOT_SELECT_COLUMNS}
         FROM public.slots s
         LEFT JOIN public.slot_templates st ON st.id = s.template_id
         LEFT JOIN public.clinic_staff cs ON cs.id = s.staff_id
         LEFT JOIN public.users u ON u.id = cs.user_id
         WHERE s.clinic_id = $1
           AND s.slot_date = $2::date
           AND s.status <> 'cancelled'
         ORDER BY s.start_time ASC`,
        [clinic.id, slotDate],
      )

      return res.status(200).json(
        slotsRes.rows.map((row) =>
          formatSlotRow({
            ...row,
            clinic_name: clinic.name,
            doctor_name: row.staff_name || defaultDoctorName,
          }),
        ),
      )
    }

    const fromDate = isValidIsoDate(from) ? from.trim() : getTodayIsoDate()
    let toDate = isValidIsoDate(to) ? to.trim() : null
    if (!toDate) {
      const end = new Date(`${fromDate}T00:00:00Z`)
      end.setUTCDate(end.getUTCDate() + 6)
      toDate = end.toISOString().slice(0, 10)
    }

    await ensureSlotsForDateRange(clinic.id, fromDate, toDate)

    const slotsRes = await query(
      `SELECT ${SLOT_SELECT_COLUMNS}
       FROM public.slots s
       LEFT JOIN public.slot_templates st ON st.id = s.template_id
       LEFT JOIN public.clinic_staff cs ON cs.id = s.staff_id
       LEFT JOIN public.users u ON u.id = cs.user_id
       WHERE s.clinic_id = $1
         AND s.slot_date BETWEEN $2::date AND $3::date
         AND s.status <> 'cancelled'
       ORDER BY s.slot_date ASC, s.start_time ASC`,
      [clinic.id, fromDate, toDate],
    )

    return res.status(200).json(
      slotsRes.rows.map((row) =>
        formatSlotRow({
          ...row,
          clinic_name: clinic.name,
          doctor_name: row.staff_name || defaultDoctorName,
        }),
      ),
    )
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
