import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { cancelAppointment, getAppointments } from '../api/appointments'
import { getPatients } from '../api/patients'
import { checkInToken, getMyToken } from '../api/tokens'
import PatientPicker from '../components/PatientPicker'
import usePolling from '../hooks/usePolling'
import '../styles/book.css'
import '../styles/patients.css'
import {
  clearAuthSession,
  getAuthSession,
  handleUnauthorizedError,
} from '../utils/authApi'
import {
  DEFAULT_CANCEL_CUTOFF_MINUTES,
  formatTimeIst,
  getCancelWindowInfo,
  getCheckInWindowState,
  getTodayIsoIst,
  isAppointmentMissed,
  useMinuteTick,
} from '../utils/clinicTime'
import { formatDayLabel, formatSlotRange } from '../utils/slots'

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

function getHeaderState(peopleAhead, status) {
  if (status === 'in_consultation' || status === 'called') {
    return {
      bandClasses: 'bg-warning text-white',
      statusLabel: status === 'called' ? 'Called' : 'In consultation',
      headline: status === 'called' ? 'Please go in now' : 'With the doctor',
      subtext:
        'Your token has been called. Please proceed to the consultation room.',
      alertBadgeClasses: 'bg-warning/10 text-warning border-warning/30',
      alertDotClasses: 'bg-warning',
      alertTitle: status === 'called' ? 'Called' : 'In consultation',
      alertMessage:
        'Your token is up now. Please head straight to the clinic desk or consultation room.',
    }
  }

  if (peopleAhead <= 2) {
    return {
      bandClasses: 'bg-warning text-white',
      statusLabel: "You're next soon",
      headline: "You're next soon",
      subtext:
        peopleAhead === 0
          ? 'Please proceed to the consultation room.'
          : `${peopleAhead} ${peopleAhead === 1 ? 'turn' : 'turns'} away — stay near the waiting area.`,
      alertBadgeClasses: 'bg-warning/10 text-warning border-warning/30',
      alertDotClasses: 'bg-warning',
      alertTitle: "You're next soon",
      alertMessage:
        peopleAhead === 0
          ? 'Your token is up now. Please head straight to the clinic desk or consultation room.'
          : 'Your turn is coming up shortly. Please stay near the waiting area so you do not miss your call.',
    }
  }

  return {
    bandClasses: 'bg-primary text-white',
    statusLabel: 'Waiting',
    headline: `You're ${peopleAhead} turns away`,
    subtext: 'You can wait comfortably until your turn gets closer.',
    alertBadgeClasses: 'bg-primary/10 text-primary border-primary/30',
    alertDotClasses: 'bg-primary',
    alertTitle: 'Waiting',
    alertMessage:
      'Wait times are approximate and update as the queue moves.',
  }
}

function getHistoryBadgeClass(status) {
  if (status === 'completed') return 'bg-primary/10 text-primary border-primary/25'
  if (status === 'missed' || status === 'no_show') {
    return 'bg-warning/10 text-warning border-warning/30'
  }
  return 'bg-danger/10 text-danger border-danger/25'
}

function buildQueueDots(peopleAhead) {
  if (peopleAhead === 0) {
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
  const nowServing = tokenMatchesSelection ? tokenData.nowServing || '—' : '—'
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
      <main className="min-h-screen bg-background px-4 py-12 text-ink">
        <div className="mx-auto w-full max-w-md text-center">
          <p className="text-sm font-semibold text-ink/70" role="status">
            Loading your live token...
          </p>
        </div>
      </main>
    )
  }

  if (loadError) {
    return (
      <main className="min-h-screen bg-background px-4 py-8 text-ink">
        <div className="mx-auto w-full max-w-md">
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
              className="mt-4 cursor-pointer rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white transition hover:brightness-95"
            >
              Retry
            </button>
          </section>
        </div>
      </main>
    )
  }

  const hasActive = Boolean(activeMatchingAppt) || tokenMatchesSelection
  const header = hasActive
    ? getHeaderState(peopleAhead, currentStatus)
    : {
        bandClasses: 'bg-primary text-white',
        statusLabel: 'No active token',
        headline: 'My Token',
        subtext: 'Book an appointment or view your visit history.',
        alertBadgeClasses: 'bg-primary/10 text-primary border-primary/30',
        alertDotClasses: 'bg-primary',
        alertTitle: 'Idle',
        alertMessage: '',
      }
  const { items: queueItems } = buildQueueDots(peopleAhead)

  return (
    <main className="min-h-screen bg-background pb-10 text-ink md:pb-14">
      <header
        className={`${header.bandClasses} px-4 pt-6 pb-20 transition-colors md:px-8 md:pt-8 md:pb-24`}
      >
        <div className="mx-auto w-full max-w-md md:max-w-xl lg:max-w-4xl">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="text-lg font-bold tracking-tight">LineUp</span>
              {session?.user?.fullName && (
                <span className="hidden text-xs font-medium text-white/80 sm:inline">
                  • {session.user.fullName}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Link
                to="/book"
                className="rounded-full border border-white/25 bg-white/10 px-3 py-1 text-xs font-semibold text-white transition hover:bg-white/20"
              >
                Book
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="cursor-pointer rounded-full border border-white/25 bg-white/10 px-3 py-1 text-xs font-semibold text-white transition hover:bg-white/20"
              >
                Log out
              </button>
            </div>
          </div>

          <h1 className="mt-5 text-2xl font-extrabold tracking-tight sm:text-3xl">
            {header.headline}
          </h1>
          <p className="mt-1.5 text-sm text-white/90">{header.subtext}</p>

          <div
            className="mt-4 inline-flex gap-1 rounded-xl bg-white/15 p-1"
            role="tablist"
            aria-label="Token view"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewTab === 'active'}
              onClick={() => setViewTab('active')}
              className={`cursor-pointer rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                viewTab === 'active'
                  ? 'bg-white text-primary'
                  : 'text-white/90 hover:bg-white/10'
              }`}
            >
              Active
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewTab === 'history'}
              onClick={() => setViewTab('history')}
              className={`cursor-pointer rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                viewTab === 'history'
                  ? 'bg-white text-primary'
                  : 'text-white/90 hover:bg-white/10'
              }`}
            >
              History ({historyAppointments.length})
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto -mt-12 flex w-full max-w-md flex-col gap-4 px-4 md:-mt-14 md:max-w-xl md:gap-5 md:px-8 lg:max-w-4xl">
        {statusBanner && (
          <div role="status" className="book-saved-banner">
            {statusBanner}
          </div>
        )}

        {viewTab === 'history' ? (
          <section
            aria-label="Appointment history"
            className="rounded-2xl bg-white p-5 shadow-md ring-1 ring-ink/5 md:p-6"
          >
            <h2 className="text-base font-bold text-ink">Visit History</h2>
            {historyAppointments.length === 0 ? (
              <p className="mt-3 text-sm text-ink/70">
                No past or missed appointments yet.
              </p>
            ) : (
              <ul className="mt-4 flex flex-col gap-3">
                {historyAppointments.map((item) => (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ink/10 bg-background p-3.5"
                  >
                    <div>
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
                    </div>
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${getHistoryBadgeClass(
                        item.displayStatus,
                      )}`}
                    >
                      {TOKEN_STATUS_LABELS[item.displayStatus] ||
                        item.displayStatus}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : !hasActive ? (
          <section className="rounded-2xl bg-white p-6 text-center shadow-md ring-1 ring-ink/5">
            <h2 className="text-xl font-bold text-ink">No active appointment</h2>
            <p className="mt-2 text-sm text-ink/75">
              Book an appointment to get your live queue token and wait-time
              updates.
            </p>
            <Link
              to="/book"
              className="mt-5 inline-flex items-center justify-center rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white transition hover:brightness-95"
            >
              Book appointment
            </Link>
          </section>
        ) : (
          <>
            {tokenMatchesSelection && tokenData.onBreak && (
              <div
                role="status"
                className="rounded-2xl border border-warning/35 bg-white px-4 py-3 text-sm font-semibold text-warning shadow-sm"
              >
                Doctor on break — {tokenData.breakMessage || 'Back shortly.'}
              </div>
            )}

            {patientsWithActiveBookings.length > 1 && (
              <section
                aria-label="Switch active patient token"
                className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-ink/5"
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

            <div className="flex flex-col gap-4 md:gap-6 lg:grid lg:grid-cols-12 lg:items-start lg:gap-6">
              {/* Ticket Card */}
              <section
                aria-label="My token ticket"
                className="overflow-hidden rounded-2xl bg-white shadow-md ring-1 ring-ink/5 lg:col-span-5"
              >
                <div className="px-6 pt-6 pb-5 text-center md:pt-7 md:pb-6">
                  <p className="text-xs font-semibold uppercase tracking-wider text-ink/60">
                    Your Token
                  </p>
                  <p
                    className={`mt-2 text-5xl font-extrabold tracking-tight ${
                      tokenMatchesSelection && peopleAhead <= 2
                        ? 'text-warning'
                        : 'text-primary'
                    }`}
                  >
                    {yourToken}
                  </p>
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

                <div className="relative flex items-center" aria-hidden="true">
                  <span className="-ml-3 h-6 w-6 shrink-0 rounded-full bg-background shadow-inner" />
                  <div className="w-full border-t-2 border-dashed border-ink/15" />
                  <span className="-mr-3 h-6 w-6 shrink-0 rounded-full bg-background shadow-inner" />
                </div>

                <div className="grid grid-cols-2 divide-x divide-ink/10 px-4 py-5 text-center md:py-6">
                  <div className="px-2">
                    <p className="text-xs font-medium text-ink/65">
                      Now serving
                    </p>
                    <p className="mt-1 text-2xl font-bold text-ink">
                      {nowServing}
                    </p>
                  </div>
                  <div className="px-2">
                    <p className="text-xs font-medium text-ink/65">
                      Approx. wait
                    </p>
                    <p className="mt-1 text-2xl font-bold text-ink">
                      {typeof waitMinutes === 'number'
                        ? `~${waitMinutes} min`
                        : '—'}
                    </p>
                  </div>
                </div>

                {/* Arrival Check-in */}
                <div className="border-t border-ink/10 px-5 py-4 flex flex-col gap-3">
                  {currentStatus === 'waiting' && (
                    <div
                      role="status"
                      className="rounded-xl border border-primary/25 bg-primary/10 px-3 py-2 text-center text-xs font-semibold text-primary"
                    >
                      {checkedInSuccessText ||
                        (tokenData?.token?.checkedInAt
                          ? `You're checked in at ${formatTimeIst(tokenData.token.checkedInAt)}.`
                          : "You're checked in.")}
                    </div>
                  )}

                  {canAttemptCheckIn && (
                    <>
                      {checkInWindow?.state === 'too_early' && (
                        <p className="text-xs text-warning font-semibold text-center">
                          Check-in normally opens at {checkInWindow.opensAtLabel}{' '}
                          (30 min before slot).
                        </p>
                      )}
                      {checkInWindow?.state === 'too_late' && (
                        <p className="text-xs text-danger font-semibold text-center">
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
                          className="rounded-xl border border-warning/35 bg-warning/10 p-3 text-center"
                        >
                          <p className="text-xs font-bold text-warning">
                            Checking in early
                          </p>
                          <p className="mt-1 text-xs text-ink/75">
                            Your slot starts at{' '}
                            {formatTimeIst(activeStartTime)}. Check in now?
                          </p>
                          <div className="mt-2 grid grid-cols-2 gap-2">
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
                          <div className="grid grid-cols-2 gap-2">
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
              <div className="flex flex-col gap-4 md:gap-6 lg:col-span-7">
                <section
                  aria-label="Queue progress"
                  className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-ink/5 md:p-6"
                >
                  <div className="flex items-center justify-between text-xs font-medium text-ink/70">
                    <span>Queue progress</span>
                    <span>
                      {tokenMatchesSelection
                        ? `${peopleAhead} ${peopleAhead === 1 ? 'person' : 'people'} ahead`
                        : TOKEN_STATUS_LABELS[currentStatus] || currentStatus}
                    </span>
                  </div>

                  {tokenMatchesSelection ? (
                    <div className="relative mt-5 flex items-center justify-between gap-2 px-1">
                      <div
                        className="absolute right-4 left-4 top-3 h-0.5 bg-ink/15"
                        aria-hidden="true"
                      />

                      {queueItems.map((item) => {
                        if (item.type === 'now') {
                          return (
                            <div
                              key={item.key}
                              className="relative z-10 flex flex-col items-center gap-1.5"
                            >
                              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary ring-4 ring-white">
                                <span className="h-2 w-2 rounded-full bg-white" />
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
                              className="relative z-10 flex flex-col items-center gap-1.5"
                            >
                              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-warning ring-4 ring-white">
                                <span className="h-2 w-2 rounded-full bg-white" />
                              </span>
                              <span className="rounded-full bg-warning/10 px-2 py-0.5 text-[11px] font-bold text-warning">
                                You
                              </span>
                            </div>
                          )
                        }

                        if (item.type === 'more') {
                          return (
                            <div
                              key={item.key}
                              className="relative z-10 flex flex-col items-center gap-1.5"
                            >
                              <span className="rounded-full border border-ink/15 bg-background px-2 py-0.5 text-[11px] font-semibold text-ink/75 ring-2 ring-white">
                                +{item.count} more
                              </span>
                              <span className="text-[11px] text-transparent select-none">
                                &nbsp;
                              </span>
                            </div>
                          )
                        }

                        return (
                          <div
                            key={item.key}
                            className="relative z-10 flex flex-col items-center gap-1.5"
                          >
                            <span className="flex h-6 w-6 items-center justify-center">
                              <span className="h-3 w-3 rounded-full bg-primary/35 ring-4 ring-white" />
                            </span>
                            <span className="text-[11px] text-transparent select-none">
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
                  className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-ink/5 md:p-6"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-ink/60">
                      Status message
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${header.alertBadgeClasses}`}
                    >
                      <span
                        className={`h-2 w-2 rounded-full ${header.alertDotClasses}`}
                        aria-hidden="true"
                      />
                      <span>{header.alertTitle}</span>
                    </span>
                  </div>
                  <p className="mt-2.5 text-sm leading-relaxed text-ink/85">
                    {header.alertMessage}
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
