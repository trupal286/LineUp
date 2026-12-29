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
      return
    }
    await transporter.sendMail({ from: process.env.EMAIL_FROM, to, subject, text: message })
  } catch (error) {
    console.error('[notification:email] Delivery failed:', error.message)
  }
}

export async function sendSmsNotification(to, message) {
  try {
    const client = getSmsClient()
    if (!client) {
      console.info('[notification:sms:mock]', { to, message })
      return
    }
    await client.messages.create({
      from: process.env.TWILIO_PHONE_NUMBER,
      to: formatSmsRecipient(to),
      body: message,
    })
  } catch (error) {
    console.error('[notification:sms] Delivery failed:', error.message)
  }
}

function getEventContent(eventType, payload = {}) {
  const token = payload.tokenCode ? ` Token ${payload.tokenCode}.` : ''
  const clinic = payload.clinicName ? ` at ${payload.clinicName}` : ''
  if (eventType === 'booking_confirmed') {
    return {
      subject: 'LineUp booking confirmed',
      message: `Your LineUp queue booking${clinic} is confirmed.${token} We’ll notify you when your turn is approaching.`,
      sms: `LineUp booking confirmed.${token}`,
    }
  }
  if (eventType === 'turn_approaching' || eventType === 'token_called') {
    return {
      subject: 'Your turn at LineUp',
      message: `It’s your turn${clinic}.${token} Please proceed to the clinic now.`,
      sms: `LineUp: Your turn${token} Please proceed to the clinic.`,
    }
  }
  return null
}

export async function sendNotification(user, eventType, payload = {}) {
  try {
    if (!user) return
    const content = getEventContent(eventType, payload)
    if (!content) return
    const tasks = []
    const notifyByEmail = user.notifyByEmail ?? user.notify_by_email ?? true
    const notifyBySms = user.notifyBySms ?? user.notify_by_sms ?? true
    if (notifyByEmail && user.email) {
      tasks.push(sendEmailNotification(user.email, content.subject, content.message))
    }
    if (notifyBySms && user.phone) {
      tasks.push(sendSmsNotification(user.phone, content.sms))
    }
    await Promise.all(tasks)
  } catch (error) {
    console.error('[notification] Failed to process event:', error.message)
  }
}
