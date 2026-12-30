// Shared notification helper for Supabase Edge Functions (Deno-compatible).
// Uses native fetch() — no Node SDKs required.
// Falls back cleanly to mock logging when provider secrets are not configured.

declare const Deno: {
  env: {
    get(key: string): string | undefined
  }
}

export interface EmailPayload {
  to: string
  subject: string
  html: string
  text?: string
}

export interface SmsPayload {
  to: string
  body: string
}

export interface SendResult {
  ok: boolean
  mocked?: boolean
  id?: string
  error?: string
}

export async function sendEmail(payload: EmailPayload): Promise<SendResult> {
  const apiKey = Deno.env.get('RESEND_API_KEY')
  const fromEmail = Deno.env.get('RESEND_FROM_EMAIL')

  if (!apiKey || !fromEmail) {
    console.log('[MOCK EMAIL]', {
      from: fromEmail || 'noreply@mock.local',
      to: payload.to,
      subject: payload.subject,
      text: payload.text || payload.html,
    })
    return { ok: true, mocked: true }
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [payload.to],
        subject: payload.subject,
        html: payload.html,
        text: payload.text,
      }),
    })

    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      const errorMsg = `Resend API error (${res.status}): ${JSON.stringify(data)}`
      console.error(errorMsg)
      return { ok: false, error: errorMsg }
    }

    return { ok: true, id: data?.id }
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err)
    console.error('[EMAIL SEND FAILED]', errorMsg)
    return { ok: false, error: errorMsg }
  }
}

export async function sendSms(payload: SmsPayload): Promise<SendResult> {
  const accountSid = Deno.env.get('TWILIO_ACCOUNT_SID')
  const authToken = Deno.env.get('TWILIO_AUTH_TOKEN')
  const fromPhone = Deno.env.get('TWILIO_PHONE_NUMBER')

  if (!accountSid || !authToken || !fromPhone) {
    console.log('[MOCK SMS]', {
      from: fromPhone || '+10000000000',
      to: payload.to,
      body: payload.body,
    })
    return { ok: true, mocked: true }
  }

  try {
    const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(
      accountSid,
    )}/Messages.json`
    const credentials = btoa(`${accountSid}:${authToken}`)
    const form = new URLSearchParams({
      From: fromPhone,
      To: payload.to,
      Body: payload.body,
    })

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${credentials}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    })

    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      const errorMsg = `Twilio API error (${res.status}): ${JSON.stringify(data)}`
      console.error(errorMsg)
      return { ok: false, error: errorMsg }
    }

    return { ok: true, id: data?.sid }
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err)
    console.error('[SMS SEND FAILED]', errorMsg)
    return { ok: false, error: errorMsg }
  }
}

export async function sendAppointmentNotifications(opts: {
  email?: string | null
  phone?: string | null
  notifyByEmail?: boolean
  notifyBySms?: boolean
  subject: string
  html: string
  text: string
  smsBody: string
}): Promise<{ email: SendResult | null; sms: SendResult | null }> {
  let emailResult: SendResult | null = null
  let smsResult: SendResult | null = null

  if (opts.email && opts.notifyByEmail !== false) {
    try {
      emailResult = await sendEmail({
        to: opts.email,
        subject: opts.subject,
        html: opts.html,
        text: opts.text,
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error('[NOTIFICATION EMAIL ERROR]', msg)
      emailResult = { ok: false, error: msg }
    }
  }

  if (opts.phone && opts.notifyBySms !== false) {
    try {
      smsResult = await sendSms({
        to: opts.phone,
        body: opts.smsBody,
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error('[NOTIFICATION SMS ERROR]', msg)
      smsResult = { ok: false, error: msg }
    }
  }

  return { email: emailResult, sms: smsResult }
}

export function formatTime12h(timeStr: string): string {
  const [hStr = '0', mStr = '00'] = timeStr.split(':')
  const h = Number(hStr)
  if (Number.isNaN(h)) return timeStr
  const suffix = h >= 12 ? 'PM' : 'AM'
  const hour12 = h % 12 === 0 ? 12 : h % 12
  return `${hour12}:${mStr.slice(0, 2)} ${suffix}`
}
