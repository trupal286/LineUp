// Edge Function: send-appointment-reminders
// Invoked every minute by pg_cron via pg_net.
// Finds upcoming booked/checked_in appointments ~30m and ~15m away,
// sends Email & SMS reminders, and marks reminder_30m_sent / reminder_15m_sent = true.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { formatTime12h, sendAppointmentNotifications } from '../_shared/notify.ts'

// Matches the repository's clinic timezone convention (Asia/Kolkata, +05:30).
// Override with CLINIC_TZ_OFFSET env var if needed (e.g. "+00:00", "+05:30").
const CLINIC_TZ_OFFSET = Deno.env.get('CLINIC_TZ_OFFSET') || '+05:30'

function getAppointmentUtcMs(slotDate: string, startTime: string): number | null {
  const timePart = startTime.length === 5 ? `${startTime}:00` : startTime
  const dt = new Date(`${slotDate}T${timePart}${CLINIC_TZ_OFFSET}`)
  const ms = dt.getTime()
  return Number.isNaN(ms) ? null : ms
}

Deno.serve(async (_req) => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(
      JSON.stringify({ error: 'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } },
    )
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  })

  const nowMs = Date.now()

  // Fetch active appointments that still need either the 30m or 15m reminder
  const { data: appointments, error } = await supabase
    .from('appointments')
    .select(
      `
      id,
      status,
      reminder_30m_sent,
      reminder_15m_sent,
      clinics ( name ),
      slots ( slot_date, start_time, end_time ),
      patients (
        full_name,
        phone,
        users ( email, phone, notify_by_email, notify_by_sms )
      ),
      queue_tokens ( token_code )
      `,
    )
    .in('status', ['booked', 'checked_in'])
    .or('reminder_30m_sent.eq.false,reminder_15m_sent.eq.false')

  if (error) {
    console.error('Failed to query appointments:', error)
    return new Response(
      JSON.stringify({ error: 'Database query failed', details: error.message }),
      { status: 500, headers: { 'Content-Type': 'application/json' } },
    )
  }

  const summary = {
    checked: appointments?.length ?? 0,
    reminders_30m_sent: 0,
    reminders_15m_sent: 0,
    errors: [] as Array<{ appointment_id: string; error: string }>,
  }

  for (const appt of appointments ?? []) {
    try {
      const slot = Array.isArray(appt.slots) ? appt.slots[0] : appt.slots
      if (!slot?.slot_date || !slot?.start_time) continue

      const apptUtcMs = getAppointmentUtcMs(slot.slot_date, slot.start_time)
      if (apptUtcMs === null) continue

      const minutesUntil = (apptUtcMs - nowMs) / 60000

      // Determine if a reminder window applies
      const due30m =
        !appt.reminder_30m_sent && minutesUntil > 25 && minutesUntil <= 35
      const due15m =
        !appt.reminder_15m_sent && minutesUntil > 10 && minutesUntil <= 20

      if (!due30m && !due15m) continue

      const clinic = Array.isArray(appt.clinics) ? appt.clinics[0] : appt.clinics
      const patient = Array.isArray(appt.patients) ? appt.patients[0] : appt.patients
      const user = patient?.users
        ? Array.isArray(patient.users)
          ? patient.users[0]
          : patient.users
        : null
      const token = Array.isArray(appt.queue_tokens)
        ? appt.queue_tokens[0]
        : appt.queue_tokens

      const email = user?.email || null
      const phone = user?.phone || patient?.phone || null
      const clinicName = clinic?.name || 'LineUp Clinic'
      const patientName = patient?.full_name || 'Patient'
      const startTime = formatTime12h(slot.start_time)
      const tokenInfo = token?.token_code ? ` (Token: ${token.token_code})` : ''

      if (due30m) {
        const subject = `Reminder: Your appointment at ${clinicName} is in 30 minutes`
        const text =
          `Hi ${patientName}, your appointment at ${clinicName} is in ~30 minutes ` +
          `(${slot.slot_date} at ${startTime})${tokenInfo}.`
        const html = `
          <div style="font-family: sans-serif; line-height: 1.5; color: #111;">
            <h2>Appointment Reminder (30 Minutes)</h2>
            <p>Hi ${patientName},</p>
            <p>Your appointment at <strong>${clinicName}</strong> starts in about <strong>30 minutes</strong>.</p>
            <ul>
              <li><strong>Date:</strong> ${slot.slot_date}</li>
              <li><strong>Time:</strong> ${startTime}</li>
              ${token?.token_code ? `<li><strong>Queue Token:</strong> ${token.token_code}</li>` : ''}
            </ul>
          </div>
        `
        const smsBody = `LineUp Reminder: Your appointment at ${clinicName} is in 30 min (${startTime})${tokenInfo}.`

        await sendAppointmentNotifications({
          email,
          phone,
          notifyByEmail: user?.notify_by_email ?? true,
          notifyBySms: user?.notify_by_sms ?? true,
          subject,
          html,
          text,
          smsBody,
        })

        const { error: updErr } = await supabase
          .from('appointments')
          .update({ reminder_30m_sent: true })
          .eq('id', appt.id)

        if (updErr) {
          summary.errors.push({ appointment_id: appt.id, error: updErr.message })
        } else {
          summary.reminders_30m_sent += 1
        }
      }

      if (due15m) {
        const subject = `Reminder: Your appointment at ${clinicName} is in 15 minutes`
        const text =
          `Hi ${patientName}, your appointment at ${clinicName} is in ~15 minutes ` +
          `(${slot.slot_date} at ${startTime})${tokenInfo}.`
        const html = `
          <div style="font-family: sans-serif; line-height: 1.5; color: #111;">
            <h2>Appointment Reminder (15 Minutes)</h2>
            <p>Hi ${patientName},</p>
            <p>Your appointment at <strong>${clinicName}</strong> starts in about <strong>15 minutes</strong>.</p>
            <ul>
              <li><strong>Date:</strong> ${slot.slot_date}</li>
              <li><strong>Time:</strong> ${startTime}</li>
              ${token?.token_code ? `<li><strong>Queue Token:</strong> ${token.token_code}</li>` : ''}
            </ul>
          </div>
        `
        const smsBody = `LineUp Reminder: Your appointment at ${clinicName} is in 15 min (${startTime})${tokenInfo}. Please head in!`

        await sendAppointmentNotifications({
          email,
          phone,
          notifyByEmail: user?.notify_by_email ?? true,
          notifyBySms: user?.notify_by_sms ?? true,
          subject,
          html,
          text,
          smsBody,
        })

        const { error: updErr } = await supabase
          .from('appointments')
          .update({ reminder_15m_sent: true })
          .eq('id', appt.id)

        if (updErr) {
          summary.errors.push({ appointment_id: appt.id, error: updErr.message })
        } else {
          summary.reminders_15m_sent += 1
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      summary.errors.push({ appointment_id: appt.id, error: msg })
    }
  }

  return new Response(JSON.stringify({ ok: true, ...summary }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
})
