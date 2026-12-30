// Edge Function: send-booking-confirmation
// Triggered by a Supabase Database Webhook on INSERT into public.appointments.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { formatTime12h, sendAppointmentNotifications } from '../_shared/notify.ts'

interface WebhookPayload {
  type?: string
  table?: string
  schema?: string
  record?: {
    id?: string
    clinic_id?: string
    slot_id?: string
    patient_id?: string
    booking_type?: string
    status?: string
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(
      JSON.stringify({ error: 'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } },
    )
  }

  let payload: WebhookPayload
  try {
    payload = await req.json()
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const appointmentId = payload?.record?.id
  if (!appointmentId) {
    return new Response(JSON.stringify({ error: 'Missing record.id in webhook payload' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  })

  // Fetch appointment with related clinic, slot, patient, user, and queue token
  const { data: appointment, error: apptErr } = await supabase
    .from('appointments')
    .select(
      `
      id,
      booking_type,
      status,
      clinics ( name, address, phone ),
      slots ( slot_date, start_time, end_time ),
      patients (
        full_name,
        phone,
        users ( email, phone, notify_by_email, notify_by_sms )
      ),
      queue_tokens ( token_code, token_number, estimated_wait_minutes )
      `,
    )
    .eq('id', appointmentId)
    .single()

  if (apptErr || !appointment) {
    console.error('Failed to fetch appointment:', apptErr)
    return new Response(
      JSON.stringify({ error: 'Appointment not found', details: apptErr?.message }),
      { status: 404, headers: { 'Content-Type': 'application/json' } },
    )
  }

  const clinic = Array.isArray(appointment.clinics)
    ? appointment.clinics[0]
    : appointment.clinics
  const slot = Array.isArray(appointment.slots)
    ? appointment.slots[0]
    : appointment.slots
  const patient = Array.isArray(appointment.patients)
    ? appointment.patients[0]
    : appointment.patients
  const user = patient?.users
    ? Array.isArray(patient.users)
      ? patient.users[0]
      : patient.users
    : null
  const token = Array.isArray(appointment.queue_tokens)
    ? appointment.queue_tokens[0]
    : appointment.queue_tokens

  const email = user?.email || null
  const phone = user?.phone || patient?.phone || null
  const clinicName = clinic?.name || 'LineUp Clinic'
  const slotDate = slot?.slot_date || 'Upcoming'
  const startTime = slot?.start_time ? formatTime12h(slot.start_time) : 'Scheduled time'
  const endTime = slot?.end_time ? formatTime12h(slot.end_time) : ''
  const timeRange = endTime ? `${startTime} - ${endTime}` : startTime
  const tokenInfo = token?.token_code ? ` (Token: ${token.token_code})` : ''
  const patientName = patient?.full_name || 'Patient'

  const subject = `Appointment Confirmed — ${clinicName}${tokenInfo}`
  const text = [
    `Hi ${patientName},`,
    ``,
    `Your appointment at ${clinicName} is confirmed.`,
    `Date: ${slotDate}`,
    `Time: ${timeRange}`,
    token?.token_code ? `Queue Token: ${token.token_code}` : null,
    `Booking Type: ${appointment.booking_type}`,
    ``,
    `We will send you reminders 30 and 15 minutes before your appointment.`,
  ]
    .filter((line) => line !== null)
    .join('\n')

  const html = `
    <div style="font-family: sans-serif; line-height: 1.5; color: #111;">
      <h2>Appointment Confirmed</h2>
      <p>Hi ${patientName},</p>
      <p>Your appointment at <strong>${clinicName}</strong> is confirmed.</p>
      <ul>
        <li><strong>Date:</strong> ${slotDate}</li>
        <li><strong>Time:</strong> ${timeRange}</li>
        ${token?.token_code ? `<li><strong>Queue Token:</strong> ${token.token_code}</li>` : ''}
        <li><strong>Booking Type:</strong> ${appointment.booking_type}</li>
      </ul>
      <p>We will send you reminders 30 minutes and 15 minutes before your appointment.</p>
    </div>
  `

  const smsBody =
    `LineUp: Appointment confirmed at ${clinicName} on ${slotDate} at ${startTime}${tokenInfo}. ` +
    `Reminders will be sent 30 & 15 min prior.`

  const results = await sendAppointmentNotifications({
    email,
    phone,
    notifyByEmail: user?.notify_by_email ?? true,
    notifyBySms: user?.notify_by_sms ?? true,
    subject,
    html,
    text,
    smsBody,
  })

  return new Response(
    JSON.stringify({
      ok: true,
      appointment_id: appointmentId,
      results,
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  )
})
