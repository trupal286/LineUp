import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  callNextPatient,
  cancelClinicAppointment,
  createWalkIn,
  finishCurrentPatient,
  getClinicAppointments,
  getClinicDashboard,
  getClinicSlots,
  markNoShow,
  updateClinicSettings,
} from '../api/clinic'
import { checkInToken } from '../api/tokens'
import ClinicBookingSlots from '../components/ClinicBookingSlots'
import ClinicQrPanel from '../components/ClinicQrPanel'
import { DEFAULT_DOCTOR_NAME } from '../config/clinicDefaults'
import usePolling from '../hooks/usePolling'
import '../styles/clinic.css'
import {
  clearAuthSession,
  getAuthSession,
  handleUnauthorizedError,
} from '../utils/authApi'
import { isValidPhone } from '../utils/authValidation'
import {
  countOpenSlotsForDate,
  deriveWorkingHours,
  formatSlotRange,
  getThreeDayWindow,
} from '../utils/slots'

const ROLE_LABELS = {
  doctor: 'Doctor',
  receptionist: 'Receptionist',
  admin: 'Admin',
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

function getStatusPillClass(status) {
  if (status === 'Done') return 'clinic-pill clinic-pill-teal'
  if (status === 'In consultation') return 'clinic-pill clinic-pill-teal'
  if (status === 'Waiting') return 'clinic-pill clinic-pill-amber'
  if (status === 'No-show') return 'clinic-pill clinic-pill-danger'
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

export default function ClinicDashboardPage() {
  const navigate = useNavigate()
  const session = getAuthSession()

  const dayWindow = useMemo(() => getThreeDayWindow(), [])
  const todayIso = dayWindow[0]?.slot_date || ''
  const dayDates = useMemo(
    () => dayWindow.map((day) => day.slot_date),
    [dayWindow],
  )
  const endDateIso = dayDates[dayDates.length - 1]

  const [activeTab, setActiveTab] = useState('queue')

  const [queue, setQueue] = useState(null)
  const [isDashboardLoading, setIsDashboardLoading] = useState(true)
  const [dashboardError, setDashboardError] = useState('')

  const [slots, setSlots] = useState([])
  const [isSlotsLoading, setIsSlotsLoading] = useState(true)
  const [slotsError, setSlotsError] = useState('')

  const [clinicAppointments, setClinicAppointments] = useState([])

  const [patientSearch, setPatientSearch] = useState('')
  const [patientStatusFilter, setPatientStatusFilter] = useState('All')

  const [walkIn, setWalkIn] = useState({
    name: '',
    mobile: '',
    age: '',
    reason: '',
    priority: 'normal',
    hasInfectiousSymptoms: false,
    messagingConsent: false,
  })
  const [walkInErrors, setWalkInErrors] = useState({})
  const [walkInServerError, setWalkInServerError] = useState('')
  const [walkInSuccess, setWalkInSuccess] = useState('')
  const [isIssuingWalkIn, setIsIssuingWalkIn] = useState(false)
  const isSubmittingWalkInRef = useRef(false)

  const [isQueueActionLoading, setIsQueueActionLoading] = useState(false)
  const [queueActionError, setQueueActionError] = useState('')
  const [confirmCancelWaitId, setConfirmCancelWaitId] = useState('')
  const [cancellingWaitId, setCancellingWaitId] = useState('')
  const [checkingInTokenId, setCheckingInTokenId] = useState('')
  const [confirmCallUnarrived, setConfirmCallUnarrived] = useState(false)
  const [showQrPanel, setShowQrPanel] = useState(false)

  const [breakMessageDraft, setBreakMessageDraft] = useState('')
  const [isSavingSettings, setIsSavingSettings] = useState(false)
  const [settingsError, setSettingsError] = useState('')
  const [settingsSaved, setSettingsSaved] = useState('')

  useEffect(() => {
    if (!walkInSuccess) return undefined
    const timer = setTimeout(() => setWalkInSuccess(''), 5000)
    return () => clearTimeout(timer)
  }, [walkInSuccess])

  useEffect(() => {
    if (!settingsSaved) return undefined
    const timer = setTimeout(() => setSettingsSaved(''), 3000)
    return () => clearTimeout(timer)
  }, [settingsSaved])

  useEffect(() => {
    if (typeof queue?.breakMessage === 'string') {
      setBreakMessageDraft(queue.breakMessage)
    }
  }, [queue?.breakMessage])

  const loadDashboard = useCallback(
    async ({ silent = false, isCancelled = () => false } = {}) => {
      if (!silent && !isCancelled()) {
        setIsDashboardLoading(true)
        setDashboardError('')
      }

      try {
        const data = await getClinicDashboard()
        if (!isCancelled()) {
          setQueue(data)
          setDashboardError('')
        }
      } catch (error) {
        if (isCancelled()) return
        if (handleUnauthorizedError(error, navigate)) return
        if (!silent) {
          setDashboardError(
            error.message || 'Unable to load clinic dashboard. Please try again.',
          )
        }
      } finally {
        if (!silent && !isCancelled()) {
          setIsDashboardLoading(false)
        }
      }
    },
    [navigate],
  )

  const loadSlots = useCallback(
    async ({ silent = false, isCancelled = () => false } = {}) => {
      if (!silent && !isCancelled()) {
        setIsSlotsLoading(true)
        setSlotsError('')
      }

      try {
        const list = await getClinicSlots({ from: todayIso, to: endDateIso })
        if (!isCancelled()) {
          setSlots(list)
          setSlotsError('')
        }
      } catch (error) {
        if (isCancelled()) return
        if (handleUnauthorizedError(error, navigate)) return
        if (!silent) {
          setSlotsError(
            error.message || 'Unable to load clinic slots. Please try again.',
          )
        }
      } finally {
        if (!silent && !isCancelled()) {
          setIsSlotsLoading(false)
        }
      }
    },
    [navigate, todayIso, endDateIso],
  )

  const loadClinicAppointments = useCallback(
    async ({ isCancelled = () => false } = {}) => {
      try {
        const list = await getClinicAppointments({
          from: todayIso,
          to: endDateIso,
        })
        if (!isCancelled()) {
          setClinicAppointments(list)
        }
      } catch (error) {
        if (isCancelled()) return
        handleUnauthorizedError(error, navigate)
      }
    },
    [navigate, todayIso, endDateIso],
  )

  useEffect(() => {
    let cancelled = false
    loadDashboard({ silent: false, isCancelled: () => cancelled })
    loadSlots({ silent: false, isCancelled: () => cancelled })
    loadClinicAppointments({ isCancelled: () => cancelled })
    return () => {
      cancelled = true
    }
  }, [loadDashboard, loadSlots, loadClinicAppointments])

  // Refresh dashboard, slots, and bookings every 10s while the tab is visible.
  usePolling(
    useCallback(() => {
      loadDashboard({ silent: true })
      loadSlots({ silent: true })
      loadClinicAppointments()
    }, [loadDashboard, loadSlots, loadClinicAppointments]),
    10000,
    true,
  )

  async function handleQueueAction(actionFn) {
    if (isQueueActionLoading) return
    setIsQueueActionLoading(true)
    setQueueActionError('')
    setConfirmCallUnarrived(false)
    try {
      const updatedDashboard = await actionFn({ date: todayIso })
      setQueue(updatedDashboard)
      await Promise.all([
        loadSlots({ silent: true }),
        loadClinicAppointments(),
      ])
    } catch (error) {
      if (handleUnauthorizedError(error, navigate)) return
      setQueueActionError(
        error.message || 'Unable to update queue state. Please try again.',
      )
    } finally {
      setIsQueueActionLoading(false)
    }
  }

  function handleCallNextClick() {
    const nextUp = queue?.waitingList?.[0] || null
    if (nextUp && nextUp.status === 'booked') {
      setConfirmCallUnarrived(true)
      return
    }
    handleQueueAction(callNextPatient)
  }

  async function handleClinicCheckIn(tokenId) {
    if (!tokenId || checkingInTokenId) return
    setCheckingInTokenId(tokenId)
    setQueueActionError('')
    try {
      await checkInToken(tokenId)
      await Promise.all([
        loadDashboard({ silent: true }),
        loadSlots({ silent: true }),
        loadClinicAppointments(),
      ])
    } catch (error) {
      if (handleUnauthorizedError(error, navigate)) return
      setQueueActionError(
        error.message || 'Unable to check in patient. Please try again.',
      )
    } finally {
      setCheckingInTokenId('')
    }
  }

  async function handleCancelWaitingAppointment(appointmentId) {
    if (!appointmentId || cancellingWaitId) return
    setCancellingWaitId(appointmentId)
    setQueueActionError('')
    try {
      await cancelClinicAppointment(appointmentId, 'Cancelled by clinic')
      setConfirmCancelWaitId('')
      await Promise.all([
        loadDashboard({ silent: true }),
        loadSlots({ silent: true }),
        loadClinicAppointments(),
      ])
    } catch (error) {
      if (handleUnauthorizedError(error, navigate)) return
      setQueueActionError(
        error.message || 'Unable to cancel appointment. Please try again.',
      )
    } finally {
      setCancellingWaitId('')
    }
  }

  async function handleUpdateSettings(patch, feedbackText = 'Saved') {
    if (isSavingSettings) return
    setIsSavingSettings(true)
    setSettingsError('')
    setSettingsSaved('')
    try {
      const updated = await updateClinicSettings(patch)
      setQueue((prev) =>
        prev
          ? {
              ...prev,
              onlineBookingEnabled: updated.onlineBookingEnabled,
              onBreak: updated.onBreak,
              breakMessage: updated.breakMessage,
              avgMinutesPerPatient: updated.avgMinutesPerPatient,
            }
          : prev,
      )
      setSettingsSaved(feedbackText)
    } catch (error) {
      if (handleUnauthorizedError(error, navigate)) return
      setSettingsError(
        error.message || 'Unable to update clinic settings. Please try again.',
      )
    } finally {
      setIsSavingSettings(false)
    }
  }

  async function handleWalkInSubmit(event) {
    event.preventDefault()
    if (isSubmittingWalkInRef.current) return

    setWalkInServerError('')
    setWalkInSuccess('')

    const nextErrors = {}
    const trimmedName = walkIn.name.trim()
    const trimmedMobile = walkIn.mobile.trim()
    const trimmedReason = walkIn.reason.trim()

    if (!trimmedName || trimmedName.length < 2) {
      nextErrors.name = 'Patient name is required (at least 2 characters).'
    } else if (trimmedName.length > 120) {
      nextErrors.name = 'Patient name must be 120 characters or fewer.'
    }

    if (!trimmedMobile || !isValidPhone(trimmedMobile)) {
      nextErrors.mobile = 'Enter a valid 10-digit mobile number.'
    }

    if (trimmedReason.length > 255) {
      nextErrors.reason = 'Reason must be 255 characters or fewer.'
    }

    const trimmedAge = walkIn.age.trim()
    if (trimmedAge !== '') {
      const parsedAge = Number(trimmedAge)
      if (!/^\d+$/.test(trimmedAge) || parsedAge < 0 || parsedAge > 120) {
        nextErrors.age = 'Age must be a whole number between 0 and 120.'
      }
    }

    if (!walkIn.messagingConsent) {
      nextErrors.messagingConsent =
        'Patient consent is required for WhatsApp reminders.'
    }

    setWalkInErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    isSubmittingWalkInRef.current = true
    setIsIssuingWalkIn(true)

    try {
      // TODO: needs backend — age is not sent (walk-in API does not accept age or date of birth).
      const result = await createWalkIn({
        name: trimmedName,
        mobile: trimmedMobile,
        reason: trimmedReason,
        priority: walkIn.priority,
        hasInfectiousSymptoms: walkIn.hasInfectiousSymptoms,
        messagingConsent: true,
      })

      const tokenCode = result?.token?.token_code || ''
      setWalkInSuccess(
        tokenCode
          ? `Token ${tokenCode} issued to ${trimmedName}`
          : `Token issued to ${trimmedName}`,
      )
      setWalkIn({
        name: '',
        mobile: '',
        age: '',
        reason: '',
        priority: 'normal',
        hasInfectiousSymptoms: false,
        messagingConsent: false,
      })
      setWalkInErrors({})

      await Promise.all([
        loadDashboard({ silent: true }),
        loadSlots({ silent: true }),
        loadClinicAppointments(),
      ])
    } catch (error) {
      if (handleUnauthorizedError(error, navigate)) return
      setWalkInServerError(
        error.message || 'Unable to issue walk-in token. Please try again.',
      )
    } finally {
      isSubmittingWalkInRef.current = false
      setIsIssuingWalkIn(false)
    }
  }

  function handleLogout() {
    clearAuthSession()
    navigate('/login', { replace: true })
  }

  const clinicTitle =
    queue?.clinicName || session?.clinicStaff?.[0]?.clinicName || 'Clinic'

  const loggedInName = session?.user?.fullName || ''
  const loggedInRoleKey =
    session?.clinicStaff?.[0]?.staffRole || session?.user?.role || ''
  const loggedInRoleLabel = ROLE_LABELS[loggedInRoleKey] || ''
  const isLoggedInDoctor = loggedInRoleKey === 'doctor'

  // Real API doctor name wins automatically when backend starts returning it.
  // TODO: needs backend field — GET /api/clinic/dashboard does not return doctor name(s).
  const apiDoctorName =
    queue?.doctorName?.trim() ||
    queue?.doctors?.find((doc) => doc?.fullName)?.fullName?.trim() ||
    ''
  const hasRealDoctorName = Boolean(apiDoctorName) || isLoggedInDoctor
  const doctorDisplay =
    apiDoctorName ||
    (isLoggedInDoctor && loggedInName ? loggedInName : DEFAULT_DOCTOR_NAME)

  const slotById = useMemo(() => {
    const map = {}
    for (const slot of slots) {
      map[slot.id] = slot
    }
    return map
  }, [slots])

  const bookingsBySlotId = useMemo(() => {
    const grouped = {}
    const seenTokenIds = new Set()

    const addBooking = (slotId, entry) => {
      if (!slotId) return
      if (!grouped[slotId]) grouped[slotId] = []
      if (entry.tokenId && seenTokenIds.has(entry.tokenId)) return
      if (entry.tokenId) seenTokenIds.add(entry.tokenId)
      grouped[slotId].push(entry)
    }

    // Prefer clinic appointments (covers Today, Tomorrow, and Day after tomorrow).
    for (const appt of clinicAppointments) {
      addBooking(appt.slotId, appt)
    }

    // Merge today's dashboard items in case any token exceeds the 100-row appointments cap.
    if (queue?.currentPatient) {
      addBooking(queue.currentPatient.slotId, {
        id: queue.currentPatient.id,
        tokenId: queue.currentPatient.id,
        tokenCode: queue.currentPatient.tokenCode,
        patientName: queue.currentPatient.patientName,
        type: queue.currentPatient.type,
        reason: queue.currentPatient.reason,
        priority: queue.currentPatient.priority,
        lane: queue.currentPatient.lane,
        tokenStatus: queue.currentPatient.status,
      })
    }

    for (const item of queue?.waitingList || []) {
      addBooking(item.slotId, {
        id: item.id,
        appointmentId: item.appointmentId,
        tokenId: item.id,
        tokenCode: item.tokenCode,
        patientName: item.patientName,
        type: item.type,
        reason: item.reason,
        priority: item.priority,
        lane: item.lane,
        tokenStatus: item.status,
      })
    }

    for (const item of queue?.earlierToday || []) {
      addBooking(item.slotId, {
        id: item.id,
        tokenId: item.id,
        tokenCode: item.tokenCode,
        patientName: item.patientName,
        type: item.type,
        reason: item.reason,
        priority: 'normal',
        lane: 'general',
        tokenStatus: item.status === 'No-show' ? 'no_show' : 'completed',
      })
    }

    return grouped
  }, [clinicAppointments, queue])

  const workingHoursLabel = isSlotsLoading
    ? 'Loading hours...'
    : slotsError
      ? 'Hours unavailable'
      : deriveWorkingHours(slots, todayIso) || 'No slots scheduled today'

  const openSlotsTodayCount =
    isSlotsLoading || slotsError
      ? null
      : countOpenSlotsForDate(slots, todayIso)

  const completedCount = queue?.counts?.completed ?? 0
  const inConsultCount = queue?.counts?.inConsultation ?? 0
  const waitingCount = queue?.counts?.waiting ?? 0
  const totalCount = Math.max(1, completedCount + inConsultCount + waitingCount)

  const arcLength = 157
  const completedArc = (completedCount / totalCount) * arcLength
  const consultArc = (inConsultCount / totalCount) * arcLength

  const allPatientsRows = useMemo(() => {
    if (!queue) return []

    const rows = []

    if (queue.currentPatient) {
      rows.push({
        id: queue.currentPatient.id,
        tokenCode: queue.currentPatient.tokenCode,
        patientName: queue.currentPatient.patientName,
        doctor: doctorDisplay,
        time: queue.currentPatient.checkedInAt || 'Now',
        type: queue.currentPatient.type,
        reason: queue.currentPatient.reason || 'Consultation',
        status: 'In consultation',
      })
    }

    for (const item of queue.waitingList) {
      rows.push({
        id: item.id,
        tokenCode: item.tokenCode,
        patientName: item.patientName,
        doctor: doctorDisplay,
        time:
          item.checkedInAt ||
          (typeof item.waitMinutes === 'number'
            ? `~${item.waitMinutes}m`
            : '—'),
        type: item.type,
        reason: item.reason || 'Consultation',
        status: 'Waiting',
      })
    }

    for (const item of queue.earlierToday) {
      rows.push({
        ...item,
        // TODO: needs backend field — backend currently sets earlierToday[].doctor to clinic.name
        doctor:
          item.doctor && item.doctor !== queue.clinicName
            ? item.doctor
            : doctorDisplay,
      })
    }

    const search = patientSearch.trim().toLowerCase()
    return rows.filter((row) => {
      const matchesStatus =
        patientStatusFilter === 'All' || row.status === patientStatusFilter
      const matchesQuery =
        !search ||
        row.patientName.toLowerCase().includes(search) ||
        row.tokenCode.toLowerCase().includes(search) ||
        row.reason.toLowerCase().includes(search)
      return matchesStatus && matchesQuery
    })
  }, [queue, doctorDisplay, patientSearch, patientStatusFilter])

  const statusIsBreak = Boolean(queue?.onBreak)
  const statusPillText = isDashboardLoading
    ? 'Loading'
    : dashboardError
      ? 'Unavailable'
      : statusIsBreak
        ? 'On break'
        : 'Open'

  return (
    <main className="clinic-page">
      {/* Always-visible compact top strip */}
      <header className="clinic-header">
        <div className="clinic-header-inner">
          <div className="clinic-topbar">
            <div className="clinic-brand-group">
              <span className="clinic-brand">LineUp</span>
              <span className="clinic-divider-dot" aria-hidden="true" />
              <span className="clinic-name-label">{clinicTitle}</span>
            </div>

            <div className="clinic-top-actions">
              <span className="clinic-live-pill" role="status">
                <span
                  className={`clinic-live-dot${statusIsBreak ? ' is-paused' : ''}`}
                  aria-hidden="true"
                />
                <span>{statusPillText}</span>
              </span>

              {loggedInRoleLabel && (
                <span className="clinic-name-label clinic-hide-mobile">
                  {loggedInRoleLabel}
                </span>
              )}

              <button
                type="button"
                className="clinic-logout-btn"
                onClick={() => setShowQrPanel(true)}
              >
                Check-in QR
              </button>

              <button
                type="button"
                className="clinic-logout-btn"
                onClick={handleLogout}
              >
                Log out
              </button>
            </div>
          </div>

          {/* Info strip: clinic / doctor / hours / break message */}
          <div className="clinic-strip-meta">
            <div className="clinic-strip-item">
              <span className="clinic-strip-label">Doctor</span>
              <span className="clinic-strip-value">
                {doctorDisplay}
                {hasRealDoctorName && isLoggedInDoctor && !apiDoctorName && loggedInRoleLabel
                  ? ` (${loggedInRoleLabel})`
                  : ''}
              </span>
            </div>

            <div className="clinic-strip-item">
              <span className="clinic-strip-label">Today&apos;s hours</span>
              <span className="clinic-strip-value">{workingHoursLabel}</span>
            </div>

            {/* TODO: needs backend field — break_started_at / break_ends_at not in clinics table */}
            {statusIsBreak && (
              <div className="clinic-strip-item clinic-strip-break">
                <span className="clinic-strip-label">Break notice</span>
                <span className="clinic-strip-value">
                  {queue?.breakMessage || 'Back shortly.'}
                </span>
              </div>
            )}
          </div>

          {/* 3 tabs under the strip */}
          <nav
            className="clinic-section-tabs"
            role="tablist"
            aria-label="Clinic workspace tabs"
          >
            {[
              { key: 'queue', label: 'Queue' },
              { key: 'slots', label: 'Slots' },
              { key: 'patients', label: 'All patients' },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.key}
                className={`clinic-tab-btn${
                  activeTab === tab.key ? ' is-active' : ''
                }`}
                onClick={() => setActiveTab(tab.key)}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <div className="clinic-main">
        {/* Global dashboard error/loading only when Queue or All patients tab is active */}
        {activeTab !== 'slots' && isDashboardLoading ? (
          <section className="clinic-card" aria-busy="true" role="status">
            <p className="clinic-eyebrow">Clinic Queue</p>
            <p className="clinic-empty-text">Loading clinic dashboard...</p>
          </section>
        ) : activeTab !== 'slots' && dashboardError ? (
          <section className="clinic-card" role="alert">
            <div className="clinic-card-head">
              <div>
                <p className="clinic-eyebrow">Dashboard Error</p>
                <p className="clinic-field-error" style={{ marginTop: '0.4rem' }}>
                  {dashboardError}
                </p>
              </div>
              <button
                type="button"
                className="clinic-btn-primary"
                onClick={() => loadDashboard()}
              >
                Retry
              </button>
            </div>
          </section>
        ) : null}

        {/* QUEUE TAB */}
        {activeTab === 'queue' &&
          !isDashboardLoading &&
          !dashboardError &&
          queue && (
            <div className="clinic-queue-grid">
              {/* Left primary column */}
              <div className="clinic-col-primary">
                <section aria-label="Now serving" className="clinic-card">
                  <div className="clinic-card-head">
                    <span className="clinic-eyebrow">Now serving</span>
                    <span className="clinic-meta-text">
                      {queue.onBreak ? 'On break' : '● Open'}
                    </span>
                  </div>

                  <div className="clinic-now-serving">
                    <div
                      className={`clinic-token-ticket${
                        queue.currentPatient ? ' is-active' : ''
                      }`}
                    >
                      <span
                        className="clinic-token-notch clinic-token-notch-left"
                        aria-hidden="true"
                      />
                      <span
                        className="clinic-token-notch clinic-token-notch-right"
                        aria-hidden="true"
                      />
                      <p className="clinic-token-label">Token</p>
                      <p className="clinic-token-value">
                        {queue.currentPatient
                          ? queue.currentPatient.tokenCode
                          : '—'}
                      </p>
                    </div>

                    {queue.currentPatient ? (
                      <div className="clinic-patient-focus">
                        <p className="clinic-patient-focus-name">
                          {queue.currentPatient.patientName}
                        </p>
                        <p className="clinic-patient-focus-meta">
                          {queue.currentPatient.reason} •{' '}
                          {queue.currentPatient.type}
                          {queue.currentPatient.mobile
                            ? ` • ${queue.currentPatient.mobile}`
                            : ''}
                        </p>
                        <div
                          className="clinic-badge-group"
                          style={{ marginTop: '0.5rem' }}
                        >
                          <span
                            className={getLanePillClass(
                              queue.currentPatient.lane,
                            )}
                          >
                            {LANE_LABELS[queue.currentPatient.lane] ||
                              queue.currentPatient.lane}{' '}
                            lane
                          </span>
                          <span
                            className={getPriorityPillClass(
                              queue.currentPatient.priority,
                            )}
                          >
                            {PRIORITY_LABELS[queue.currentPatient.priority] ||
                              queue.currentPatient.priority}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <p className="clinic-empty-text">
                        {queue.waitingList.length > 0
                          ? 'Consultation desk is free. Ready for the next patient.'
                          : 'Nobody is waiting right now.'}
                      </p>
                    )}
                  </div>

                  <div className="clinic-action-row">
                    <button
                      type="button"
                      className="clinic-btn-primary"
                      disabled={
                        isQueueActionLoading ||
                        (!queue.currentPatient && queue.waitingList.length === 0)
                      }
                      onClick={handleCallNextClick}
                    >
                      {isQueueActionLoading ? 'Updating...' : 'Call next'}
                    </button>
                    <button
                      type="button"
                      className="clinic-btn-outline"
                      disabled={isQueueActionLoading || !queue.currentPatient}
                      onClick={() => handleQueueAction(markNoShow)}
                    >
                      No-show
                    </button>
                    <button
                      type="button"
                      className="clinic-btn-ghost"
                      disabled={isQueueActionLoading || !queue.currentPatient}
                      onClick={() => handleQueueAction(finishCurrentPatient)}
                    >
                      Finish
                    </button>
                  </div>
                  {confirmCallUnarrived && queue.waitingList[0] && (
                    <div
                      className="slot-manage-subpanel is-warning"
                      style={{ marginTop: '0.75rem' }}
                      role="alert"
                    >
                      <p className="slot-confirm-text">
                        Next patient ({queue.waitingList[0].tokenCode} ·{' '}
                        {queue.waitingList[0].patientName}) has not arrived yet.
                        Call anyway?
                      </p>
                      <div className="slot-edit-controls">
                        <button
                          type="button"
                          className="clinic-btn-outline clinic-btn-sm"
                          disabled={isQueueActionLoading}
                          onClick={() => setConfirmCallUnarrived(false)}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="clinic-btn-primary clinic-btn-sm"
                          disabled={isQueueActionLoading}
                          onClick={() => handleQueueAction(callNextPatient)}
                        >
                          Call anyway
                        </button>
                      </div>
                    </div>
                  )}
                  {queueActionError && (
                    <p
                      className="clinic-field-error"
                      style={{ marginTop: '0.5rem' }}
                      role="alert"
                    >
                      {queueActionError}
                    </p>
                  )}
                </section>

                <section aria-label="Waiting queue" className="clinic-card">
                  <div className="clinic-card-head">
                    <span className="clinic-eyebrow">
                      Waiting · {queue.waitingList.length}
                    </span>
                    <span className="clinic-meta-text">
                      ~{queue.avgMinutesPerPatient} min per patient
                    </span>
                  </div>

                  {queue.waitingList.length === 0 ? (
                    <p className="clinic-empty-text">
                      The waiting list is empty.
                    </p>
                  ) : (
                    <ul className="clinic-queue-list">
                      {/* Render waitingList strictly in the server's exact order (never re-sort client-side). */}
                      {queue.waitingList.map((item, index) => {
                        const matchedSlot = slotById[item.slotId]
                        const slotStart =
                          item.slotStartTime || matchedSlot?.start_time || ''
                        const slotEnd =
                          item.slotEndTime || matchedSlot?.end_time || ''
                        const slotTimeText = slotStart
                          ? formatSlotRange(slotStart, slotEnd)
                          : ''
                        const hasArrived = item.status !== 'booked'
                        return (
                          <li key={item.id} className="clinic-queue-item">
                            <div className="clinic-queue-item-left">
                              <span className="clinic-token-chip">
                                {item.tokenCode}
                              </span>
                              <div>
                                <p className="clinic-item-name">
                                  {item.patientName}
                                </p>
                                <p className="clinic-item-sub">
                                  {slotTimeText ? `${slotTimeText} • ` : ''}
                                  {item.reason} • ~
                                  {typeof item.waitMinutes === 'number'
                                    ? item.waitMinutes
                                    : (index + 1) * queue.avgMinutesPerPatient}{' '}
                                  min wait
                                </p>
                              </div>
                            </div>

                            <div className="clinic-badge-group">
                              {item.type === 'Online' && (
                                <span
                                  className={
                                    hasArrived
                                      ? 'clinic-pill clinic-pill-teal'
                                      : 'clinic-pill clinic-pill-muted'
                                  }
                                >
                                  {hasArrived
                                    ? item.checkedInAt
                                      ? `Arrived at ${item.checkedInAt}`
                                      : 'Arrived'
                                    : 'Not arrived'}
                                </span>
                              )}
                              <span className="clinic-pill clinic-pill-muted">
                                {item.type}
                              </span>
                              <span className={getLanePillClass(item.lane)}>
                                {LANE_LABELS[item.lane] || item.lane}
                              </span>
                              <span
                                className={getPriorityPillClass(item.priority)}
                              >
                                {PRIORITY_LABELS[item.priority] || item.priority}
                              </span>
                              {item.status === 'booked' && (
                                <button
                                  type="button"
                                  className="clinic-btn-primary clinic-btn-sm"
                                  disabled={Boolean(checkingInTokenId)}
                                  onClick={() => handleClinicCheckIn(item.id)}
                                >
                                  {checkingInTokenId === item.id
                                    ? 'Checking in...'
                                    : 'Check in'}
                                </button>
                              )}
                              {item.appointmentId &&
                                confirmCancelWaitId !== item.appointmentId && (
                                  <button
                                    type="button"
                                    className="clinic-btn-outline clinic-btn-sm"
                                    disabled={Boolean(cancellingWaitId)}
                                    onClick={() =>
                                      setConfirmCancelWaitId(item.appointmentId)
                                    }
                                  >
                                    Cancel
                                  </button>
                                )}
                              {item.appointmentId &&
                                confirmCancelWaitId === item.appointmentId && (
                                  <>
                                    <button
                                      type="button"
                                      className="clinic-btn-outline clinic-btn-sm"
                                      disabled={
                                        cancellingWaitId === item.appointmentId
                                      }
                                      onClick={() => setConfirmCancelWaitId('')}
                                    >
                                      Keep
                                    </button>
                                    <button
                                      type="button"
                                      className="clinic-btn-danger clinic-btn-sm"
                                      disabled={
                                        cancellingWaitId === item.appointmentId
                                      }
                                      onClick={() =>
                                        handleCancelWaitingAppointment(
                                          item.appointmentId,
                                        )
                                      }
                                    >
                                      {cancellingWaitId === item.appointmentId
                                        ? 'Cancelling...'
                                        : 'Confirm'}
                                    </button>
                                  </>
                                )}
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </section>

                <section aria-label="Earlier today" className="clinic-card">
                  <div className="clinic-card-head">
                    <span className="clinic-eyebrow">
                      Earlier today · {queue.earlierToday.length}
                    </span>
                  </div>

                  {queue.earlierToday.length === 0 ? (
                    <p className="clinic-empty-text">
                      No finished visits yet today.
                    </p>
                  ) : (
                    <ul className="clinic-queue-list">
                      {queue.earlierToday.map((item) => (
                        <li key={item.id} className="clinic-queue-item">
                          <div className="clinic-queue-item-left">
                            <span className="clinic-token-chip">
                              {item.tokenCode}
                            </span>
                            <div>
                              <p className="clinic-item-name">
                                {item.patientName}
                              </p>
                              <p className="clinic-item-sub">
                                {item.reason} • {item.time}
                              </p>
                            </div>
                          </div>
                          <span className={getStatusPillClass(item.status)}>
                            {item.status}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>

              {/* Right rail: Counts, Walk-in form, Controls */}
              <div className="clinic-col-side">
                <section aria-label="Today counts" className="clinic-card">
                  <div className="clinic-card-head">
                    <h2 className="clinic-item-name">Today&apos;s counts</h2>
                  </div>

                  <div className="clinic-stats-grid clinic-stats-grid-4">
                    <div className="clinic-stat-tile">
                      <span className="clinic-stat-value">{completedCount}</span>
                      <span className="clinic-stat-label">Done</span>
                    </div>
                    <div className="clinic-stat-tile">
                      <span className="clinic-stat-value">{waitingCount}</span>
                      <span className="clinic-stat-label">Waiting</span>
                    </div>
                    <div className="clinic-stat-tile">
                      <span className="clinic-stat-value">
                        {queue.waitingList.filter((i) => i.status === 'waiting')
                          .length + (queue.currentPatient ? 1 : 0)}
                      </span>
                      <span className="clinic-stat-label">Arrivals</span>
                    </div>
                    <div className="clinic-stat-tile">
                      <span className="clinic-stat-value">
                        {openSlotsTodayCount === null ? '—' : openSlotsTodayCount}
                      </span>
                      <span className="clinic-stat-label">Open slots</span>
                    </div>
                  </div>

                  <div className="gauge-wrap" style={{ marginTop: '0.875rem' }}>
                    <svg
                      viewBox="0 0 120 72"
                      className="gauge-svg"
                      aria-hidden="true"
                    >
                      <path
                        d="M 10 60 A 50 50 0 0 1 110 60"
                        fill="none"
                        stroke="color-mix(in srgb, var(--color-ink) 12%, transparent)"
                        strokeWidth="12"
                        strokeLinecap="round"
                      />
                      <path
                        d="M 10 60 A 50 50 0 0 1 110 60"
                        fill="none"
                        stroke="var(--color-primary)"
                        strokeWidth="12"
                        strokeLinecap="round"
                        strokeDasharray={`${completedArc} ${arcLength}`}
                      />
                      {inConsultCount > 0 && (
                        <path
                          d="M 10 60 A 50 50 0 0 1 110 60"
                          fill="none"
                          stroke="var(--color-warning)"
                          strokeWidth="12"
                          strokeLinecap="round"
                          strokeDasharray={`${consultArc} ${arcLength}`}
                          strokeDashoffset={-completedArc}
                        />
                      )}
                    </svg>
                  </div>
                </section>

                <section
                  aria-label="Add a walk-in patient"
                  className="clinic-card"
                >
                  <div className="clinic-card-head">
                    <h2 className="clinic-item-name">Add walk-in</h2>
                  </div>

                  <form
                    className="clinic-form"
                    onSubmit={handleWalkInSubmit}
                    noValidate
                  >
                    <div className="clinic-field">
                      <label htmlFor="walkin-name" className="clinic-label">
                        Name
                      </label>
                      <input
                        id="walkin-name"
                        type="text"
                        className="clinic-input"
                        placeholder="Patient full name"
                        value={walkIn.name}
                        disabled={isIssuingWalkIn}
                        aria-invalid={Boolean(walkInErrors.name)}
                        onChange={(e) => {
                          setWalkIn((prev) => ({
                            ...prev,
                            name: e.target.value,
                          }))
                          if (walkInErrors.name) {
                            setWalkInErrors((prev) => ({ ...prev, name: '' }))
                          }
                        }}
                      />
                      {walkInErrors.name && (
                        <p className="clinic-field-error" role="alert">
                          {walkInErrors.name}
                        </p>
                      )}
                    </div>

                    <div className="clinic-field">
                      <label htmlFor="walkin-mobile" className="clinic-label">
                        Mobile
                      </label>
                      <input
                        id="walkin-mobile"
                        type="tel"
                        inputMode="tel"
                        className="clinic-input"
                        placeholder="9876543210"
                        value={walkIn.mobile}
                        disabled={isIssuingWalkIn}
                        aria-invalid={Boolean(walkInErrors.mobile)}
                        aria-describedby="walkin-mobile-help"
                        onChange={(e) => {
                          setWalkIn((prev) => ({
                            ...prev,
                            mobile: e.target.value,
                          }))
                          if (walkInErrors.mobile) {
                            setWalkInErrors((prev) => ({
                              ...prev,
                              mobile: '',
                            }))
                          }
                        }}
                      />
                      <p id="walkin-mobile-help" className="clinic-field-help">
                        Used for WhatsApp appointment and queue reminders.
                      </p>
                      {walkInErrors.mobile && (
                        <p className="clinic-field-error" role="alert">
                          {walkInErrors.mobile}
                        </p>
                      )}
                    </div>

                    <div className="clinic-field">
                      <label htmlFor="walkin-reason" className="clinic-label">
                        Reason (optional)
                      </label>
                      <input
                        id="walkin-reason"
                        type="text"
                        className="clinic-input"
                        placeholder="Fever, follow-up, report review..."
                        value={walkIn.reason}
                        disabled={isIssuingWalkIn}
                        aria-invalid={Boolean(walkInErrors.reason)}
                        onChange={(e) => {
                          setWalkIn((prev) => ({
                            ...prev,
                            reason: e.target.value,
                          }))
                          if (walkInErrors.reason) {
                            setWalkInErrors((prev) => ({
                              ...prev,
                              reason: '',
                            }))
                          }
                        }}
                      />
                      {walkInErrors.reason && (
                        <p className="clinic-field-error" role="alert">
                          {walkInErrors.reason}
                        </p>
                      )}
                    </div>

                    <div className="clinic-field">
                      <label htmlFor="walkin-age" className="clinic-label">
                        Age (optional)
                      </label>
                      <input
                        id="walkin-age"
                        type="number"
                        min="0"
                        max="120"
                        step="1"
                        className="clinic-input"
                        placeholder="e.g. 65"
                        value={walkIn.age}
                        disabled={isIssuingWalkIn}
                        aria-invalid={Boolean(walkInErrors.age)}
                        onChange={(e) => {
                          const nextAge = e.target.value
                          const numeric = Number(nextAge)
                          const isSenior =
                            /^\d+$/.test(nextAge.trim()) &&
                            numeric >= 60 &&
                            numeric <= 120
                          setWalkIn((prev) => ({
                            ...prev,
                            age: nextAge,
                            priority: isSenior ? 'senior' : prev.priority,
                          }))
                          if (walkInErrors.age) {
                            setWalkInErrors((prev) => ({ ...prev, age: '' }))
                          }
                        }}
                      />
                      {walkInErrors.age && (
                        <p className="clinic-field-error" role="alert">
                          {walkInErrors.age}
                        </p>
                      )}
                    </div>

                    <div className="clinic-field">
                      <div className="clinic-label-row">
                        <label
                          htmlFor="walkin-priority"
                          className="clinic-label"
                        >
                          Priority
                        </label>
                        {/^\d+$/.test(walkIn.age.trim()) &&
                          Number(walkIn.age) >= 60 &&
                          Number(walkIn.age) <= 120 && (
                            <span className="clinic-pill clinic-pill-amber">
                              Senior citizen
                            </span>
                          )}
                      </div>
                      <select
                        id="walkin-priority"
                        className="clinic-input"
                        value={walkIn.priority}
                        disabled={isIssuingWalkIn}
                        onChange={(e) =>
                          setWalkIn((prev) => ({
                            ...prev,
                            priority: e.target.value,
                          }))
                        }
                      >
                        <option value="normal">Normal</option>
                        <option value="senior">Senior</option>
                        <option value="emergency">Emergency</option>
                      </select>
                    </div>

                    <label
                      htmlFor="walkin-symptoms"
                      className="clinic-checkbox-row"
                    >
                      <input
                        id="walkin-symptoms"
                        type="checkbox"
                        className="clinic-checkbox"
                        checked={walkIn.hasInfectiousSymptoms}
                        disabled={isIssuingWalkIn}
                        onChange={(e) =>
                          setWalkIn((prev) => ({
                            ...prev,
                            hasInfectiousSymptoms: e.target.checked,
                          }))
                        }
                      />
                      <span>Fever, cough or cold symptoms</span>
                    </label>

                    <div className="clinic-field">
                      <label
                        htmlFor="walkin-consent"
                        className="clinic-checkbox-row"
                      >
                        <input
                          id="walkin-consent"
                          type="checkbox"
                          className="clinic-checkbox"
                          checked={walkIn.messagingConsent}
                          disabled={isIssuingWalkIn}
                          aria-invalid={Boolean(walkInErrors.messagingConsent)}
                          onChange={(e) => {
                            setWalkIn((prev) => ({
                              ...prev,
                              messagingConsent: e.target.checked,
                            }))
                            if (walkInErrors.messagingConsent) {
                              setWalkInErrors((prev) => ({
                                ...prev,
                                messagingConsent: '',
                              }))
                            }
                          }}
                        />
                        <span>Patient agrees to receive WhatsApp reminders</span>
                      </label>
                      {walkInErrors.messagingConsent && (
                        <p className="clinic-field-error" role="alert">
                          {walkInErrors.messagingConsent}
                        </p>
                      )}
                    </div>

                    <button
                      type="submit"
                      className="clinic-btn-primary clinic-full-btn"
                      disabled={!walkIn.messagingConsent || isIssuingWalkIn}
                    >
                      {isIssuingWalkIn ? 'Issuing...' : 'Give token'}
                    </button>

                    {walkInServerError && (
                      <p className="clinic-field-error" role="alert">
                        {walkInServerError}
                      </p>
                    )}

                    {walkInSuccess && (
                      <p
                        className="clinic-alert-banner is-success"
                        style={{ marginTop: 0 }}
                        role="status"
                        aria-live="polite"
                      >
                        {walkInSuccess}
                      </p>
                    )}
                  </form>
                </section>

                <section aria-label="Queue controls" className="clinic-card">
                  <div className="clinic-card-head">
                    <h2 className="clinic-item-name">Queue controls</h2>
                    {settingsSaved && (
                      <span className="clinic-meta-text" role="status">
                        {settingsSaved}
                      </span>
                    )}
                  </div>

                  <div className="clinic-control-list">
                    <div className="clinic-control-row">
                      <div>
                        <p className="clinic-control-title">Online booking</p>
                        <p className="clinic-control-desc">
                          Patients can take tokens online.
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={queue.onlineBookingEnabled}
                        aria-label="Toggle online booking"
                        className={`clinic-switch${
                          queue.onlineBookingEnabled ? ' is-on' : ''
                        }`}
                        disabled={isSavingSettings}
                        onClick={() =>
                          handleUpdateSettings(
                            {
                              onlineBookingEnabled: !queue.onlineBookingEnabled,
                            },
                            !queue.onlineBookingEnabled
                              ? 'Online booking enabled'
                              : 'Online booking paused',
                          )
                        }
                      >
                        <span className="clinic-switch-thumb" />
                      </button>
                    </div>

                    <div className="clinic-control-row">
                      <div>
                        <p className="clinic-control-title">Doctor on break</p>
                        <p className="clinic-control-desc">
                          Shows notice across screens.
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={queue.onBreak}
                        aria-label="Toggle doctor on a break"
                        className={`clinic-switch${queue.onBreak ? ' is-on' : ''}`}
                        disabled={isSavingSettings}
                        onClick={() =>
                          handleUpdateSettings(
                            { onBreak: !queue.onBreak },
                            !queue.onBreak ? 'Break enabled' : 'Break ended',
                          )
                        }
                      >
                        <span className="clinic-switch-thumb" />
                      </button>
                    </div>

                    <form
                      className="clinic-field"
                      onSubmit={(e) => {
                        e.preventDefault()
                        handleUpdateSettings(
                          { breakMessage: breakMessageDraft.trim() },
                          'Break message saved',
                        )
                      }}
                    >
                      <label htmlFor="break-message" className="clinic-label">
                        Break notice message
                      </label>
                      <div style={{ display: 'flex', gap: '0.5rem' }}>
                        <input
                          id="break-message"
                          type="text"
                          className="clinic-input"
                          value={breakMessageDraft}
                          disabled={isSavingSettings}
                          onChange={(e) => setBreakMessageDraft(e.target.value)}
                        />
                        <button
                          type="submit"
                          className="clinic-btn-outline"
                          disabled={isSavingSettings}
                        >
                          Save
                        </button>
                      </div>
                    </form>

                    {settingsError && (
                      <p className="clinic-field-error" role="alert">
                        {settingsError}
                      </p>
                    )}
                  </div>
                </section>
              </div>
            </div>
          )}

        {/* SLOTS TAB */}
        {activeTab === 'slots' && (
          <ClinicBookingSlots
            slots={slots}
            bookingsBySlotId={bookingsBySlotId}
            isLoading={isSlotsLoading}
            loadError={slotsError}
            onRetry={() => loadSlots({ silent: false })}
            onRefreshSlots={() =>
              Promise.all([
                loadSlots({ silent: true }),
                loadDashboard({ silent: true }),
                loadClinicAppointments(),
              ])
            }
            todayIso={todayIso}
            dayDates={dayDates}
          />
        )}

        {/* ALL PATIENTS TAB */}
        {activeTab === 'patients' &&
          !isDashboardLoading &&
          !dashboardError &&
          queue && (
            <section aria-label="All patients today" className="clinic-card">
              <div className="clinic-card-head clinic-table-head">
                <h2 className="clinic-item-name">All patients today</h2>

                <div className="clinic-table-tools">
                  <input
                    type="search"
                    className="clinic-search-input"
                    placeholder="Search patient or token..."
                    aria-label="Search patient or token"
                    value={patientSearch}
                    onChange={(e) => setPatientSearch(e.target.value)}
                  />

                  <select
                    aria-label="Filter patient status"
                    className="slots-nav-btn"
                    value={patientStatusFilter}
                    onChange={(e) => setPatientStatusFilter(e.target.value)}
                  >
                    <option value="All">All statuses</option>
                    <option value="In consultation">In consultation</option>
                    <option value="Waiting">Waiting</option>
                    <option value="Done">Done</option>
                    <option value="No-show">No-show</option>
                  </select>
                </div>
              </div>

              <div className="clinic-table-wrap">
                <table className="clinic-table">
                  <thead>
                    <tr>
                      <th>Token</th>
                      <th>Patient Name</th>
                      <th>Doctor</th>
                      <th>Time</th>
                      <th>Type</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {allPatientsRows.length === 0 ? (
                      <tr>
                        <td colSpan="6" className="clinic-empty-text">
                          No matching patients found.
                        </td>
                      </tr>
                    ) : (
                      allPatientsRows.map((row) => (
                        <tr key={row.id}>
                          <td>
                            <strong>{row.tokenCode}</strong>
                          </td>
                          <td>{row.patientName}</td>
                          <td>{row.doctor}</td>
                          <td>{row.time}</td>
                          <td>{row.type}</td>
                          <td>
                            <span className={getStatusPillClass(row.status)}>
                              {row.status}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        {showQrPanel && (
          <ClinicQrPanel
            clinicName={clinicTitle}
            onClose={() => setShowQrPanel(false)}
          />
        )}
      </div>
    </main>
  )
}
