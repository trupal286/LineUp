import { useState } from 'react'
import {
  INITIAL_BOOKING_SLOTS,
  SLOT_DAYS,
  SLOT_TIME_ROWS,
} from '../data/mockClinicData'

const STATUS_LABELS = {
  open: 'Open',
  in_progress: 'In progress',
  full: 'Full',
  closed: 'Closed',
}

/**
 * Interactive weekly/daily booking slots schedule inspired by laptop clinic calendars.
 */
export default function ClinicBookingSlots() {
  const [slots, setSlots] = useState(INITIAL_BOOKING_SLOTS)
  const [viewMode, setViewMode] = useState('week')
  const [statusFilter, setStatusFilter] = useState('all')
  const [selectedDayIndex, setSelectedDayIndex] = useState(0)
  const [selectedSlotId, setSelectedSlotId] = useState('slot-mon-1030')
  const [showAddForm, setShowAddForm] = useState(false)
  const [newSlot, setNewSlot] = useState({
    dayKey: 'mon',
    timeId: '14:00',
    doctor: 'Dr. Ananya Mehta',
    capacity: '8',
  })

  const visibleDays =
    viewMode === 'day' ? [SLOT_DAYS[selectedDayIndex]] : SLOT_DAYS

  const selectedSlot = slots.find((slot) => slot.id === selectedSlotId) || null

  function findSlot(dayKey, timeId) {
    return slots.find(
      (slot) =>
        slot.dayKey === dayKey &&
        slot.timeId === timeId &&
        (statusFilter === 'all' || slot.status === statusFilter),
    )
  }

  function handlePrev() {
    if (viewMode === 'day') {
      setSelectedDayIndex((prev) =>
        prev === 0 ? SLOT_DAYS.length - 1 : prev - 1,
      )
      return
    }
    setSelectedDayIndex((prev) => Math.max(0, prev - 1))
  }

  function handleNext() {
    if (viewMode === 'day') {
      setSelectedDayIndex((prev) => (prev + 1) % SLOT_DAYS.length)
      return
    }
    setSelectedDayIndex((prev) => Math.min(SLOT_DAYS.length - 1, prev + 1))
  }

  function handleToggleSlotStatus(slotId) {
    setSlots((prev) =>
      prev.map((slot) => {
        if (slot.id !== slotId) return slot
        if (slot.status === 'closed') {
          return {
            ...slot,
            status: slot.booked >= slot.capacity ? 'full' : 'open',
          }
        }
        return { ...slot, status: 'closed' }
      }),
    )
  }

  function handleBookOneToken(slotId) {
    setSlots((prev) =>
      prev.map((slot) => {
        if (slot.id !== slotId || slot.status === 'closed') return slot
        if (slot.booked >= slot.capacity) return slot
        const nextBooked = slot.booked + 1
        return {
          ...slot,
          booked: nextBooked,
          status:
            slot.status === 'in_progress'
              ? 'in_progress'
              : nextBooked >= slot.capacity
                ? 'full'
                : 'open',
        }
      }),
    )
  }

  function handleAddSlot(event) {
    event.preventDefault()
    const capacity = Math.max(1, Number.parseInt(newSlot.capacity, 10) || 8)
    const id = `slot-${newSlot.dayKey}-${newSlot.timeId}-${Date.now()}`
    const timeMeta = SLOT_TIME_ROWS.find((row) => row.id === newSlot.timeId)

    const created = {
      id,
      dayKey: newSlot.dayKey,
      timeId: newSlot.timeId,
      slotLabel: timeMeta ? `${timeMeta.label} Slot` : 'Clinic Slot',
      doctor: newSlot.doctor.trim() || 'Dr. Ananya Mehta',
      booked: 0,
      capacity,
      status: 'open',
      mode: 'In-clinic',
    }

    setSlots((prev) => {
      const withoutDuplicate = prev.filter(
        (s) => !(s.dayKey === created.dayKey && s.timeId === created.timeId),
      )
      return [...withoutDuplicate, created]
    })
    setSelectedSlotId(id)
    setShowAddForm(false)
  }

  return (
    <section aria-label="Booking slots calendar" className="clinic-card">
      <div className="clinic-card-head">
        <div>
          <p className="clinic-eyebrow">Booking Slots</p>
          <p className="clinic-meta-text">
            Manage slot-wise capacity & online bookings across the week
          </p>
        </div>

        <button
          type="button"
          className="clinic-btn-primary"
          onClick={() => setShowAddForm((prev) => !prev)}
        >
          {showAddForm ? 'Close' : '+ Add Slot'}
        </button>
      </div>

      {showAddForm && (
        <form className="slot-add-form" onSubmit={handleAddSlot}>
          <div className="clinic-field">
            <label htmlFor="slot-day" className="clinic-label">
              Day
            </label>
            <select
              id="slot-day"
              className="clinic-input"
              value={newSlot.dayKey}
              onChange={(e) =>
                setNewSlot((prev) => ({ ...prev, dayKey: e.target.value }))
              }
            >
              {SLOT_DAYS.map((day) => (
                <option key={day.key} value={day.key}>
                  {day.label}
                </option>
              ))}
            </select>
          </div>

          <div className="clinic-field">
            <label htmlFor="slot-time" className="clinic-label">
              Time window
            </label>
            <select
              id="slot-time"
              className="clinic-input"
              value={newSlot.timeId}
              onChange={(e) =>
                setNewSlot((prev) => ({ ...prev, timeId: e.target.value }))
              }
            >
              {SLOT_TIME_ROWS.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.range}
                </option>
              ))}
            </select>
          </div>

          <div className="clinic-field">
            <label htmlFor="slot-doctor" className="clinic-label">
              Doctor
            </label>
            <input
              id="slot-doctor"
              type="text"
              className="clinic-input"
              value={newSlot.doctor}
              onChange={(e) =>
                setNewSlot((prev) => ({ ...prev, doctor: e.target.value }))
              }
            />
          </div>

          <div className="clinic-field">
            <label htmlFor="slot-capacity" className="clinic-label">
              Max tokens
            </label>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <input
                id="slot-capacity"
                type="number"
                min="1"
                max="30"
                className="clinic-input"
                value={newSlot.capacity}
                onChange={(e) =>
                  setNewSlot((prev) => ({ ...prev, capacity: e.target.value }))
                }
              />
              <button type="submit" className="clinic-btn-primary">
                Save
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="slots-toolbar">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
          <div className="slots-pill-group" role="group" aria-label="Calendar view">
            <button
              type="button"
              className={`slots-pill-btn${viewMode === 'day' ? ' is-active' : ''}`}
              onClick={() => setViewMode('day')}
            >
              Day
            </button>
            <button
              type="button"
              className={`slots-pill-btn${viewMode === 'week' ? ' is-active' : ''}`}
              onClick={() => setViewMode('week')}
            >
              Week
            </button>
          </div>

          <div className="slots-pill-group" role="group" aria-label="Slot status filter">
            {['all', 'open', 'full', 'closed'].map((filterKey) => (
              <button
                key={filterKey}
                type="button"
                className={`slots-pill-btn${
                  statusFilter === filterKey ? ' is-active' : ''
                }`}
                onClick={() => setStatusFilter(filterKey)}
              >
                {filterKey === 'all' ? 'All' : STATUS_LABELS[filterKey]}
              </button>
            ))}
          </div>
        </div>

        <div className="slots-date-nav">
          <button type="button" className="slots-nav-btn" onClick={handlePrev}>
            &lt; Prev
          </button>
          <span className="slots-date-range">
            {viewMode === 'day'
              ? SLOT_DAYS[selectedDayIndex].label
              : 'Dec 15 - 20, 2026'}
          </span>
          <button type="button" className="slots-nav-btn" onClick={handleNext}>
            Next &gt;
          </button>
        </div>
      </div>

      <div className="slots-calendar-wrap">
        <div
          className="slots-calendar-grid"
          style={{
            gridTemplateColumns: `6.25rem repeat(${visibleDays.length}, minmax(0, 1fr))`,
            minWidth: viewMode === 'day' ? '22rem' : '52rem',
          }}
        >
          <div className="slots-grid-header-cell">Slot Time</div>
          {visibleDays.map((day) => (
            <div key={day.key} className="slots-grid-header-cell">
              {day.label}
            </div>
          ))}

          {SLOT_TIME_ROWS.map((row, rowIndex) => {
            const isLast = rowIndex === SLOT_TIME_ROWS.length - 1
            return (
              <div
                key={row.id}
                className={isLast ? 'slots-grid-row-last' : undefined}
                style={{ display: 'contents' }}
              >
                <div className="slots-time-cell">
                  <span className="slots-time-main">{row.label}</span>
                  <span className="slots-time-sub">{row.range}</span>
                </div>

                {visibleDays.map((day) => {
                  const slot = findSlot(day.key, row.id)
                  return (
                    <div key={`${day.key}-${row.id}`} className="slots-cell">
                      {slot ? (
                        <button
                          type="button"
                          onClick={() => setSelectedSlotId(slot.id)}
                          className={`slot-block is-${slot.status}${
                            selectedSlotId === slot.id ? ' is-selected' : ''
                          }`}
                        >
                          <div>
                            <div className="slot-block-title">
                              {slot.slotLabel}
                            </div>
                            <div className="slot-block-doc">{slot.doctor}</div>
                          </div>
                          <div className="slot-block-foot">
                            <span>
                              {slot.booked}/{slot.capacity} tokens
                            </span>
                            <span>{STATUS_LABELS[slot.status]}</span>
                          </div>
                        </button>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            )
          })}
        </div>
      </div>

      {selectedSlot && (
        <div className="slot-detail-bar">
          <div>
            <p className="clinic-item-name">
              {selectedSlot.slotLabel} — {selectedSlot.doctor}
            </p>
            <p className="clinic-item-sub">
              {selectedSlot.booked} of {selectedSlot.capacity} tokens booked •{' '}
              {selectedSlot.mode} • Status: {STATUS_LABELS[selectedSlot.status]}
            </p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            <button
              type="button"
              className="clinic-btn-outline"
              disabled={
                selectedSlot.status === 'closed' ||
                selectedSlot.booked >= selectedSlot.capacity
              }
              onClick={() => handleBookOneToken(selectedSlot.id)}
            >
              +1 Book spot
            </button>
            <button
              type="button"
              className="clinic-btn-outline"
              onClick={() => handleToggleSlotStatus(selectedSlot.id)}
            >
              {selectedSlot.status === 'closed' ? 'Reopen slot' : 'Close slot'}
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

