import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { cancelAppointment, getAppointments } from '../api/appointments'
import { getPatients } from '../api/patients'
import { checkInToken, getMyToken } from '../api/tokens'
import PatientPicker from '../components/PatientPicker'
import usePolling from '../hooks/usePolling'
import '../styles/book.css'
import '../styles/patients.css'
import '../styles/myToken.css'
import {
  clearAuthSession,
  getAuthSession,
  handleUnauthorizedError,
} from '../utils/authApi'
import {
  CLINIC_TIME_ZONE,
  DEFAULT_CANCEL_CUTOFF_MINUTES,
  formatTimeIst,
  getCancelWindowInfo,
  getCheckInWindowState,
  getTodayIsoIst,
  isAppointmentMissed,
  parseSlotDateTimeIst,
  useMinuteTick,
} from '../utils/clinicTime'
import { addDaysIso, formatDayLabel, formatSlotRange } from '../utils/slots'

const MAX_UNTRUNCATED_AHEAD = 5
const VISIBLE_MIDDLE_DOTS_WHEN_LONG = 2
const ACTIVE_TOKEN_STATUSES = new Set([
  'booked',
  'waiting',
  'called',
  'in_consultation',
])

const TOKEN_STATUS_LABELS = {
  booked: 'Booked',
  waiting: 'Waiting',
  called: 'Called',
  in_consultation: 'In consultation',
  completed: 'Completed',
  cancelled: 'Cancelled',
  no_show: 'No-show',
  missed: 'Missed',
}

const TERMINAL_STATUS_MESSAGES = {
  completed: 'This visit is completed.',
  cancelled: 'This appointment was cancelled.',
  no_show: 'This appointment was marked as no-show.',
  missed: 'This appointment was missed.',
}

function formatFutureDayPhraseIst(slotDate, todayIso) {
  const normalized = String(slotDate || '').trim().slice(0, 10)
  if (!normalized) return 'on a later day'
  if (normalized === addDaysIso(todayIso, 1)) return 'tomorrow'
  const dt = parseSlotDateTimeIst(normalized, '12:00:00')
  if (!dt) return normalized
  return dt.toLocaleDateString('en-US', {
    timeZone: CLINIC_TIME_ZONE,
    weekday: 'long',
    day: 'numeric',
    month: 'short',
  })
}

function getTokenDisplayState({
  status,
  peopleAhead,
  slotDate,
  startTime,
  todayIso,
}) {
  const normalizedDate = String(slotDate || '').trim().slice(0, 10)
  const isFutureDay = Boolean(normalizedDate && normalizedDate > todayIso)

  if (status === 'completed' || status === 'cancelled' || status === 'no_show' || status === 'missed') {
    return {
      variant: 'neutral',
      badgeLabel: TOKEN_STATUS_LABELS[status] || status,
      message: TERMINAL_STATUS_MESSAGES[status] || 'This visit is no longer active.',
      subtitle: 'View past visits anytime in your History tab.',
      isFutureDay: false,
      showQueueDots: false,
    }
  }

  if (status === 'called' || status === 'in_consultation') {
    return {
      variant: 'teal',
      badgeLabel: status === 'called' ? 'Called' : 'In consultation',
      message: "It's your turn. Please go to the consultation room.",
      subtitle: "It's your turn. Please go to the consultation room.",
      isFutureDay: false,
      showQueueDots: true,
    }
  }

  if (isFutureDay) {
    const dayPhrase = formatFutureDayPhraseIst(normalizedDate, todayIso)
    const timeLabel = formatTimeIst(startTime)
    const message = timeLabel
      ? `Your appointment is ${dayPhrase} at ${timeLabel}.`
      : `Your appointment is ${dayPhrase}.`
    return {
      variant: 'teal',
      badgeLabel: 'Upcoming',
      message,
      subtitle: message,
      isFutureDay: true,
      showQueueDots: false,
    }
  }

  if (status === 'waiting') {
    if (peopleAhead <= 2) {
      return {
        variant: 'amber',
        badgeLabel: "You're next soon",
        message:
          'Your turn is coming up shortly. Please stay near the waiting area so you do not miss your call.',
        subtitle: 'Stay near the waiting area — your turn is coming up soon.',
        isFutureDay: false,
        showQueueDots: true,
      }
    }

    return {
      variant: 'teal',
      badgeLabel: "You're in the queue",
      message:
        "You're in the queue. Wait times are approximate and update as the queue moves.",
      subtitle: 'Track your live queue position and approximate wait below.',
      isFutureDay: false,
      showQueueDots: true,
    }
  }

  return {
    variant: 'teal',
    badgeLabel: 'Not checked in',
    message: 'Check in when you arrive.',
    subtitle: 'Check in when you arrive at the clinic.',
    isFutureDay: false,
    showQueueDots: true,
  }
}

function getHistoryBadgeClass(status) {
  if (status === 'completed') return 'my-token-history-badge is-completed'
  if (status === 'cancelled') return 'my-token-history-badge is-cancelled'
  return 'my-token-history-badge is-neutral'
}

function buildQueueDots(peopleAhead) {
  if (peopleAhead <= 0) {
    return { items: [{ type: 'you', key: 'you' }] }
  }

  if (peopleAhead <= MAX_UNTRUNCATED_AHEAD) {
    const items = [{ type: 'now', key: 'now' }]
    for (let i = 1; i < peopleAhead; i += 1) {
      items.push({ type: 'waiting', key: `wait-${i}` })
    }
    items.push({ type: 'you', key: 'you' })
    return { items }
  }

  const hiddenCount = peopleAhead - (VISIBLE_MIDDLE_DOTS_WHEN_LONG + 1)
  const items = [{ type: 'now', key: 'now' }]
  for (let i = 1; i <= VISIBLE_MIDDLE_DOTS_WHEN_LONG; i += 1) {
    items.push({ type: 'waiting', key: `wait-${i}` })
  }
  items.push({ type: 'more', count: hiddenCount, key: 'more' })
  items.push({ type: 'you', key: 'you' })
  return { items }
}

export default function MyTokenPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const session = getAuthSession()
  const nowMs = useMinuteTick(60000)
  const todayIso = useMemo(() => getTodayIsoIst(nowMs), [nowMs])

  const [viewTab, setViewTab] = useState('active')
  const [statusBanner, setStatusBanner] = useState(
    location.state?.justBooked ? 'Appointment booked!' : '',
  )
  const [tokenData, setTokenData] = useState(null)
  const [patients, setPatients] = useState([])
  const [allAppointments, setAllAppointments] = useState([])
  const [selectedPatientId, setSelectedPatientId] = useState(
    location.state?.selectedPatientId || '',
  )
  const selectedPatientIdRef = useRef(selectedPatientId)
  selectedPatientIdRef.current = selectedPatientId

  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  const [confirmCancel, setConfirmCancel] = useState(false)
  const [isCancelling, setIsCancelling] = useState(false)
  const [cancelError, setCancelError] = useState('')

  const [isCheckingIn, setIsCheckingIn] = useState(false)
  const [checkInError, setCheckInError] = useState('')
  const [confirmEarlyCheckIn, setConfirmEarlyCheckIn] = useState(false)
  const [checkedInSuccessText, setCheckedInSuccessText] = useState('')

  useEffect(() => {
    if (!statusBanner) return undefined
    const timer = setTimeout(() => setStatusBanner(''), 5000)
    return () => clearTimeout(timer)
  }, [statusBanner])

  const loadTokenState = useCallback(
    async ({
      silent = false,
      patientIdOverride = undefined,
      isCancelled = () => false,
    } = {}) => {
      if (!silent && !isCancelled()) {
        setIsLoading(true)
        setLoadError('')
      }

      const targetPatientId =
        patientIdOverride !== undefined
          ? patientIdOverride
          : selectedPatientIdRef.current

      try {
        const [myTokenRes, apptsRes, patientsRes] = await Promise.all([
          getMyToken(targetPatientId ? { patientId: targetPatientId } : {}),
          getAppointments(),
          getPatients(),
        ])

        if (isCancelled()) return

        setTokenData(myTokenRes)
        setAllAppointments(apptsRes)
        setPatients(patientsRes)
        setLoadError('')

        const activeNonMissed = apptsRes.filter(
          (appt) =>
            ACTIVE_TOKEN_STATUSES.has(appt.token_status || appt.status) &&
            !isAppointmentMissed(appt, Date.now()),
        )

        setSelectedPatientId((prev) => {
          const validIds = new Set(activeNonMissed.map((a) => a.patient_id))
          if (
            myTokenRes?.token?.patientId &&
            !isAppointmentMissed(myTokenRes.token, Date.now())
          ) {
            validIds.add(myTokenRes.token.patientId)
          }
          if (prev && validIds.has(prev)) return prev
          return (
            (myTokenRes?.token?.patientId &&
              validIds.has(myTokenRes.token.patientId) &&
              myTokenRes.token.patientId) ||
            activeNonMissed[0]?.patient_id ||
            ''
          )
        })
      } catch (error) {
        if (isCancelled()) return
        if (handleUnauthorizedError(error, navigate)) return
        if (!silent) {
          setLoadError(
            error.message || 'Could not load your queue token. Please try again.',
          )
        }
      } finally {
        if (!silent && !isCancelled()) {
          setIsLoading(false)
        }
      }
    },
    [navigate],
  )

  useEffect(() => {
    let cancelled = false
    loadTokenState({ silent: false, isCancelled: () => cancelled })
    return () => {
      cancelled = true
    }
  }, [loadTokenState])

  usePolling(
    useCallback(() => {
      loadTokenState({ silent: true })
    }, [loadTokenState]),
    10000,
    true,
  )

  // Fetch only the selected patient's live token without flashing the whole page.
  async function handleSelectPatient(patient) {
    const nextId = patient.id
    setSelectedPatientId(nextId)
    setConfirmCancel(false)
    setCancelError('')
    setCheckInError('')
    setConfirmEarlyCheckIn(false)
    setCheckedInSuccessText('')

    try {
      const nextToken = await getMyToken({ patientId: nextId })
      setTokenData(nextToken)
    } catch (error) {
      if (handleUnauthorizedError(error, navigate)) return
      setLoadError(error.message || 'Could not load token for this patient.')
    }
  }

  function handleLogout() {
    clearAuthSession()
    navigate('/login', { replace: true })
  }

  // Partition appointments dynamically in Asia/Kolkata (recomputed every minute).
  const activeAppointments = useMemo(
    () =>
      allAppointments.filter(
        (appt) =>
          ACTIVE_TOKEN_STATUSES.has(appt.token_status || appt.status) &&
          !isAppointmentMissed(appt, nowMs),
      ),
    [allAppointments, nowMs],
  )

  const historyAppointments = useMemo(() => {
    return allAppointments
      .map((appt) => {
        const missed = isAppointmentMissed(appt, nowMs)
        const displayStatus = missed
          ? 'missed'
          : appt.token_status || appt.status
        return { ...appt, displayStatus, isMissed: missed }
      })
      .filter((appt) => appt.isMissed || !ACTIVE_TOKEN_STATUSES.has(appt.displayStatus))
  }, [allAppointments, nowMs])

  const patientsWithActiveBookings = useMemo(() => {
    const activeIds = new Set(activeAppointments.map((a) => a.patient_id))
    return patients.filter((p) => activeIds.has(p.id))
  }, [patients, activeAppointments])

  const activeMatchingAppt = useMemo(() => {
    if (!selectedPatientId) return activeAppointments[0] || null
    return (
      activeAppointments.find((a) => a.patient_id === selectedPatientId) ||
      activeAppointments[0] ||
      null
    )
  }, [activeAppointments, selectedPatientId])

  const tokenMatchesSelection =
    Boolean(tokenData?.hasToken) &&
    !isAppointmentMissed(tokenData?.token, nowMs) &&
    (!activeMatchingAppt ||
      tokenData?.token?.patientId === activeMatchingAppt.patient_id)

  const currentStatus = tokenMatchesSelection
    ? tokenData.token?.status
    : activeMatchingAppt?.token_status || 'booked'
  const activeTokenId = tokenMatchesSelection
    ? tokenData.token?.id
    : activeMatchingAppt?.token_id || ''
  const yourToken = tokenMatchesSelection
    ? tokenData.yourToken
    : activeMatchingAppt?.token_code || '—'
  const apiNowServing =
    tokenMatchesSelection &&
    typeof tokenData?.nowServing === 'string' &&
    tokenData.nowServing.trim() !== '' &&
    tokenData.nowServing.trim() !== '—'
      ? tokenData.nowServing.trim()
      : ''
  const nowServing = apiNowServing || '—'
  const peopleAhead = tokenMatchesSelection ? tokenData.peopleAhead : 0
  const waitMinutes = tokenMatchesSelection
    ? tokenData.waitMinutes
    : activeMatchingAppt?.estimated_wait_minutes ?? null
  const activePatientName = tokenMatchesSelection
    ? tokenData.token?.patientName
    : activeMatchingAppt?.patient_name
  const activeSlotDate = tokenMatchesSelection
    ? tokenData.token?.slotDate
    : activeMatchingAppt?.slot_date
  const activeStartTime = tokenMatchesSelection
    ? tokenData.token?.startTime
    : activeMatchingAppt?.start_time
  const activeEndTime = tokenMatchesSelection
    ? tokenData.token?.endTime
    : activeMatchingAppt?.end_time
  const clinicName = tokenMatchesSelection
    ? tokenData.clinicName
    : activeMatchingAppt?.clinic_name || ''
  const cancelCutoffMinutes = tokenMatchesSelection
    ? tokenData.cancel_cutoff_minutes ?? DEFAULT_CANCEL_CUTOFF_MINUTES
    : activeMatchingAppt?.cancel_cutoff_minutes ?? DEFAULT_CANCEL_CUTOFF_MINUTES

  const cancelWindow = activeSlotDate && activeStartTime
    ? getCancelWindowInfo(activeSlotDate, activeStartTime, cancelCutoffMinutes, nowMs)
    : null

  const checkInWindow = activeSlotDate && activeStartTime && activeEndTime
    ? getCheckInWindowState(activeSlotDate, activeStartTime, activeEndTime, nowMs)
    : null

  const canCancel =
    Boolean(activeMatchingAppt) &&
    ['booked', 'checked_in'].includes(activeMatchingAppt.status)

  const canAttemptCheckIn =
    Boolean(activeTokenId) && currentStatus === 'booked'

  async function handleCancelAppointment() {
    if (!activeMatchingAppt?.id || isCancelling) return
    setIsCancelling(true)
    setCancelError('')

    try {
      await cancelAppointment(activeMatchingAppt.id)
      setConfirmCancel(false)
      setStatusBanner('Appointment cancelled.')
      await loadTokenState({ silent: false })
    } catch (error) {
      if (handleUnauthorizedError(error, navigate)) return
      setCancelError(
        error.message || 'Could not cancel this appointment. Please try again.',
      )
    } finally {
      setIsCancelling(false)
    }
  }

  async function performCheckIn() {
    if (!activeTokenId || isCheckingIn) return
    setIsCheckingIn(true)
    setCheckInError('')
    setConfirmEarlyCheckIn(false)

    try {
      const res = await checkInToken(activeTokenId)
      const timeLabel = formatTimeIst(
        res?.token?.checked_in_at || new Date().toISOString(),
      )
      setCheckedInSuccessText(`You're checked in at ${timeLabel}.`)
      setStatusBanner(`You're checked in at ${timeLabel}.`)
      await loadTokenState({ silent: true })
    } catch (error) {
      if (handleUnauthorizedError(error, navigate)) return
      setCheckInError(
        error.message || 'Could not check in right now. Please ask reception.',
      )
    } finally {
      setIsCheckingIn(false)
    }
  }

  function handleArrivedClick() {
    setCheckInError('')
    if (checkInWindow?.state === 'too_early') {
      setConfirmEarlyCheckIn(true)
      return
    }
    performCheckIn()
  }

  if (isLoading) {
    return (
      <main className="patients-page my-token-page">
        <div className="px-4 py-12 text-center">
          <p className="text-sm font-semibold text-ink/70" role="status">
            Loading your live token...
          </p>
        </div>
      </main>
    )
  }

  if (loadError) {
    return (
      <main className="patients-page my-token-page">
        <div className="mx-auto w-full max-w-md px-4 py-8">
          <section
            role="alert"
            className="rounded-2xl border border-danger/30 bg-white p-6 shadow-sm"
          >
            <div className="inline-flex items-center gap-2 rounded-full border border-danger/30 bg-danger/10 px-3 py-1 text-sm font-semibold text-danger">
              <span
                className="h-2 w-2 rounded-full bg-danger"
                aria-hidden="true"
              />
              <span>Error loading token</span>
            </div>
            <h1 className="mt-4 text-xl font-bold text-ink">
              Token details unavailable
            </h1>
            <p className="mt-2 text-sm text-ink/80">{loadError}</p>
            <button
              type="button"
              onClick={() => loadTokenState({ silent: false })}
              className="patients-btn-primary mt-4"
            >
              Retry
            </button>
          </section>
        </div>
      </main>
    )
  }

  const hasActive = Boolean(activeMatchingAppt) || tokenMatchesSelection
  const displayState = hasActive
    ? getTokenDisplayState({
        status: currentStatus,
        peopleAhead,
        slotDate: activeSlotDate,
        startTime: activeStartTime,
        todayIso,
      })
    : {
        variant: 'neutral',
        badgeLabel: 'No active token',
        message: 'Book an appointment to get your live queue token.',
        subtitle: 'Book an appointment or view your visit history.',
        isFutureDay: false,
        showQueueDots: false,
      }

  const { items: queueItems } = buildQueueDots(peopleAhead)
  const showNowServingMetric = displayState.isFutureDay
    ? Boolean(apiNowServing)
    : true
  const showApproxWaitMetric = !displayState.isFutureDay
  const showMetricsSection = showNowServingMetric || showApproxWaitMetric

  return (
    <main className="patients-page my-token-page">
      <header className="patients-header">
        <div className="patients-header-inner">
          <div className="patients-topbar">
            <div className="patients-brand-group">
              <Link to="/patients" className="patients-brand">
                LineUp
              </Link>
              {session?.user?.fullName && (
                <span className="hidden text-xs font-medium text-white/80 sm:inline">
                  • {session.user.fullName}
                </span>
              )}
            </div>

            <div className="patients-nav-actions">
              <Link to="/book" className="patients-header-link">
                Book
              </Link>
              <button
                type="button"
                className="patients-logout-btn"
                onClick={handleLogout}
              >
                Log out
              </button>
            </div>
          </div>

          <h1 className="patients-title">My Token</h1>
          <p className="patients-subtitle">{displayState.subtitle}</p>

          <div
            className="my-token-tabs"
            role="tablist"
            aria-label="Token view"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewTab === 'active'}
              onClick={() => setViewTab('active')}
              className={`my-token-tab${viewTab === 'active' ? ' is-active' : ''}`}
            >
              Active
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewTab === 'history'}
              onClick={() => setViewTab('history')}
              className={`my-token-tab${viewTab === 'history' ? ' is-active' : ''}`}
            >
              History ({historyAppointments.length})
            </button>
          </div>
        </div>
      </header>

      <div className="my-token-main">
        {statusBanner && (
          <div role="status" className="book-saved-banner">
            {statusBanner}
          </div>
        )}

        {viewTab === 'history' ? (
          <section
            aria-label="Appointment history"
            className="my-token-card"
          >
            <h2 className="text-base font-bold text-ink">Visit History</h2>
            {historyAppointments.length === 0 ? (
              <p className="mt-3 text-sm text-ink/70">
                No past or missed appointments yet.
              </p>
            ) : (
              <ul className="mt-4 flex flex-col gap-3">
                {historyAppointments.map((item) => (
                  <li key={item.id} className="my-token-history-item">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-ink">
                        {item.patient_name}{' '}
                        {item.token_code ? `· ${item.token_code}` : ''}
                      </p>
                      <p className="mt-0.5 text-xs text-ink/70">
                        {formatDayLabel(item.slot_date, todayIso)} ·{' '}
                        {formatSlotRange(item.start_time, item.end_time)}
                      </p>
                      {item.visit_reason && (
                        <p className="mt-0.5 text-xs text-ink/60">
                          {item.visit_reason}
                        </p>
                      )}
                      {TERMINAL_STATUS_MESSAGES[item.displayStatus] && (
                        <p className="mt-0.5 text-xs text-ink/65">
                          {TERMINAL_STATUS_MESSAGES[item.displayStatus]}
                        </p>
                      )}
                    </div>
                    <span className={getHistoryBadgeClass(item.displayStatus)}>
                      {TOKEN_STATUS_LABELS[item.displayStatus] ||
                        item.displayStatus}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : !hasActive ? (
          <section className="my-token-card text-center">
            <h2 className="text-xl font-bold text-ink">No active appointment</h2>
            <p className="mt-2 text-sm text-ink/75">
              Book an appointment to get your live queue token and wait-time
              updates.
            </p>
            <Link to="/book" className="patients-btn-primary mt-5">
              Book appointment
            </Link>
          </section>
        ) : (
          <>
            {tokenMatchesSelection && tokenData.onBreak && (
              <div role="status" className="my-token-break-card">
                Doctor on break — {tokenData.breakMessage || 'Back shortly.'}
              </div>
            )}

            {patientsWithActiveBookings.length > 1 && (
              <section
                aria-label="Switch active patient token"
                className="my-token-card"
              >
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink/60">
                  Active bookings
                </p>
                <div className="book-patient-row">
                  <PatientPicker
                    patients={patientsWithActiveBookings}
                    selectedPatientId={
                      activeMatchingAppt?.patient_id || selectedPatientId
                    }
                    onSelect={handleSelectPatient}
                  />
                </div>
              </section>
            )}

            <div className="my-token-grid">
              {/* Ticket Card */}
              <section
                aria-label="My token ticket"
                className="patients-ticket my-token-ticket-col"
              >
                <div className="my-token-ticket-top">
                  <p className="text-xs font-semibold uppercase tracking-wider text-ink/60">
                    Your Token
                  </p>
                  <p className="my-token-code">{yourToken}</p>
                  {(activePatientName || activeSlotDate) && (
                    <p className="mt-2 text-xs font-semibold text-ink/70">
                      {activePatientName}
                      {activeSlotDate
                        ? ` · ${formatDayLabel(activeSlotDate, todayIso)}`
                        : ''}
                      {activeStartTime
                        ? ` · ${formatSlotRange(activeStartTime, activeEndTime)}`
                        : ''}
                    </p>
                  )}
                  {clinicName && (
                    <p className="mt-0.5 text-xs text-ink/55">{clinicName}</p>
                  )}
                </div>

                <div className="patients-tear-line" aria-hidden="true">
                  <span className="patients-tear-notch patients-tear-notch-left" />
                  <div className="patients-tear-dashes" />
                  <span className="patients-tear-notch patients-tear-notch-right" />
                </div>

                {showMetricsSection && (
                  <div
                    className={`my-token-metrics${
                      showNowServingMetric && showApproxWaitMetric
                        ? ''
                        : ' is-single'
                    }`}
                  >
                    {showNowServingMetric && (
                      <div className="my-token-metric-cell">
                        <p className="text-xs font-medium text-ink/65">
                          Now serving
                        </p>
                        <p className="mt-1 text-2xl font-bold text-ink">
                          {nowServing}
                        </p>
                      </div>
                    )}
                    {showApproxWaitMetric && (
                      <div className="my-token-metric-cell">
                        <p className="text-xs font-medium text-ink/65">
                          Approx. wait
                        </p>
                        <p className="mt-1 text-2xl font-bold text-ink">
                          {typeof waitMinutes === 'number'
                            ? `~${waitMinutes} min`
                            : '—'}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* Arrival Check-in */}
                <div className="my-token-actions">
                  {currentStatus === 'waiting' && (
                    <div role="status" className="my-token-checked-in-pill">
                      {checkedInSuccessText ||
                        (tokenData?.token?.checkedInAt
                          ? `You're checked in at ${formatTimeIst(tokenData.token.checkedInAt)}.`
                          : "You're checked in.")}
                    </div>
                  )}

                  {canAttemptCheckIn && (
                    <>
                      {checkInWindow?.state === 'too_early' && (
                        <p className="text-xs font-semibold text-ink/70 text-center">
                          Check-in normally opens at {checkInWindow.opensAtLabel}{' '}
                          (30 min before slot).
                        </p>
                      )}
                      {checkInWindow?.state === 'too_late' && (
                        <p className="text-xs font-semibold text-danger text-center">
                          Slot ended at {checkInWindow.closesAtLabel}. Ask
                          reception if you arrived late.
                        </p>
                      )}
                      {checkInError && (
                        <p className="patients-alert-error" role="alert">
                          {checkInError}
                        </p>
                      )}

                      {confirmEarlyCheckIn ? (
                        <div
                          role="alert"
                          className="my-token-notice-box text-center"
                        >
                          <p className="text-xs font-bold text-ink">
                            Checking in early
                          </p>
                          <p className="mt-1 text-xs text-ink/75">
                            Your slot starts at{' '}
                            {formatTimeIst(activeStartTime)}. Check in now?
                          </p>
                          <div className="my-token-two-btn-grid mt-2">
                            <button
                              type="button"
                              className="patients-btn-outline"
                              disabled={isCheckingIn}
                              onClick={() => setConfirmEarlyCheckIn(false)}
                            >
                              Wait
                            </button>
                            <button
                              type="button"
                              className="patients-btn-primary patients-btn-sm"
                              disabled={isCheckingIn}
                              onClick={performCheckIn}
                            >
                              {isCheckingIn ? 'Checking in...' : 'Check in'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="patients-btn-primary w-full"
                          disabled={isCheckingIn}
                          onClick={handleArrivedClick}
                        >
                          {isCheckingIn ? 'Checking in...' : "I've arrived"}
                        </button>
                      )}
                    </>
                  )}

                  {/* Change time (disabled until atomic backend endpoint exists) */}
                  {/* TODO: needs backend — atomic reschedule endpoint using rescheduled_from_id */}
                  {canCancel && (
                    <button
                      type="button"
                      className="patients-btn-outline w-full"
                      disabled
                      title="Coming soon"
                    >
                      Change time · Coming soon
                    </button>
                  )}

                  {/* Cancel appointment with IST cutoff window rule */}
                  {canCancel && (
                    <>
                      {cancelWindow && (
                        <p className="text-center text-xs text-ink/65">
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
                        <div
                          className="flex flex-col gap-2 text-center"
                          role="alert"
                        >
                          <p className="text-xs font-semibold text-ink/80">
                            Cancel this appointment?
                          </p>
                          <div className="my-token-two-btn-grid">
                            <button
                              type="button"
                              className="patients-btn-outline"
                              disabled={isCancelling}
                              onClick={() => setConfirmCancel(false)}
                            >
                              Keep
                            </button>
                            <button
                              type="button"
                              className="patients-btn-danger"
                              disabled={isCancelling}
                              onClick={handleCancelAppointment}
                            >
                              {isCancelling ? 'Cancelling...' : 'Confirm cancel'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="patients-btn-danger-outline w-full"
                          disabled={Boolean(
                            cancelWindow && !cancelWindow.isOpen,
                          )}
                          title={
                            cancelWindow && !cancelWindow.isOpen
                              ? cancelWindow.closedMessage
                              : undefined
                          }
                          onClick={() => setConfirmCancel(true)}
                        >
                          Cancel appointment
                        </button>
                      )}
                    </>
                  )}
                </div>
              </section>

              {/* Right Column */}
              <div className="my-token-side">
                <section
                  aria-label="Queue progress"
                  className="my-token-card"
                >
                  <div className="my-token-card-head text-xs font-medium text-ink/70">
                    <span>Queue progress</span>
                    <span>
                      {displayState.isFutureDay
                        ? 'Upcoming'
                        : tokenMatchesSelection
                          ? `${peopleAhead} ${peopleAhead === 1 ? 'person' : 'people'} ahead`
                          : TOKEN_STATUS_LABELS[currentStatus] || currentStatus}
                    </span>
                  </div>

                  {displayState.isFutureDay ? (
                    <p className="mt-3 text-sm text-ink/75">
                      Queue starts on the day
                    </p>
                  ) : tokenMatchesSelection && displayState.showQueueDots ? (
                    <div className="my-token-queue-track">
                      <div
                        className="my-token-queue-line"
                        aria-hidden="true"
                      />

                      {queueItems.map((item) => {
                        if (item.type === 'now') {
                          return (
                            <div
                              key={item.key}
                              className="my-token-queue-node"
                            >
                              <span className="my-token-queue-dot">
                                <span className="my-token-queue-dot-inner" />
                              </span>
                              <span className="text-[11px] font-semibold text-primary">
                                {nowServing}
                              </span>
                            </div>
                          )
                        }

                        if (item.type === 'you') {
                          return (
                            <div
                              key={item.key}
                              className="my-token-queue-node"
                            >
                              <span className="my-token-queue-dot-you">
                                <span className="my-token-queue-dot-inner" />
                              </span>
                              <span className="my-token-queue-you-label">
                                You
                              </span>
                            </div>
                          )
                        }

                        if (item.type === 'more') {
                          return (
                            <div
                              key={item.key}
                              className="my-token-queue-node"
                            >
                              <span className="my-token-queue-more">
                                +{item.count} more
                              </span>
                              <span className="text-[11px] select-none">
                                &nbsp;
                              </span>
                            </div>
                          )
                        }

                        return (
                          <div
                            key={item.key}
                            className="my-token-queue-node"
                          >
                            <span className="flex h-6 w-6 items-center justify-center">
                              <span className="my-token-queue-dot-mid" />
                            </span>
                            <span className="text-[11px] select-none">
                              &nbsp;
                            </span>
                          </div>
                        )
                      })}
                    </div>
                  ) : (
                    <p className="mt-3 text-sm text-ink/70">
                      Refresh to load the latest queue position.
                    </p>
                  )}
                </section>

                <section
                  aria-label="Turn alert message"
                  className="my-token-card"
                >
                  <div className="my-token-card-head">
                    <span className="text-xs font-semibold uppercase tracking-wider text-ink/60">
                      Status message
                    </span>
                    <span
                      className={`my-token-status-badge is-${displayState.variant}`}
                    >
                      <span
                        className={`my-token-status-dot is-${displayState.variant}`}
                        aria-hidden="true"
                      />
                      <span>{displayState.badgeLabel}</span>
                    </span>
                  </div>
                  <p
                    className={`my-token-status-banner is-${displayState.variant}`}
                  >
                    {displayState.message}
                  </p>
                </section>
              </div>
            </div>
          </>
        )}
      </div>
    </main>
  )
}
