import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import {
  createAppointment,
  formatSlotTime,
  getBookableDays,
  getSlots,
  isSlotTimePassed,
} from '../api/appointments'
import { getPatients } from '../api/patients'
import PatientPicker from '../components/PatientPicker'
import '../styles/book.css'
import '../styles/patients.css'
import { clearAuthSession, handleUnauthorizedError } from '../utils/authApi'

function getSlotCapacityRemaining(slot) {
  const total = (slot.max_patients || 0) + (slot.overflow_count || 0)
  return Math.max(0, total - (slot.booked_count || 0))
}

function isSlotDisabled(slot, isToday) {
  if (slot.status !== 'open') return true
  if (getSlotCapacityRemaining(slot) <= 0) return true
  if (isToday && isSlotTimePassed(slot.slot_date, slot.start_time)) return true
  return false
}

export default function BookAppointmentPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()

  const bookableDays = useMemo(() => getBookableDays(), [])
  const todayDate = bookableDays[0]?.slot_date || ''
  const tomorrowDate = bookableDays[1]?.slot_date || ''

  const initialPatientId =
    location.state?.selectedPatientId || searchParams.get('patientId') || ''
  const [savedBanner, setSavedBanner] = useState(
    location.state?.savedMessage || '',
  )

  const [patients, setPatients] = useState([])
  const [isLoadingPatients, setIsLoadingPatients] = useState(true)
  const [patientsError, setPatientsError] = useState('')
  const [selectedPatientId, setSelectedPatientId] = useState(initialPatientId)

  const [activeDayDate, setActiveDayDate] = useState(todayDate)
  const hasUserPickedTab = useRef(false)
  const hasCheckedDefaultDay = useRef(false)

  const [slotsByDate, setSlotsByDate] = useState({})
  const [slotsLoadingByDate, setSlotsLoadingByDate] = useState({})
  const [slotsErrorByDate, setSlotsErrorByDate] = useState({})

  const [selectedSlotId, setSelectedSlotId] = useState('')
  const [hasInfectiousSymptoms, setHasInfectiousSymptoms] = useState(null)

  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [bookingResult, setBookingResult] = useState(null)

  useEffect(() => {
    if (!savedBanner) return undefined
    const timer = setTimeout(() => {
      setSavedBanner('')
    }, 3500)
    return () => clearTimeout(timer)
  }, [savedBanner])

  const loadDaySlots = useCallback(async (slotDate) => {
    setSlotsLoadingByDate((prev) => ({ ...prev, [slotDate]: true }))
    setSlotsErrorByDate((prev) => ({ ...prev, [slotDate]: '' }))

    try {
      const list = await getSlots(slotDate)
      setSlotsByDate((prev) => ({ ...prev, [slotDate]: list }))
    } catch (error) {
      setSlotsErrorByDate((prev) => ({
        ...prev,
        [slotDate]: error.message || 'Unable to load slots.',
      }))
    } finally {
      setSlotsLoadingByDate((prev) => ({ ...prev, [slotDate]: false }))
    }
  }, [])

  const refreshAllSlots = useCallback(() => {
    bookableDays.forEach((day) => {
      loadDaySlots(day.slot_date)
    })
  }, [bookableDays, loadDaySlots])

  useEffect(() => {
    let cancelled = false
    setIsLoadingPatients(true)
    setPatientsError('')

    getPatients()
      .then((list) => {
        if (cancelled) return
        setPatients(list)
      })
      .catch((error) => {
        if (cancelled) return
        if (handleUnauthorizedError(error, navigate)) return
        setPatientsError(error.message || 'Could not load patients.')
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingPatients(false)
        }
      })

    refreshAllSlots()

    return () => {
      cancelled = true
    }
  }, [refreshAllSlots, navigate])

  // Default to Today, or fall back to Tomorrow once Today's slots load with 0 open.
  useEffect(() => {
    if (hasCheckedDefaultDay.current || hasUserPickedTab.current) return
    if (!todayDate || !tomorrowDate) return
    if (slotsLoadingByDate[todayDate] !== false) return
    const todaySlots = slotsByDate[todayDate]
    if (!todaySlots) return

    hasCheckedDefaultDay.current = true
    const hasOpenToday = todaySlots.some(
      (slot) => !isSlotDisabled(slot, true),
    )
    if (!hasOpenToday) {
      setActiveDayDate(tomorrowDate)
    }
  }, [todayDate, tomorrowDate, slotsLoadingByDate, slotsByDate])

  const selectedPatient = useMemo(
    () => patients.find((patient) => patient.id === selectedPatientId) || null,
    [patients, selectedPatientId],
  )

  const selectedSlotInfo = useMemo(() => {
    if (!selectedSlotId) return null
    for (const day of bookableDays) {
      const list = slotsByDate[day.slot_date] || []
      const match = list.find((slot) => slot.id === selectedSlotId)
      if (match) {
        return { day, slot: match }
      }
    }
    return null
  }, [bookableDays, slotsByDate, selectedSlotId])

  const activeDay = useMemo(
    () =>
      bookableDays.find((day) => day.slot_date === activeDayDate) ||
      bookableDays[0],
    [bookableDays, activeDayDate],
  )

  const activeDaySlots = slotsByDate[activeDay.slot_date] || []
  const isActiveDayLoading = Boolean(slotsLoadingByDate[activeDay.slot_date])
  const activeDayError = slotsErrorByDate[activeDay.slot_date] || ''

  const canConfirm =
    Boolean(selectedPatient) &&
    Boolean(selectedSlotInfo) &&
    hasInfectiousSymptoms !== null &&
    !isSubmitting

  function handleSelectDayTab(slotDate) {
    hasUserPickedTab.current = true
    setActiveDayDate(slotDate)
    loadDaySlots(slotDate)
  }

  async function handleConfirmBooking() {
    if (!canConfirm) return

    setIsSubmitting(true)
    setSubmitError('')

    try {
      const { day, slot } = selectedSlotInfo
      const result = await createAppointment({
        clinic_id: slot.clinic_id,
        slot_id: slot.id,
        patient_id: selectedPatient.id,
        booking_type: day.isToday ? 'same_day' : 'scheduled',
        has_infectious_symptoms: hasInfectiousSymptoms,
      })

      setBookingResult({
        patientName: selectedPatient.fullName,
        dayLabel: day.label,
        slotDate: day.slot_date,
        timeLabel: formatSlotTime(slot.start_time),
        appointment: result.appointment,
        queueToken: result.queue_token || null,
      })
    } catch (error) {
      setSubmitError(
        error.message || 'Could not complete booking. Please try again.',
      )
      setSelectedSlotId('')
      refreshAllSlots()
    } finally {
      setIsSubmitting(false)
    }
  }

  function handleLogout() {
    clearAuthSession()
    navigate('/login', { replace: true })
  }

  const shortPatientName = selectedPatient
    ? selectedPatient.fullName.trim().split(/\s+/)[0]
    : ''

  const mobileBarPrimary =
    shortPatientName && selectedSlotInfo
      ? `${shortPatientName}, ${selectedSlotInfo.day.label} ${formatSlotTime(
          selectedSlotInfo.slot.start_time,
        )}`
      : selectedSlotInfo
        ? `${selectedSlotInfo.day.label} ${formatSlotTime(
            selectedSlotInfo.slot.start_time,
          )}`
        : shortPatientName
          ? `${shortPatientName} • Pick a time slot`
          : 'Select patient & slot'

  const mobileBarSecondary =
    hasInfectiousSymptoms === null
      ? 'Answer symptom question to confirm'
      : hasInfectiousSymptoms
        ? 'Symptoms: Yes'
        : 'Symptoms: No'

  return (
    <main className="book-page">
      <header className="book-header">
        <div className="book-header-inner">
          <div className="book-topbar">
            <Link to="/patients" className="book-brand">
              LineUp
            </Link>

            <div className="book-nav-actions">
              <Link to="/patients" className="book-header-link">
                Family members
              </Link>
              <Link to="/my-token" className="book-header-link">
                My Token
              </Link>
              <button
                type="button"
                className="book-logout-btn"
                onClick={handleLogout}
              >
                Log out
              </button>
            </div>
          </div>

          <div className="book-header-title-row">
            <h1 className="book-title">Book an appointment</h1>
            <p className="book-subtitle">
              Choose a patient, time slot, and quick symptom check.
            </p>
          </div>
        </div>
      </header>

      <div className="book-main">
        {savedBanner && (
          <div className="book-saved-banner" role="status">
            {savedBanner}
          </div>
        )}

        {bookingResult ? (
          <section
            aria-label="Booking confirmed"
            className="book-confirmed-card"
          >
            <div className="book-confirmed-top">
              <span className="book-confirmed-badge">Appointment booked</span>
              <h2 className="book-title" style={{ marginTop: '0.625rem' }}>
                {bookingResult.patientName}
              </h2>
              {bookingResult.queueToken?.token_code && (
                <p className="book-confirmed-token">
                  {bookingResult.queueToken.token_code}
                </p>
              )}
              <p className="patient-card-meta" style={{ marginTop: '0.25rem' }}>
                {bookingResult.queueToken?.token_code
                  ? 'Your queue token'
                  : 'Booking confirmed'}
              </p>
            </div>

            <div className="patients-tear-line" aria-hidden="true">
              <span className="patients-tear-notch patients-tear-notch-left" />
              <div className="patients-tear-dashes" />
              <span className="patients-tear-notch patients-tear-notch-right" />
            </div>

            <div className="book-confirmed-body">
              <div className="book-summary-box">
                <div className="book-summary-row">
                  <span className="book-summary-label">Patient</span>
                  <span className="book-summary-value">
                    {bookingResult.patientName}
                  </span>
                </div>
                <div className="book-summary-row">
                  <span className="book-summary-label">Day</span>
                  <span className="book-summary-value">
                    {bookingResult.dayLabel} ({bookingResult.slotDate})
                  </span>
                </div>
                <div className="book-summary-row">
                  <span className="book-summary-label">Time</span>
                  <span className="book-summary-value">
                    {bookingResult.timeLabel}
                  </span>
                </div>
                {bookingResult.queueToken?.lane && (
                  <div className="book-summary-row">
                    <span className="book-summary-label">Waiting lane</span>
                    <span className="book-summary-value">
                      {bookingResult.queueToken.lane === 'isolation'
                        ? 'Isolation'
                        : 'General'}
                    </span>
                  </div>
                )}
                {typeof bookingResult.queueToken?.estimated_wait_minutes ===
                  'number' && (
                  <div className="book-summary-row">
                    <span className="book-summary-label">Est. wait</span>
                    <span className="book-summary-value">
                      ~{bookingResult.queueToken.estimated_wait_minutes} min
                    </span>
                  </div>
                )}
              </div>

              <Link to="/patients" className="patients-btn-primary">
                Back to Family members
              </Link>
            </div>
          </section>
        ) : (
          <div className="book-workspace">
            {/* Left column on laptop: Patient picker + Day tabs + One slot grid */}
            <div className="book-left-col">
              <section
                aria-label="Who is this visit for"
                className="book-card book-patient-section"
              >
                <div className="book-section-head">
                  <h2 className="book-section-title">Who is this visit for?</h2>
                  <Link to="/patients/new" className="book-section-link">
                    + Add patient
                  </Link>
                </div>

                {isLoadingPatients ? (
                  <p className="patient-card-meta">Loading family members...</p>
                ) : patientsError ? (
                  <p className="patients-alert-error" role="alert">
                    {patientsError}
                  </p>
                ) : (
                  <div className="book-patient-row">
                    <PatientPicker
                      patients={patients}
                      selectedPatientId={selectedPatientId}
                      onSelect={(patient) => setSelectedPatientId(patient.id)}
                    />
                  </div>
                )}
              </section>

              <section
                aria-label="Available time slots"
                className="book-card book-slots-panel"
              >
                <div
                  className="book-day-tabs"
                  role="tablist"
                  aria-label="Choose booking day"
                >
                  {bookableDays.map((day) => {
                    const isSelectedTab = activeDay.slot_date === day.slot_date
                    const daySlots = slotsByDate[day.slot_date] || []
                    const isDayLoading = Boolean(
                      slotsLoadingByDate[day.slot_date],
                    )
                    const openCount = daySlots.filter(
                      (slot) => !isSlotDisabled(slot, day.isToday),
                    ).length
                    const hasChosenSlotInDay =
                      selectedSlotInfo?.day.slot_date === day.slot_date

                    return (
                      <button
                        key={day.slot_date}
                        type="button"
                        role="tab"
                        aria-selected={isSelectedTab}
                        className={`book-day-tab${
                          isSelectedTab ? ' is-selected' : ''
                        }`}
                        onClick={() => handleSelectDayTab(day.slot_date)}
                      >
                        <span className="book-day-tab-title">
                          <span>{day.label}</span>
                          {hasChosenSlotInDay && (
                            <span
                              className="book-tab-dot"
                              aria-label="Selected slot is on this day"
                            />
                          )}
                        </span>
                        <span className="book-day-tab-count">
                          {isDayLoading && daySlots.length === 0
                            ? 'Loading...'
                            : `${openCount} open`}
                        </span>
                      </button>
                    )
                  })}
                </div>

                <div
                  role="tabpanel"
                  aria-label={`${activeDay.label} time slots`}
                  className="book-slot-grid"
                >
                  {isActiveDayLoading ? (
                    <div
                      className="book-skeleton-list"
                      aria-label="Loading time slots"
                    >
                      {[1, 2, 3, 4, 5, 6].map((item) => (
                        <div key={item} className="book-skeleton-item" />
                      ))}
                    </div>
                  ) : activeDayError ? (
                    <div className="book-state-box" role="alert">
                      <p className="book-state-text">{activeDayError}</p>
                      <button
                        type="button"
                        className="patients-btn-outline"
                        onClick={() => loadDaySlots(activeDay.slot_date)}
                      >
                        Retry
                      </button>
                    </div>
                  ) : activeDaySlots.length === 0 ? (
                    <div className="book-state-box">
                      <p className="book-state-text">
                        No slots available for this day
                      </p>
                    </div>
                  ) : (
                    activeDaySlots.map((slot) => {
                      const disabled = isSlotDisabled(slot, activeDay.isToday)
                      const isSelected = selectedSlotId === slot.id
                      const remaining = getSlotCapacityRemaining(slot)

                      /* Note: schema.sql has no dedicated doctors table; doctor name is omitted unless provided by API. */
                      return (
                        <button
                          key={slot.id}
                          type="button"
                          disabled={disabled}
                          aria-pressed={isSelected}
                          className={`book-slot-btn${
                            isSelected ? ' is-selected' : ''
                          }`}
                          onClick={() => {
                            setSelectedSlotId(slot.id)
                            setSubmitError('')
                          }}
                        >
                          <span className="book-slot-time">
                            {formatSlotTime(slot.start_time)}
                          </span>
                          <span className="book-slot-cap">
                            {slot.status === 'full' || remaining === 0
                              ? 'Full'
                              : disabled
                                ? 'Unavailable'
                                : `${remaining} left`}
                          </span>
                        </button>
                      )
                    })
                  )}
                </div>
              </section>
            </div>

            {/* Right rail: symptom question, summary, and desktop Confirm */}
            <aside
              aria-label="Visit symptoms and booking summary"
              className="book-card book-right-rail"
            >
              <div>
                <p className="book-symptom-question">
                  Do you have fever, cough or cold symptoms?
                </p>
                <p className="book-symptom-note">
                  This helps the clinic keep waiting areas safe.
                </p>

                <div
                  className="book-symptom-toggle"
                  role="group"
                  aria-label="Fever, cough or cold symptoms"
                >
                  <button
                    type="button"
                    aria-pressed={hasInfectiousSymptoms === true}
                    className={`book-symptom-btn${
                      hasInfectiousSymptoms === true ? ' is-selected' : ''
                    }`}
                    onClick={() => setHasInfectiousSymptoms(true)}
                  >
                    Yes
                  </button>
                  <button
                    type="button"
                    aria-pressed={hasInfectiousSymptoms === false}
                    className={`book-symptom-btn${
                      hasInfectiousSymptoms === false ? ' is-selected' : ''
                    }`}
                    onClick={() => setHasInfectiousSymptoms(false)}
                  >
                    No
                  </button>
                </div>
              </div>

              <div className="book-summary-box">
                <div className="book-summary-row">
                  <span className="book-summary-label">Patient</span>
                  <span className="book-summary-value">
                    {selectedPatient ? selectedPatient.fullName : 'Not selected'}
                  </span>
                </div>
                <div className="book-summary-row">
                  <span className="book-summary-label">Day &amp; time</span>
                  <span className="book-summary-value">
                    {selectedSlotInfo
                      ? `${selectedSlotInfo.day.label}, ${formatSlotTime(
                          selectedSlotInfo.slot.start_time,
                        )}`
                      : 'Not selected'}
                  </span>
                </div>
                <div className="book-summary-row">
                  <span className="book-summary-label">Symptoms</span>
                  <span className="book-summary-value">
                    {hasInfectiousSymptoms === null
                      ? 'Not answered'
                      : hasInfectiousSymptoms
                        ? 'Yes'
                        : 'No'}
                  </span>
                </div>
              </div>

              {submitError && (
                <p className="patients-alert-error" role="alert">
                  {submitError}
                </p>
              )}

              <div className="book-desktop-confirm">
                <button
                  type="button"
                  className="book-confirm-btn"
                  disabled={!canConfirm}
                  onClick={handleConfirmBooking}
                >
                  {isSubmitting ? 'Confirming...' : 'Confirm'}
                </button>
              </div>
            </aside>

            {/* Fixed bottom Confirm bar on phone */}
            <div className="book-mobile-confirm-bar">
              <div className="book-mobile-summary">
                <p className="book-mobile-summary-text">{mobileBarPrimary}</p>
                <p className="book-mobile-summary-sub">{mobileBarSecondary}</p>
              </div>
              <button
                type="button"
                className="book-confirm-btn"
                disabled={!canConfirm}
                onClick={handleConfirmBooking}
              >
                {isSubmitting ? 'Confirming...' : 'Confirm'}
              </button>
            </div>
          </div>
        )}
      </div>
    </main>
  )
}
