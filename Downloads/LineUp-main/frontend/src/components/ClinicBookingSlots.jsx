import { Fragment, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  cancelClinicAppointment,
  createClinicSlot,
  updateClinicSlot,
} from '../api/clinic'
import { handleUnauthorizedError } from '../utils/authApi'
import {
  findBreaksBetweenSlots,
  formatDayLabel,
  formatSlotRange,
  getTotalCapacity,
  sortSlots,
} from '../utils/slots'

const STATUS_LABELS = {
  open: 'Open',
  in_progress: 'In progress',
  full: 'Full',
  closed: 'Closed',
  cancelled: 'Cancelled',
}

const PRIORITY_LABELS = {
  normal: 'Normal',
  senior: 'Senior',
  emergency: 'Emergency',
}

const LANE_LABELS = {
  general: 'General',
  isolation: 'Isolation',
}

const TOKEN_STATUS_LABELS = {
  booked: 'Booked',
  waiting: 'Waiting',
  called: 'Called',
  in_consultation: 'In consultation',
  completed: 'Done',
  skipped: 'Skipped',
  no_show: 'No-show',
  cancelled: 'Cancelled',
}

function getSlotPillClass(status) {
  if (status === 'open' || status === 'in_progress') {
    return 'clinic-pill clinic-pill-teal'
  }
  if (status === 'full') return 'clinic-pill clinic-pill-amber'
  if (status === 'cancelled') return 'clinic-pill clinic-pill-danger'
  return 'clinic-pill clinic-pill-muted'
}

function getPriorityPillClass(priority) {
  if (priority === 'emergency') return 'clinic-pill clinic-pill-danger'
  if (priority === 'senior') return 'clinic-pill clinic-pill-amber'
  return 'clinic-pill clinic-pill-muted'
}

function getLanePillClass(lane) {
  if (lane === 'isolation') return 'clinic-pill clinic-pill-danger'
  return 'clinic-pill clinic-pill-teal'
}

/**
 * Live slot management tab wired to:
 * - GET /api/clinic/slots (today, tomorrow, day after tomorrow via props)
 * - POST /api/clinic/slots
 * - PATCH /api/clinic/slots/:id
 * - Bookings per slot grouped by slotId from GET /api/appointments & dashboard
 *
 * TODO: needs backend — staff_name / doctor_name per slot on GET /api/clinic/slots
 * TODO: needs backend — slot_label joined from slot_templates on GET /api/clinic/slots
 * TODO: needs backend — date-scoped bookings endpoint (GET /api/appointments currently LIMIT 100)
 */
export default function ClinicBookingSlots({
  slots = [],
  bookingsBySlotId = {},
  isLoading = false,
  loadError = '',
  onRetry,
  onRefreshSlots,
  todayIso,
  dayDates = [],
}) {
  const navigate = useNavigate()
  const endDateIso = dayDates[dayDates.length - 1] || todayIso
  const [selectedDate, setSelectedDate] = useState(todayIso || dayDates[0] || '')

  const [showAddForm, setShowAddForm] = useState(false)
  const [newSlot, setNewSlot] = useState({
    slot_date: todayIso || dayDates[0] || '',
    start_time: '',
    end_time: '',
    max_patients: '8',
  })
  const [addError, setAddError] = useState('')
  const [isCreating, setIsCreating] = useState(false)

  const [editingSlotId, setEditingSlotId] = useState('')
  const [editCapacity, setEditCapacity] = useState('')
  const [editError, setEditError] = useState('')
  const [savedSlotId, setSavedSlotId] = useState('')

  const [savingSlotId, setSavingSlotId] = useState('')
  const [confirmCloseSlotId, setConfirmCloseSlotId] = useState('')
  const [confirmCancelApptId, setConfirmCancelApptId] = useState('')
  const [cancellingApptId, setCancellingApptId] = useState('')
  const [actionError, setActionError] = useState('')
  const [actionSuccess, setActionSuccess] = useState('')

  useEffect(() => {
    if (!savedSlotId) return undefined
    const timer = setTimeout(() => setSavedSlotId(''), 2500)
    return () => clearTimeout(timer)
  }, [savedSlotId])

  useEffect(() => {
    if (!actionSuccess) return undefined
    const timer = setTimeout(() => setActionSuccess(''), 2500)
    return () => clearTimeout(timer)
  }, [actionSuccess])

  const activeDate = dayDates.includes(selectedDate)
    ? selectedDate
    : dayDates[0] || todayIso

  const slotsForDay = useMemo(
    () => sortSlots(slots.filter((slot) => slot.slot_date === activeDate)),
    [slots, activeDate],
  )

  const breaksByAfterSlotId = useMemo(
    () => findBreaksBetweenSlots(slotsForDay, 30),
    [slotsForDay],
  )

  const countsByDate = useMemo(() => {
    const map = {}
    for (const date of dayDates) {
      map[date] = 0
    }
    for (const slot of slots) {
      if (slot.status !== 'cancelled' && map[slot.slot_date] !== undefined) {
        map[slot.slot_date] += 1
      }
    }
    return map
  }, [slots, dayDates])

  function clearFeedback() {
    setActionError('')
    setActionSuccess('')
  }

  function handleSelectDay(date) {
    setSelectedDate(date)
    setNewSlot((prev) => ({ ...prev, slot_date: date }))
    setEditingSlotId('')
    setEditError('')
    setConfirmCloseSlotId('')
    setConfirmCancelApptId('')
    clearFeedback()
  }

  function handleToggleAddForm() {
    setShowAddForm((prev) => {
      const next = !prev
      if (next) {
        setNewSlot((curr) => ({ ...curr, slot_date: activeDate }))
      }
      return next
    })
    setAddError('')
    clearFeedback()
  }

  async function handleAddSlotSubmit(event) {
    event.preventDefault()
    setAddError('')
    clearFeedback()

    const capacity = Number.parseInt(newSlot.max_patients, 10)
    if (!newSlot.slot_date) {
      setAddError('Please select a date for the slot.')
      return
    }
    if (
      (todayIso && newSlot.slot_date < todayIso) ||
      (endDateIso && newSlot.slot_date > endDateIso)
    ) {
      setAddError('Select one of the next 3 days (today through day after tomorrow).')
      return
    }
    if (!newSlot.start_time || !newSlot.end_time) {
      setAddError('Start time and end time are required.')
      return
    }
    if (newSlot.end_time <= newSlot.start_time) {
      setAddError('End time must be after start time.')
      return
    }
    if (!Number.isInteger(capacity) || capacity <= 0) {
      setAddError('Capacity must be a positive whole number.')
      return
    }

    setIsCreating(true)
    try {
      await createClinicSlot({
        slot_date: newSlot.slot_date,
        start_time: newSlot.start_time,
        end_time: newSlot.end_time,
        max_patients: capacity,
      })

      setSelectedDate(newSlot.slot_date)
      setShowAddForm(false)
      setNewSlot((prev) => ({ ...prev, start_time: '', end_time: '' }))
      setActionSuccess('Slot added.')
      await onRefreshSlots?.()
    } catch (error) {
      if (handleUnauthorizedError(error, navigate)) return
      setAddError(error.message || 'Unable to add slot.')
    } finally {
      setIsCreating(false)
    }
  }

  function handleStartEdit(slot) {
    clearFeedback()
    setSavedSlotId('')
    setConfirmCloseSlotId('')
    setEditError('')
    setEditingSlotId(slot.id)
    setEditCapacity(String(slot.max_patients))
  }

  function handleCancelEdit(slot) {
    setEditCapacity(String(slot.max_patients))
    setEditError('')
    setEditingSlotId('')
  }

  async function handleSaveCapacitySubmit(event, slot) {
    event.preventDefault()
    setEditError('')
    clearFeedback()

    const trimmed = String(editCapacity).trim()
    if (!/^\d+$/.test(trimmed)) {
      setEditError('Capacity must be a positive whole number.')
      return
    }

    const nextMax = Number.parseInt(trimmed, 10)
    if (!Number.isInteger(nextMax) || nextMax <= 0) {
      setEditError('Capacity must be a positive whole number.')
      return
    }

    if (nextMax < slot.booked_count) {
      setEditError(
        `Capacity cannot be below current bookings (${slot.booked_count}).`,
      )
      return
    }

    setSavingSlotId(slot.id)
    try {
      await updateClinicSlot(slot.id, { max_patients: nextMax })
      setEditingSlotId('')
      setEditError('')
      setSavedSlotId(slot.id)
      await onRefreshSlots?.()
    } catch (error) {
      if (handleUnauthorizedError(error, navigate)) return
      setEditError(error.message || 'Unable to update slot capacity.')
    } finally {
      setSavingSlotId('')
    }
  }

  function handleEditKeyDown(event, slot) {
    if (event.key === 'Escape') {
      event.preventDefault()
      handleCancelEdit(slot)
    }
  }

  async function applyStatusChange(slot, nextStatus, successText) {
    clearFeedback()
    setSavingSlotId(slot.id)
    try {
      await updateClinicSlot(slot.id, { status: nextStatus })
      setConfirmCloseSlotId('')
      setActionSuccess(successText)
      await onRefreshSlots?.()
    } catch (error) {
      if (handleUnauthorizedError(error, navigate)) return
      setActionError(error.message || 'Unable to update slot status.')
    } finally {
      setSavingSlotId('')
    }
  }

  function handleToggleStatusClick(slot) {
    clearFeedback()
    setEditingSlotId('')
    setEditError('')

    if (slot.status === 'closed') {
      const totalCapacity = getTotalCapacity(slot)
      const nextStatus = slot.booked_count >= totalCapacity ? 'full' : 'open'
      applyStatusChange(slot, nextStatus, 'Slot reopened.')
      return
    }

    if (slot.booked_count > 0) {
      setConfirmCloseSlotId(slot.id)
      return
    }

    applyStatusChange(slot, 'closed', 'Slot closed.')
  }

  async function handleCancelBookingConfirm(appointmentId) {
    if (!appointmentId || cancellingApptId) return
    clearFeedback()
    setCancellingApptId(appointmentId)
    try {
      await cancelClinicAppointment(appointmentId, 'Cancelled by clinic')
      setConfirmCancelApptId('')
      setActionSuccess('Appointment cancelled. Slot capacity updated.')
      await onRefreshSlots?.()
    } catch (error) {
      if (handleUnauthorizedError(error, navigate)) return
      setActionError(
        error.message || 'Unable to cancel this appointment. Please try again.',
      )
    } finally {
      setCancellingApptId('')
    }
  }

  return (
    <section aria-label="Manage booking slots" className="clinic-card">
      <div className="clinic-card-head">
        <div>
          <p className="clinic-eyebrow">Booking Slots</p>
          <p className="clinic-meta-text" style={{ marginTop: '0.2rem' }}>
            Manage slots for today and the next 2 days
          </p>
        </div>

        <button
          type="button"
          className="clinic-btn-primary"
          onClick={handleToggleAddForm}
        >
          {showAddForm ? 'Cancel' : '+ Add slot'}
        </button>
      </div>

      {showAddForm && (
        <form
          className="slot-add-form"
          onSubmit={handleAddSlotSubmit}
          noValidate
        >
          <div className="clinic-field">
            <label htmlFor="slot-date" className="clinic-label">
              Date
            </label>
            <input
              id="slot-date"
              type="date"
              min={todayIso}
              max={endDateIso}
              className="clinic-input"
              value={newSlot.slot_date}
              onChange={(e) =>
                setNewSlot((prev) => ({ ...prev, slot_date: e.target.value }))
              }
            />
          </div>

          <div className="clinic-field">
            <label htmlFor="slot-start-time" className="clinic-label">
              Start time
            </label>
            <input
              id="slot-start-time"
              type="time"
              className="clinic-input"
              value={newSlot.start_time}
              onChange={(e) =>
                setNewSlot((prev) => ({ ...prev, start_time: e.target.value }))
              }
            />
          </div>

          <div className="clinic-field">
            <label htmlFor="slot-end-time" className="clinic-label">
              End time
            </label>
            <input
              id="slot-end-time"
              type="time"
              className="clinic-input"
              value={newSlot.end_time}
              onChange={(e) =>
                setNewSlot((prev) => ({ ...prev, end_time: e.target.value }))
              }
            />
          </div>

          <div className="clinic-field">
            <label htmlFor="slot-max-patients" className="clinic-label">
              Capacity (max patients)
            </label>
            <div className="slot-inline-save">
              <input
                id="slot-max-patients"
                type="number"
                min="1"
                step="1"
                className="clinic-input"
                value={newSlot.max_patients}
                onChange={(e) =>
                  setNewSlot((prev) => ({
                    ...prev,
                    max_patients: e.target.value,
                  }))
                }
              />
              <button
                type="submit"
                className="clinic-btn-primary"
                disabled={isCreating}
              >
                {isCreating ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>

          {addError && (
            <p className="clinic-field-error slot-form-error" role="alert">
              {addError}
            </p>
          )}
        </form>
      )}

      {/* 3-day selector tabs */}
      <div
        className="slots-day-strip"
        role="tablist"
        aria-label="Choose slot date"
      >
        {dayDates.map((date) => {
          const isActive = date === activeDate
          return (
            <button
              key={date}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`slots-day-chip${isActive ? ' is-active' : ''}`}
              onClick={() => handleSelectDay(date)}
            >
              <span className="slots-day-chip-label">
                {formatDayLabel(date, todayIso)}
              </span>
              <span className="slots-day-chip-count">
                {countsByDate[date] ?? 0} slots
              </span>
            </button>
          )
        })}
      </div>

      {actionError && (
        <p className="clinic-alert-banner is-error" role="alert">
          {actionError}
        </p>
      )}

      {actionSuccess && (
        <p
          className="clinic-alert-banner is-success"
          role="status"
          aria-live="polite"
        >
          {actionSuccess}
        </p>
      )}

      {isLoading ? (
        <p className="clinic-empty-text" role="status">
          Loading slots...
        </p>
      ) : loadError ? (
        <div className="clinic-inline-error-box" role="alert">
          <p className="clinic-field-error">{loadError}</p>
          <button
            type="button"
            className="clinic-btn-outline"
            onClick={() => onRetry?.()}
          >
            Retry
          </button>
        </div>
      ) : slotsForDay.length === 0 ? (
        <p className="clinic-empty-text">
          No slots scheduled for {formatDayLabel(activeDate, todayIso)} (
          {activeDate}).
        </p>
      ) : (
        <ul className="slots-manage-list">
          {slotsForDay.map((slot) => {
            const totalCapacity = getTotalCapacity(slot)
            const isEditing = editingSlotId === slot.id
            const isConfirmingClose = confirmCloseSlotId === slot.id
            const isBusy = savingSlotId === slot.id
            const isSaved = savedSlotId === slot.id
            const isCancelled = slot.status === 'cancelled'
            const editErrorId = `edit-cap-error-${slot.id}`
            const breakAfter = breaksByAfterSlotId[slot.id] || null
            const slotBookings = bookingsBySlotId[slot.id] || []

            return (
              <Fragment key={slot.id}>
                <li
                  className={`slot-manage-card${
                    isCancelled ? ' is-cancelled' : ''
                  }`}
                >
                  <div className="slot-manage-main">
                    <div className="slot-manage-info">
                      <div className="slot-manage-title-row">
                        <span className="slot-manage-time">
                          {formatSlotRange(slot.start_time, slot.end_time)}
                        </span>
                        <span className={getSlotPillClass(slot.status)}>
                          {STATUS_LABELS[slot.status] || slot.status}
                        </span>
                        {isSaved && (
                          <span
                            className="clinic-pill clinic-pill-teal"
                            role="status"
                            aria-live="polite"
                          >
                            Saved
                          </span>
                        )}
                      </div>
                      <p className="clinic-item-sub">
                        {slot.booked_count} / {totalCapacity} booked
                        {slot.overflow_count > 0
                          ? ` (max ${slot.max_patients} + ${slot.overflow_count} overflow)`
                          : ''}
                      </p>
                    </div>

                    {!isCancelled && !isEditing && !isConfirmingClose && (
                      <div className="slot-manage-actions">
                        <button
                          type="button"
                          className="clinic-btn-outline clinic-btn-sm"
                          disabled={isBusy}
                          onClick={() => handleStartEdit(slot)}
                        >
                          Edit capacity
                        </button>
                        <button
                          type="button"
                          className={
                            slot.status === 'closed'
                              ? 'clinic-btn-primary clinic-btn-sm'
                              : 'clinic-btn-outline clinic-btn-sm'
                          }
                          disabled={isBusy}
                          onClick={() => handleToggleStatusClick(slot)}
                        >
                          {isBusy
                            ? 'Updating...'
                            : slot.status === 'closed'
                              ? 'Reopen slot'
                              : 'Close slot'}
                        </button>
                      </div>
                    )}
                  </div>

                  {isEditing && (
                    <form
                      className="slot-manage-subpanel slot-edit-form"
                      onSubmit={(event) => handleSaveCapacitySubmit(event, slot)}
                      onKeyDown={(event) => handleEditKeyDown(event, slot)}
                      aria-busy={isBusy}
                      noValidate
                    >
                      <label
                        htmlFor={`edit-cap-${slot.id}`}
                        className="clinic-label"
                      >
                        New max capacity
                      </label>
                      <div className="slot-edit-controls">
                        <input
                          id={`edit-cap-${slot.id}`}
                          type="number"
                          min={Math.max(1, slot.booked_count)}
                          step="1"
                          autoFocus
                          disabled={isBusy}
                          aria-invalid={Boolean(editError)}
                          aria-describedby={editError ? editErrorId : undefined}
                          className="clinic-input slot-cap-input"
                          value={editCapacity}
                          onChange={(e) => {
                            setEditCapacity(e.target.value)
                            if (editError) setEditError('')
                          }}
                        />
                        <button
                          type="submit"
                          className="clinic-btn-primary clinic-btn-sm"
                          disabled={isBusy}
                        >
                          {isBusy ? 'Saving...' : 'Save'}
                        </button>
                        <button
                          type="button"
                          className="clinic-btn-outline clinic-btn-sm"
                          disabled={isBusy}
                          onClick={() => handleCancelEdit(slot)}
                        >
                          Cancel
                        </button>
                      </div>
                      {editError && (
                        <p
                          id={editErrorId}
                          className="clinic-field-error slot-edit-error"
                          role="alert"
                        >
                          {editError}
                        </p>
                      )}
                    </form>
                  )}

                  {isConfirmingClose && (
                    <div className="slot-manage-subpanel is-warning" role="alert">
                      <p className="slot-confirm-text">
                        This slot already has{' '}
                        <strong>
                          {slot.booked_count}{' '}
                          {slot.booked_count === 1 ? 'booking' : 'bookings'}
                        </strong>
                        . Close it anyway?
                      </p>
                      <div className="slot-edit-controls">
                        <button
                          type="button"
                          className="clinic-btn-outline clinic-btn-sm"
                          disabled={isBusy}
                          onClick={() => setConfirmCloseSlotId('')}
                        >
                          Keep open
                        </button>
                        <button
                          type="button"
                          className="clinic-btn-danger clinic-btn-sm"
                          disabled={isBusy}
                          onClick={() =>
                            applyStatusChange(slot, 'closed', 'Slot closed.')
                          }
                        >
                          {isBusy ? 'Closing...' : 'Confirm close'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Bookings inside this slot */}
                  {slotBookings.length > 0 && (
                    <ul
                      className="slot-bookings-list"
                      aria-label={`Bookings for ${formatSlotRange(slot.start_time, slot.end_time)}`}
                    >
                      {slotBookings.map((booking) => {
                        const apptId = booking.appointmentId || ''
                        const canCancelBooking =
                          Boolean(apptId) &&
                          ['booked', 'waiting'].includes(booking.tokenStatus)
                        const isConfirmingCancel = confirmCancelApptId === apptId
                        const isCancelling = cancellingApptId === apptId

                        return (
                          <li key={booking.id} className="slot-booking-row">
                            <div className="clinic-queue-item-left">
                              <span className="clinic-token-chip">
                                {booking.tokenCode}
                              </span>
                              <div>
                                <p className="slot-booking-name">
                                  {booking.patientName}
                                </p>
                                <p className="clinic-item-sub">
                                  {booking.type} • {booking.reason}
                                </p>
                              </div>
                            </div>

                            <div className="clinic-badge-group">
                              <span className={getLanePillClass(booking.lane)}>
                                {LANE_LABELS[booking.lane] || booking.lane}
                              </span>
                              <span
                                className={getPriorityPillClass(
                                  booking.priority,
                                )}
                              >
                                {PRIORITY_LABELS[booking.priority] ||
                                  booking.priority}
                              </span>
                              <span className="clinic-pill clinic-pill-muted">
                                {TOKEN_STATUS_LABELS[booking.tokenStatus] ||
                                  booking.tokenStatus}
                              </span>
                              {canCancelBooking && !isConfirmingCancel && (
                                <button
                                  type="button"
                                  className="clinic-btn-outline clinic-btn-sm"
                                  disabled={Boolean(cancellingApptId)}
                                  onClick={() => {
                                    clearFeedback()
                                    setConfirmCancelApptId(apptId)
                                  }}
                                >
                                  Cancel
                                </button>
                              )}
                              {canCancelBooking && isConfirmingCancel && (
                                <>
                                  <button
                                    type="button"
                                    className="clinic-btn-outline clinic-btn-sm"
                                    disabled={isCancelling}
                                    onClick={() => setConfirmCancelApptId('')}
                                  >
                                    Keep
                                  </button>
                                  <button
                                    type="button"
                                    className="clinic-btn-danger clinic-btn-sm"
                                    disabled={isCancelling}
                                    onClick={() =>
                                      handleCancelBookingConfirm(apptId)
                                    }
                                  >
                                    {isCancelling ? 'Cancelling...' : 'Confirm'}
                                  </button>
                                </>
                              )}
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </li>

                {breakAfter && (
                  <li className="slot-break-divider" role="separator">
                    <span>{breakAfter.label}</span>
                  </li>
                )}
              </Fragment>
            )
          })}
        </ul>
      )}
    </section>
  )
}
