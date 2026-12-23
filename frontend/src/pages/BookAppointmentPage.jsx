import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import {
  cancelAppointment,
  createAppointment,
  getAppointments,
  getSlots,
} from '../api/appointments'
import { getPatients } from '../api/patients'
import PatientPicker from '../components/PatientPicker'
import { DEFAULT_DOCTOR_NAME } from '../config/clinicDefaults'
import '../styles/book.css'
import '../styles/patients.css'
import { clearAuthSession, handleUnauthorizedError } from '../utils/authApi'
import {
  DEFAULT_CANCEL_CUTOFF_MINUTES,
  getCancelWindowInfo,
  isAppointmentMissed,
  useMinuteTick,
} from '../utils/clinicTime'
import {
  formatDayLabel,
  formatSlotRange,
  formatSlotTime,
  getEffectiveSlotStatus,
  getSlotAvailabilityLabel,
  getThreeDayWindow,
  groupSlotsByPeriod,
} from '../utils/slots'

const ACTIVE_APPT_STATUSES = new Set(['booked', 'checked_in'])

export default function BookAppointmentPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const nowMs = useMinuteTick(60000)

  const bookableDays = useMemo(() => getThreeDayWindow(), [])
  const todayDate = bookableDays[0]?.slot_date || ''
  const tomorrowDate = bookableDays[1]?.slot_date || ''

  const initialPatientId =
    location.state?.selectedPatientId || searchParams.get('patientId') || ''
  const [savedBanner, setSavedBanner] = useState(
    location.state?.savedMessage || '',
  )

  const [patients, setPatients] = useState([])
  const [activeAppointments, setActiveAppointments] = useState([])
  const [isLoadingPatients, setIsLoadingPatients] = useState(true)
  const [patientsError, setPatientsError] = useState('')
  const [selectedPatientId, setSelectedPatientId] = useState(initialPatientId)

  // TODO: needs backend — GET /api/slots does not return clinicName or doctorName.
  const [clinicName, setClinicName] = useState('')
  const doctorName = DEFAULT_DOCTOR_NAME

  const [activeDayDate, setActiveDayDate] = useState(todayDate)
  const hasUserPickedTab = useRef(false)
  const hasCheckedDefaultDay = useRef(false)
  const isSubmittingRef = useRef(false)

  const [slotsByDate, setSlotsByDate] = useState({})
  const [slotsLoadingByDate, setSlotsLoadingByDate] = useState({})
  const [slotsErrorByDate, setSlotsErrorByDate] = useState({})

  const [selectedSlotId, setSelectedSlotId] = useState('')
  const [hasInfectiousSymptoms, setHasInfectiousSymptoms] = useState(null)

  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')

  const [confirmCancel, setConfirmCancel] = useState(false)
  const [isCancelling, setIsCancelling] = useState(false)
  const [cancelError, setCancelError] = useState('')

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

  const refreshAppointments = useCallback(
    async (isCancelled = () => false) => {
      try {
        const appts = await getAppointments()
        if (isCancelled()) return
        const foundClinic = appts.find((a) => a.clinic_name)?.clinic_name
        if (foundClinic) setClinicName(foundClinic)
        setActiveAppointments(
          appts.filter((a) => ACTIVE_APPT_STATUSES.has(a.status)),
        )
      } catch (error) {
        if (isCancelled()) return
        handleUnauthorizedError(error, navigate)
      }
    },
    [navigate],
  )

  const loadPatientsAndMeta = useCallback(
    async (isCancelled = () => false) => {
      setIsLoadingPatients(true)
      setPatientsError('')

      try {
        const list = await getPatients()
        if (!isCancelled()) {
          setPatients(list)
          setSelectedPatientId((prev) => prev || list[0]?.id || '')
        }
      } catch (error) {
        if (isCancelled()) return
        if (handleUnauthorizedError(error, navigate)) return
        setPatientsError(error.message || 'Could not load patients.')
      } finally {
        if (!isCancelled()) {
          setIsLoadingPatients(false)
        }
      }

      await refreshAppointments(isCancelled)
    },
    [navigate, refreshAppointments],
  )

  useEffect(() => {
    let cancelled = false
    loadPatientsAndMeta(() => cancelled)
    refreshAllSlots()
    return () => {
      cancelled = true
    }
  }, [loadPatientsAndMeta, refreshAllSlots])

  // Default to Today, or fall back to Tomorrow if Today has 0 open slots.
  useEffect(() => {
    if (hasCheckedDefaultDay.current || hasUserPickedTab.current) return
    if (!todayDate || !tomorrowDate) return
    if (slotsLoadingByDate[todayDate] !== false) return
    const todaySlots = slotsByDate[todayDate]
    if (!todaySlots) return

    hasCheckedDefaultDay.current = true
    const hasOpenToday = todaySlots.some(
      (slot) => getEffectiveSlotStatus(slot) === 'open',
    )
    if (!hasOpenToday) {
      setActiveDayDate(tomorrowDate)
    }
  }, [todayDate, tomorrowDate, slotsLoadingByDate, slotsByDate])

  const selectedPatient = useMemo(
    () => patients.find((patient) => patient.id === selectedPatientId) || null,
    [patients, selectedPatientId],
  )

  // Exclude Missed (past slot end time & still booked) from blocking rebooking.
  // TODO: needs backend — server-side job should mark unattended appointments as no_show.
  const existingActiveAppt = useMemo(() => {
    if (!selectedPatientId) return null
    return (
      activeAppointments.find(
        (a) =>
          a.patient_id === selectedPatientId && !isAppointmentMissed(a, nowMs),
      ) || null
    )
  }, [activeAppointments, selectedPatientId, nowMs])

  const cancelWindow = useMemo(() => {
    if (!existingActiveAppt) return null
    return getCancelWindowInfo(
      existingActiveAppt.slot_date,
      existingActiveAppt.start_time,
      existingActiveAppt.cancel_cutoff_minutes ?? DEFAULT_CANCEL_CUTOFF_MINUTES,
      nowMs,
    )
  }, [existingActiveAppt, nowMs])

  useEffect(() => {
    setConfirmCancel(false)
    setCancelError('')
    setSelectedSlotId('')
    setSubmitError('')
  }, [selectedPatientId])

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
  const activeDayGroups = useMemo(
    () => groupSlotsByPeriod(activeDaySlots),
    [activeDaySlots],
  )
  const isActiveDayLoading = Boolean(slotsLoadingByDate[activeDay.slot_date])
  const activeDayError = slotsErrorByDate[activeDay.slot_date] || ''

  const canConfirm =
    Boolean(selectedPatient) &&
    !existingActiveAppt &&
    Boolean(selectedSlotInfo) &&
    hasInfectiousSymptoms !== null &&
    !isSubmitting

  function handleSelectDayTab(slotDate) {
    hasUserPickedTab.current = true
    setActiveDayDate(slotDate)
    loadDaySlots(slotDate)
  }

  async function handleConfirmBooking() {
    if (!canConfirm || isSubmittingRef.current) return

    isSubmittingRef.current = true
    setIsSubmitting(true)
    setSubmitError('')

    try {
      const { day, slot } = selectedSlotInfo
      await createAppointment({
        slot_id: slot.id,
        patient_id: selectedPatient.id,
        booking_type: day.isToday ? 'same_day' : 'scheduled',
        has_infectious_symptoms: hasInfectiousSymptoms,
      })

      navigate('/my-token', {
        replace: true,
        state: {
          selectedPatientId: selectedPatient.id,
          justBooked: true,
        },
      })
    } catch (error) {
      if (handleUnauthorizedError(error, navigate)) return
      setSubmitError(
        error.message || 'Could not complete booking. Please try again.',
      )
      if (error.status === 409) {
        setSelectedSlotId('')
        refreshAllSlots()
        refreshAppointments()
      }
    } finally {
      isSubmittingRef.current = false
      setIsSubmitting(false)
    }
  }

  async function handleCancelExistingAppointment() {
    if (!existingActiveAppt?.id || isCancelling) return
    setIsCancelling(true)
    setCancelError('')

    try {
      await cancelAppointment(existingActiveAppt.id)
      setConfirmCancel(false)
      setSavedBanner('Appointment cancelled. You can now pick a new slot.')
      await refreshAppointments()
      refreshAllSlots()
    } catch (error) {
      if (handleUnauthorizedError(error, navigate)) return
      setCancelError(
        error.message || 'Could not cancel this appointment. Please try again.',
      )
    } finally {
      setIsCancelling(false)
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
            <div>
              <h1 className="book-title">Book an appointment</h1>
              <p className="book-subtitle">
                {/* TODO: needs backend — clinicName & doctorName on GET /api/slots */}
                {clinicName ? `${clinicName} · ` : ''}
                {doctorName}
              </p>
            </div>
          </div>
        </div>
      </header>

      <div className="book-main">
        {savedBanner && (
          <div className="book-saved-banner" role="status">
            {savedBanner}
          </div>
        )}

        <div className="book-workspace">
          {/* Left column: Patient picker + either existing booking notice or 3-day slots */}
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
                <div className="book-inline-error" role="alert">
                  <p className="patients-alert-error">{patientsError}</p>
                  <button
                    type="button"
                    className="patients-btn-outline"
                    onClick={() => loadPatientsAndMeta()}
                  >
                    Retry
                  </button>
                </div>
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

            {existingActiveAppt ? (
              <section
                aria-label="Active appointment already exists"
                className="book-card book-slots-panel"
              >
                <div className="book-state-box">
                  <span className="book-confirmed-badge">Already booked</span>
                  <h2 className="book-section-title">
                    {selectedPatient?.fullName} already has an active
                    appointment
                  </h2>

                  <div
                    className="book-summary-box"
                    style={{ width: '100%', maxWidth: '24rem' }}
                  >
                    {existingActiveAppt.token_code && (
                      <div className="book-summary-row">
                        <span className="book-summary-label">Token</span>
                        <span className="book-summary-value">
                          {existingActiveAppt.token_code}
                        </span>
                      </div>
                    )}
                    <div className="book-summary-row">
                      <span className="book-summary-label">Day</span>
                      <span className="book-summary-value">
                        {formatDayLabel(existingActiveAppt.slot_date, todayDate)}
                      </span>
                    </div>
                    <div className="book-summary-row">
                      <span className="book-summary-label">Time</span>
                      <span className="book-summary-value">
                        {formatSlotRange(
                          existingActiveAppt.start_time,
                          existingActiveAppt.end_time,
                        )}
                      </span>
                    </div>
                    <div className="book-summary-row">
                      <span className="book-summary-label">Status</span>
                      <span className="book-summary-value book-capitalize">
                        {String(
                          existingActiveAppt.token_status ||
                            existingActiveAppt.status,
                        ).replace('_', ' ')}
                      </span>
                    </div>
                  </div>

                  {cancelWindow && (
                    <p
                      className="book-state-text"
                      style={{ fontSize: '0.8125rem' }}
                    >
                      {cancelWindow.isOpen
                        ? cancelWindow.ruleMessage
                        : cancelWindow.closedMessage}
                    </p>
                  )}

                  {cancelError && (
                    <p className="patients-alert-error" role="alert">
                      {cancelError}
                    </p>
                  )}

                  {confirmCancel ? (
                    <div className="book-confirmed-actions" role="alert">
                      <button
                        type="button"
                        className="patients-btn-outline"
                        disabled={isCancelling}
                        onClick={() => setConfirmCancel(false)}
                      >
                        Keep appointment
                      </button>
                      <button
                        type="button"
                        className="patients-btn-danger"
                        disabled={isCancelling}
                        onClick={handleCancelExistingAppointment}
                      >
                        {isCancelling ? 'Cancelling...' : 'Confirm cancel'}
                      </button>
                    </div>
                  ) : (
                    <div
                      className="book-confirmed-actions"
                      style={{
                        gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                        maxWidth: '28rem',
                        width: '100%',
                      }}
                    >
                      <Link
                        to="/my-token"
                        state={{ selectedPatientId: selectedPatient?.id }}
                        className="patients-btn-primary patients-btn-sm"
                      >
                        My Token
                      </Link>
                      {/* TODO: needs backend — atomic reschedule endpoint */}
                      <button
                        type="button"
                        className="patients-btn-outline"
                        disabled
                        title="Coming soon"
                      >
                        Change time · Soon
                      </button>
                      <button
                        type="button"
                        className="patients-btn-danger-outline"
                        disabled={Boolean(cancelWindow && !cancelWindow.isOpen)}
                        title={
                          cancelWindow && !cancelWindow.isOpen
                            ? cancelWindow.closedMessage
                            : undefined
                        }
                        onClick={() => setConfirmCancel(true)}
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              </section>
            ) : (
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
                      (slot) => getEffectiveSlotStatus(slot) === 'open',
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
                  ) : activeDayGroups.length === 0 ? (
                    <div className="book-state-box">
                      <p className="book-state-text">
                        No slots available for this day
                      </p>
                    </div>
                  ) : (
                    activeDayGroups.map((group) => (
                      <div key={group.key} className="book-period-group">
                        <h3 className="book-period-heading">{group.label}</h3>
                        <div className="book-period-slots">
                          {group.slots.map((slot) => {
                            const effectiveStatus = getEffectiveSlotStatus(slot)
                            const disabled = effectiveStatus !== 'open'
                            const isSelected = selectedSlotId === slot.id
                            const availabilityLabel =
                              getSlotAvailabilityLabel(slot)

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
                                  {availabilityLabel}
                                </span>
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </section>
            )}
          </div>

          {!existingActiveAppt && (
            <>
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
                      {selectedPatient
                        ? selectedPatient.fullName
                        : 'Not selected'}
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
                        ? 'Required'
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
                  <p className="book-mobile-summary-sub">
                    {mobileBarSecondary}
                  </p>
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
            </>
          )}
        </div>
      </div>
    </main>
  )
}
