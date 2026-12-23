import { useEffect, useState } from 'react'

/**
 * Shared clinic timezone helpers (Asia/Kolkata, IST, UTC+05:30).
 * Always evaluates slot start/end/cutoff windows in the clinic's time zone,
 * never the user's browser time zone.
 */

export const CLINIC_TIME_ZONE = 'Asia/Kolkata'
export const CLINIC_UTC_OFFSET = '+05:30'
export const DEFAULT_CANCEL_CUTOFF_MINUTES = 30
export const DEFAULT_CHECKIN_EARLY_MINUTES = 30

function normalizeTimeHms(timeStr = '') {
  const parts = String(timeStr).trim().split(':')
  if (parts.length < 2) return ''
  const hh = parts[0].padStart(2, '0')
  const mm = parts[1].padStart(2, '0')
  const ss = (parts[2] || '00').slice(0, 2).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

export function getTodayIsoIst(now = new Date()) {
  const dateObj = now instanceof Date ? now : new Date(now)
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: CLINIC_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(dateObj)
}

export function parseSlotDateTimeIst(slotDate, timeStr) {
  const datePart = String(slotDate || '').trim().slice(0, 10)
  const timePart = normalizeTimeHms(timeStr)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart) || !timePart) return null
  const parsed = new Date(`${datePart}T${timePart}${CLINIC_UTC_OFFSET}`)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

export function formatTimeIst(value) {
  if (!value) return ''

  // Handle bare HH:MM or HH:MM:SS slot time strings in clinic IST.
  if (typeof value === 'string' && /^\d{1,2}:\d{2}(:\d{2})?$/.test(value.trim())) {
    const dt = parseSlotDateTimeIst('2026-01-01', value.trim())
    if (!dt) return value
    return dt.toLocaleTimeString('en-US', {
      timeZone: CLINIC_TIME_ZONE,
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    })
  }

  const dt = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(dt.getTime())) return ''
  return dt.toLocaleTimeString('en-US', {
    timeZone: CLINIC_TIME_ZONE,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
}

export function isSlotEndedIst(slotDate, endTime, now = Date.now()) {
  const endDt = parseSlotDateTimeIst(slotDate, endTime)
  if (!endDt) return false
  const nowMs = now instanceof Date ? now.getTime() : Number(now)
  return nowMs > endDt.getTime()
}

/**
 * Treats an appointment as "Missed" when its slot end time has passed in Asia/Kolkata
 * and its status is still 'booked' (never checked in, called, completed, or cancelled).
 *
 * TODO: needs backend — server-side job should mark unattended past appointments as no_show.
 */
export function isAppointmentMissed(appt, now = Date.now()) {
  if (!appt) return false
  const rawStatus = appt.token_status || appt.tokenStatus || appt.status || ''
  if (rawStatus !== 'booked') return false

  const slotDate = appt.slot_date || appt.slotDate || ''
  const endTime = appt.end_time || appt.endTime || ''
  return isSlotEndedIst(slotDate, endTime, now)
}

export function getCancelWindowInfo(
  slotDate,
  startTime,
  cutoffMinutes = DEFAULT_CANCEL_CUTOFF_MINUTES,
  now = Date.now(),
) {
  const cutoffMins =
    typeof cutoffMinutes === 'number' && cutoffMinutes >= 0
      ? cutoffMinutes
      : DEFAULT_CANCEL_CUTOFF_MINUTES
  const startDt = parseSlotDateTimeIst(slotDate, startTime)
  if (!startDt) {
    return {
      isOpen: true,
      cutoffMinutes: cutoffMins,
      cutoffTimeLabel: '',
      ruleMessage: `You can cancel until ${cutoffMins} minutes before your slot.`,
      closedMessage: `Cancellations are closed within ${cutoffMins} minutes of your slot.`,
    }
  }

  const cutoffDt = new Date(startDt.getTime() - cutoffMins * 60000)
  const cutoffTimeLabel = formatTimeIst(cutoffDt)
  const nowMs = now instanceof Date ? now.getTime() : Number(now)
  const isOpen = nowMs <= cutoffDt.getTime()

  return {
    isOpen,
    cutoffMinutes: cutoffMins,
    cutoffTimeLabel,
    ruleMessage: `You can cancel until ${cutoffMins} minutes before your slot (until ${cutoffTimeLabel}).`,
    closedMessage: `Cancellations closed at ${cutoffTimeLabel} (${cutoffMins} minutes before your slot).`,
  }
}

/**
 * Advisory client-side check-in window in Asia/Kolkata (backend has no window enforcement yet).
 * Opens 30 min before start_time and runs until end_time.
 *
 * TODO: needs backend — enforce check-in time window server-side in POST /api/tokens/:id/check-in.
 */
export function getCheckInWindowState(
  slotDate,
  startTime,
  endTime,
  now = Date.now(),
  earlyMinutes = DEFAULT_CHECKIN_EARLY_MINUTES,
) {
  const startDt = parseSlotDateTimeIst(slotDate, startTime)
  const endDt = parseSlotDateTimeIst(slotDate, endTime)
  if (!startDt || !endDt) {
    return {
      state: 'open',
      opensAtLabel: '',
      closesAtLabel: '',
    }
  }

  const openDt = new Date(startDt.getTime() - earlyMinutes * 60000)
  const nowMs = now instanceof Date ? now.getTime() : Number(now)
  const opensAtLabel = formatTimeIst(openDt)
  const closesAtLabel = formatTimeIst(endDt)

  if (nowMs < openDt.getTime()) {
    return { state: 'too_early', opensAtLabel, closesAtLabel }
  }
  if (nowMs > endDt.getTime()) {
    return { state: 'too_late', opensAtLabel, closesAtLabel }
  }
  return { state: 'open', opensAtLabel, closesAtLabel }
}

/**
 * Re-renders the component every `intervalMs` (default 60s) without refetching APIs,
 * and updates immediately when the tab becomes visible again.
 */
export function useMinuteTick(intervalMs = 60000) {
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    const tick = () => setNowMs(Date.now())
    const id = window.setInterval(tick, intervalMs)
    const onVisibility = () => {
      if (document.visibilityState === 'visible') tick()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [intervalMs])

  return nowMs
}
