import { query, withTransaction } from '../config/db.js'
import {
  getEventContent,
  sendEmailNotification,
  sendSmsNotification,
} from './notificationService.js'

const POLL_INTERVAL_MS = 15_000
const MAX_ATTEMPTS = 5
const BATCH_SIZE = 25

async function claimDueDeliveries() {
  return withTransaction(async (client) => {
    await client.query(
      `UPDATE public.notification_deliveries
       SET status = 'queued', updated_at = now()
       WHERE status = 'sending'
         AND updated_at < now() - interval '2 minutes'`,
    )

    const due = await client.query(
      `SELECT d.*
       FROM public.notification_deliveries d
       JOIN public.appointments a ON a.id = d.appointment_id
       JOIN public.slots s ON s.id = a.slot_id
       WHERE d.status = 'queued'
         AND d.scheduled_for <= now()
         AND a.status IN ('booked', 'checked_in')
         AND (
           d.event_type = 'booking_confirmed'
           OR (s.slot_date + s.start_time) AT TIME ZONE 'Asia/Kolkata' > now()
         )
       ORDER BY d.scheduled_for ASC
       LIMIT $1
       FOR UPDATE OF d SKIP LOCKED`,
      [BATCH_SIZE],
    )

    if (due.rows.length === 0) return []
    const ids = due.rows.map((row) => row.id)
    await client.query(
      `UPDATE public.notification_deliveries
       SET status = 'sending', attempts = attempts + 1, updated_at = now()
       WHERE id = ANY($1::uuid[])`,
      [ids],
    )
    return due.rows.map((row) => ({ ...row, attempts: row.attempts + 1 }))
  })
}

async function deliver(job) {
  const eventType = job.event_type
  const content = getEventContent(eventType, {
    tokenCode: job.token_code,
    clinicName: job.clinic_name,
    slotDate: job.slot_date instanceof Date
      ? job.slot_date.toISOString().slice(0, 10)
      : String(job.slot_date).slice(0, 10),
    startTime: job.start_time,
  })
  if (!content) return 'failed'

  return job.channel === 'email'
    ? sendEmailNotification(job.recipient, content.subject, content.message)
    : sendSmsNotification(job.recipient, content.sms)
}

async function processDelivery(job) {
  let result = 'failed'
  try {
    result = await deliver(job)
  } catch (error) {
    console.error('[notification:worker] Delivery failed:', error.message)
  }

  if (result === 'sent' || result === 'mocked') {
    await query(
      `UPDATE public.notification_deliveries
       SET status = $2::varchar,
           sent_at = CASE WHEN $2::text = 'sent' THEN now() ELSE NULL END,
           last_error = NULL,
           updated_at = now()
       WHERE id = $1`,
      [job.id, result],
    )
    console.info(`[notification:worker] ${result} ${job.event_type} by ${job.channel}`)
    return
  }

  const terminal = job.attempts >= MAX_ATTEMPTS
  const retryDelaySeconds = Math.min(30 * 2 ** (job.attempts - 1), 900)
  await query(
    `UPDATE public.notification_deliveries
     SET status = $2::varchar,
         scheduled_for = CASE WHEN $2::text = 'queued'
           THEN now() + ($3::int * interval '1 second')
           ELSE scheduled_for END,
         last_error = 'Provider delivery failed',
         updated_at = now()
     WHERE id = $1`,
    [job.id, terminal ? 'failed' : 'queued', retryDelaySeconds],
  )
}

let isProcessing = false
let intervalId

async function processDueNotifications() {
  if (isProcessing) return
  isProcessing = true
  try {
    const jobs = await claimDueDeliveries()
    for (const job of jobs) {
      await processDelivery(job)
    }
  } catch (error) {
    console.error('[notification:worker] Queue poll failed:', error.message)
  } finally {
    isProcessing = false
  }
}

export function startNotificationWorker() {
  if (intervalId) return () => stopNotificationWorker()
  void processDueNotifications()
  intervalId = setInterval(processDueNotifications, POLL_INTERVAL_MS)
  intervalId.unref?.()
  console.info(`[notification:worker] Polling every ${POLL_INTERVAL_MS / 1000}s`)
  return () => stopNotificationWorker()
}

export function stopNotificationWorker() {
  if (intervalId) clearInterval(intervalId)
  intervalId = null
}
