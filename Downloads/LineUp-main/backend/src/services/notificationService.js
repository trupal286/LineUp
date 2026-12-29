import nodemailer from 'nodemailer'
import twilio from 'twilio'

let emailTransporter
let smsClient

function getEmailTransporter() {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, EMAIL_FROM } = process.env
  if (!SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASSWORD || !EMAIL_FROM) {
    return null
  }
  emailTransporter ||= nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT),
    secure: String(process.env.SMTP_SECURE).toLowerCase() === 'true',
    auth: { user: SMTP_USER, pass: SMTP_PASSWORD },
  })
  return emailTransporter
}

function getSmsClient() {
  const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN } = process.env
  if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !process.env.TWILIO_PHONE_NUMBER) {
    return null
  }
  smsClient ||= twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN)
  return smsClient
}

function formatSmsRecipient(phone) {
  const value = String(phone).trim()
  if (value.startsWith('+')) return value
  const digits = value.replace(/\D/g, '')
  const countryCode = String(process.env.TWILIO_DEFAULT_COUNTRY_CODE || '+91')
    .replace(/[^\d+]/g, '')
  if (digits.length === 10) return `${countryCode}${digits}`
  if (countryCode === '+91' && digits.length === 12 && digits.startsWith('91')) {
    return `+${digits}`
  }
  return `${countryCode}${digits}`
}

export async function sendEmailNotification(to, subject, message) {
  try {
    const transporter = getEmailTransporter()
    if (!transporter) {
      console.info('[notification:email:mock]', { to, subject, message })
      return 'mocked'
    }
    await transporter.sendMail({ from: process.env.EMAIL_FROM, to, subject, text: message })
    return 'sent'
  } catch (error) {
    console.error('[notification:email] Delivery failed:', error.message)
    return 'failed'
  }
}

export async function sendSmsNotification(to, message) {
  try {
    const client = getSmsClient()
    if (!client) {
      console.info('[notification:sms:mock]', { to, message })
      return 'mocked'
    }
    await client.messages.create({
      from: process.env.TWILIO_PHONE_NUMBER,
      to: formatSmsRecipient(to),
      body: message,
    })
    return 'sent'
  } catch (error) {
    console.error('[notification:sms] Delivery failed:', error.message)
    return 'failed'
  }
}

function formatAppointmentTime(slotDate, startTime) {
  if (!slotDate || !startTime) return ''
  const value = new Date(`${slotDate}T${startTime}+05:30`)
  if (Number.isNaN(value.getTime())) return ''
  return value.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export function getEventContent(eventType, payload = {}) {
  const token = payload.tokenCode ? ` Token ${payload.tokenCode}.` : ''
  const clinic = payload.clinicName ? ` at ${payload.clinicName}` : ''
  const appointmentTime = formatAppointmentTime(payload.slotDate, payload.startTime)
  const date = payload.slotDate ? ` on ${payload.slotDate}` : ''
  const time = appointmentTime ? ` at ${appointmentTime}` : ''

  if (eventType === 'booking_confirmed') {
    return {
      subject: 'LineUp appointment confirmed',
      message: `Your appointment${clinic}${date}${time} is confirmed.${token}`,
      sms: `LineUp: Appointment confirmed${date}${time}.${token}`,
    }
  }
  if (eventType === 'reminder_30m' || eventType === 'reminder_15m') {
    const minutes = eventType === 'reminder_30m' ? 30 : 15
    return {
      subject: `LineUp appointment reminder: ${minutes} minutes`,
      message: `Reminder: your LineUp appointment${clinic}${date}${time} starts in ${minutes} minutes.${token}`,
      sms: `LineUp reminder: appointment in ${minutes} min${time}.${token}`,
    }
  }
  if (eventType === 'turn_approaching' || eventType === 'token_called') {
    return {
      subject: 'Your turn at LineUp',
      message: `It is your turn${clinic}.${token} Please proceed to the clinic now.`,
      sms: `LineUp: Your turn${token} Please proceed to the clinic.`,
    }
  }
  return null
}

export async function sendNotification(user, eventType, payload = {}) {
  try {
    if (!user) return {}
    const content = getEventContent(eventType, payload)
    if (!content) return {}
    const results = {}
    const notifyByEmail = user.notifyByEmail ?? user.notify_by_email ?? true
    const notifyBySms = user.notifyBySms ?? user.notify_by_sms ?? true
    if (notifyByEmail && user.email) {
      results.email = await sendEmailNotification(user.email, content.subject, content.message)
    }
    if (notifyBySms && user.phone) {
      results.sms = await sendSmsNotification(user.phone, content.sms)
    }
    return results
  } catch (error) {
    console.error('[notification] Failed to process event:', error.message)
    return { error: true }
  }
}

export async function queueAppointmentNotifications(client, { appointmentId, user, slot, tokenCode, clinicName }) {
  if (!user) return
  const start = new Date(`${slot.slot_date_str}T${slot.start_time_str}+05:30`)
  const now = new Date()
  const events = [{ eventType: 'booking_confirmed', scheduledFor: now }]

  if (!Number.isNaN(start.getTime())) {
    for (const offset of [30, 15]) {
      const scheduledFor = new Date(start.getTime() - offset * 60000)
      if (scheduledFor > now) {
        events.push({
          eventType: `reminder_${offset}m`,
          scheduledFor,
        })
      }
    }
  }

  const channels = []
  const emailEnabled = user.notify_by_email ?? true
  const smsEnabled = user.notify_by_sms ?? true
  if (emailEnabled && user.email) channels.push({ channel: 'email', recipient: user.email })
  if (smsEnabled && user.phone) channels.push({ channel: 'sms', recipient: user.phone })
  if (channels.length === 0) return

  for (const event of events) {
    for (const delivery of channels) {
      await client.query(
        `INSERT INTO public.notification_deliveries (
           appointment_id, event_type, channel, recipient, scheduled_for,
           token_code, clinic_name, slot_date, start_time
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, $9::time)
         ON CONFLICT (appointment_id, event_type, channel) DO NOTHING`,
        [
          appointmentId,
          event.eventType,
          delivery.channel,
          delivery.recipient,
          event.scheduledFor,
          tokenCode,
          clinicName,
          slot.slot_date_str,
          slot.start_time_str,
        ],
      )
    }
  }
}
