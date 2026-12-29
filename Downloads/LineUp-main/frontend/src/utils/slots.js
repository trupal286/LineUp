/**
 * Shared slot utilities used by both the patient booking page (/book)
 * and the clinic dashboard Slots tab (/clinic).
 *
 * Uses exact public.slots column names:
 * id, clinic_id, template_id, staff_id, slot_date, start_time, end_time,
 * max_patients, overflow_count, booked_count, last_token_number, status
 *
 * Never hard-code slot times, working hours, or break times here.
 */

export function getTodayIsoDate(referenceDate = new Date()) {
  const year = referenceDate.getFullYear()
  const month = String(referenceDate.getMonth() + 1).padStart(2, '0')
  const day = String(referenceDate.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function addDaysIso(isoDate, days) {
  const [y, m, d] = String(isoDate).split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/**
 * Returns the dynamic 3-day booking window: Today, Tomorrow, and the day after.
 */
export function getThreeDayWindow(referenceDate = new Date()) {
  const todayIso = getTodayIsoDate(referenceDate)
  return [0, 1, 2].map((offset) => {
    const slot_date = addDaysIso(todayIso, offset)
    return {
      offset,
      slot_date,
      label: formatDayLabel(slot_date, todayIso),
      isToday: offset === 0,
    }
  })
}

export function formatDayLabel(isoDate, todayIso = getTodayIsoDate()) {
  if (!isoDate) return ''
  const [y, m, d] = String(isoDate).split('-').map(Number)
  const date = new Date(y, m - 1, d)
  if (Number.isNaN(date.getTime())) return isoDate
  const shortDate = date.toLocaleDateString('en-US', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
  if (isoDate === todayIso) return `Today · ${shortDate}`
  if (isoDate === addDaysIso(todayIso, 1)) return `Tomorrow · ${shortDate}`
  return shortDate
}

export function timeToMinutes(timeStr = '') {
  const [hoursStr = '0', minutesStr = '0'] = String(timeStr).split(':')
  const hours = Number(hoursStr)
  const minutes = Number(minutesStr)
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return null
  return hours * 60 + minutes
}

export function formatSlotTime(timeStr = '') {
  const [hoursStr = '0', minutesStr = '0'] = String(timeStr).split(':')
  const hours24 = Number(hoursStr)
  const minutes = String(minutesStr).padStart(2, '0')
  if (Number.isNaN(hours24)) return String(timeStr)
  const suffix = hours24 >= 12 ? 'PM' : 'AM'
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12
  return `${hours12}:${minutes} ${suffix}`
}

export function formatSlotRange(startTime = '', endTime = '') {
  if (!startTime) return ''
  if (!endTime) return formatSlotTime(startTime)
  return `${formatSlotTime(startTime)} – ${formatSlotTime(endTime)}`
}

export function normalizeSlotRow(row) {
  return {
    id: row.id,
    clinic_id: row.clinic_id,
    template_id: row.template_id ?? null,
    staff_id: row.staff_id ?? null,
    slot_date: String(row.slot_date || '').slice(0, 10),
    start_time: String(row.start_time || ''),
    end_time: String(row.end_time || ''),
    max_patients: Number(row.max_patients) || 0,
    overflow_count: Number(row.overflow_count) || 0,
    booked_count: Number(row.booked_count) || 0,
    last_token_number: Number(row.last_token_number) || 0,
    status: row.status || 'open',
    created_at: row.created_at || '',
  }
}

export function sortSlots(slots = []) {
  return [...slots].sort((a, b) => {
    const dateCmp = String(a.slot_date || '').localeCompare(
      String(b.slot_date || ''),
    )
    if (dateCmp !== 0) return dateCmp
    return String(a.start_time || '').localeCompare(String(b.start_time || ''))
  })
}

export function getTotalCapacity(slot) {
  if (!slot) return 0
  return (Number(slot.max_patients) || 0) + (Number(slot.overflow_count) || 0)
}

export function getRemainingSpots(slot) {
  if (!slot) return 0
  return Math.max(0, getTotalCapacity(slot) - (Number(slot.booked_count) || 0))
}

export function isSlotPast(slot, now = new Date()) {
  if (!slot?.slot_date || !slot?.start_time) return false
  const todayIso = getTodayIsoDate(now)
  if (slot.slot_date < todayIso) return true
  if (slot.slot_date > todayIso) return false

  const slotMinutes = timeToMinutes(slot.start_time)
  if (slotMinutes === null) return false
  const nowMinutes = now.getHours() * 60 + now.getMinutes()
  return slotMinutes <= nowMinutes
}

/**
 * Computes the effective display status for booking & slot UI:
 * 'open' | 'full' | 'closed' | 'past'
 */
export function getEffectiveSlotStatus(slot, now = new Date()) {
  if (!slot) return 'closed'
  if (slot.status === 'closed' || slot.status === 'cancelled') {
    return 'closed'
  }
  if (isSlotPast(slot, now)) {
    return 'past'
  }
  if (slot.status === 'full' || getRemainingSpots(slot) <= 0) {
    return 'full'
  }
  if (slot.status === 'in_progress') {
    return 'closed'
  }
  return 'open'
}

export function getSlotAvailabilityLabel(slot, now = new Date()) {
  const effective = getEffectiveSlotStatus(slot, now)
  if (effective === 'full') return 'Full'
  if (effective === 'past') return 'Past'
  if (effective === 'closed') {
    return slot?.status === 'in_progress' ? 'In progress' : 'Closed'
  }
  return `${getRemainingSpots(slot)} left`
}

/**
 * Groups sorted slots into Morning (<12:00), Afternoon (12:00–16:59), Evening (>=17:00).
 */
export function groupSlotsByPeriod(slots = []) {
  const groups = {
    Morning: [],
    Afternoon: [],
    Evening: [],
  }

  for (const slot of sortSlots(slots)) {
    const minutes = timeToMinutes(slot.start_time)
    if (minutes === null) continue
    if (minutes < 12 * 60) {
      groups.Morning.push(slot)
    } else if (minutes < 17 * 60) {
      groups.Afternoon.push(slot)
    } else {
      groups.Evening.push(slot)
    }
  }

  return [
    { key: 'Morning', label: 'Morning', slots: groups.Morning },
    { key: 'Afternoon', label: 'Afternoon', slots: groups.Afternoon },
    { key: 'Evening', label: 'Evening', slots: groups.Evening },
  ].filter((group) => group.slots.length > 0)
}

/**
 * Detects gaps > 30 minutes between consecutive active slots on the same day.
 * Returns a map keyed by the preceding slot's id so the UI can insert break dividers.
 */
export function findBreaksBetweenSlots(slots = [], maxGapMinutes = 30) {
  const active = sortSlots(slots).filter((s) => s.status !== 'cancelled')
  const breakMap = {}

  for (let i = 0; i < active.length - 1; i += 1) {
    const current = active[i]
    const next = active[i + 1]
    if (current.slot_date !== next.slot_date) continue

    const currentEnd = timeToMinutes(current.end_time)
    const nextStart = timeToMinutes(next.start_time)
    if (currentEnd === null || nextStart === null) continue

    if (nextStart - currentEnd > maxGapMinutes) {
      breakMap[current.id] = {
        afterSlotId: current.id,
        start_time: current.end_time,
        end_time: next.start_time,
        gapMinutes: nextStart - currentEnd,
        label: `Break ${formatSlotRange(current.end_time, next.start_time)}`,
      }
    }
  }

  return breakMap
}

export function deriveWorkingHours(slots = [], targetDate = '') {
  const activeForDate = sortSlots(slots).filter(
    (slot) => slot.slot_date === targetDate && slot.status !== 'cancelled',
  )
  if (activeForDate.length === 0) return ''

  let earliest = activeForDate[0].start_time
  let latest = activeForDate[0].end_time

  for (const slot of activeForDate) {
    if (slot.start_time && slot.start_time < earliest) {
      earliest = slot.start_time
    }
    if (slot.end_time && slot.end_time > latest) {
      latest = slot.end_time
    }
  }

  return formatSlotRange(earliest, latest)
}

export function countOpenSlotsForDate(
  slots = [],
  targetDate = '',
  now = new Date(),
) {
  return slots.filter(
    (slot) =>
      slot.slot_date === targetDate &&
      getEffectiveSlotStatus(slot, now) === 'open',
  ).length
}
