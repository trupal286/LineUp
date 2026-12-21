import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { cancelAppointment, getAppointments } from '../api/appointments'
import { getPatients } from '../api/patients'
import { getMyToken } from '../api/tokens'
import PatientPicker from '../components/PatientPicker'
import usePolling from '../hooks/usePolling'
import '../styles/book.css'
import '../styles/patients.css'
import {
  clearAuthSession,
  getAuthSession,
  handleUnauthorizedError,
} from '../utils/authApi'
import { formatDayLabel, formatSlotRange, getTodayIsoDate } from '../utils/slots'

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
}

function getHeaderState(peopleAhead, hasLivePosition, status) {
  if (!hasLivePosition) {
    return {
      bandClasses: 'bg-primary text-white',
      statusLabel: TOKEN_STATUS_LABELS[status] || 'Booked',
      headline: 'Appointment active',
      subtext: 'Live queue position is unavailable for this booking.',
      alertBadgeClasses: 'bg-primary/10 text-primary border-primary/30',
      alertDotClasses: 'bg-primary',
      alertTitle: TOKEN_STATUS_LABELS[status] || 'Booked',
      alertMessage:
        'Check in at the clinic desk when you arrive. Live position tracking is shown for your primary active token.',
    }
  }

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
      'You will receive an alert when your turn is approaching. Wait times are approximate and update as the queue moves.',
  }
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
  const todayIso = useMemo(() => getTodayIsoDate(), [])

  const [bookedBanner, setBookedBanner] = useState(
    location.state?.justBooked ? 'Appointment booked!' : '',
  )
  const [tokenData, setTokenData] = useState(null)
  const [patients, setPatients] = useState([])
  const [activeAppointments, setActiveAppointments] = useState([])
  const [selectedPatientId, setSelectedPatientId] = useState(
    location.state?.selectedPatientId || '',
  )
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  const [confirmCancel, setConfirmCancel] = useState(false)
  const [isCancelling, setIsCancelling] = useState(false)
  const [cancelError, setCancelError] = useState('')

  useEffect(() => {
    if (!bookedBanner) return undefined
    const timer = setTimeout(() => setBookedBanner(''), 5000)
    return () => clearTimeout(timer)
  }, [bookedBanner])

  const loadTokenState = useCallback(
    async ({ silent = false, isCancelled = () => false } = {}) => {
      if (!silent && !isCancelled()) {
        setIsLoading(true)
        setLoadError('')
      }

      try {
        const [myTokenRes, apptsRes, patientsRes] = await Promise.all([
          getMyToken(),
          getAppointments(),
          getPatients(),
        ])

        if (isCancelled()) return

        const activeAppts = apptsRes.filter((appt) =>
          ACTIVE_TOKEN_STATUSES.has(appt.token_status || appt.status),
        )

        setTokenData(myTokenRes)
        setActiveAppointments(activeAppts)
        setPatients(patientsRes)
        setLoadError('')

        setSelectedPatientId((prev) => {
          const validIds = new Set(activeAppts.map((a) => a.patient_id))
          if (myTokenRes?.token?.patientId) {
            validIds.add(myTokenRes.token.patientId)
          }
          if (prev && validIds.has(prev)) return prev
          return (
            myTokenRes?.token?.patientId || activeAppts[0]?.patient_id || ''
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

  useEffect(() => {
    setConfirmCancel(false)
    setCancelError('')
  }, [selectedPatientId])

  function handleLogout() {
    clearAuthSession()
    navigate('/login', { replace: true })
  }

  const patientsWithActiveBookings = useMemo(() => {
    const activeIds = new Set(activeAppointments.map((a) => a.patient_id))
    if (tokenData?.token?.patientId) {
      activeIds.add(tokenData.token.patientId)
    }
    return patients.filter((p) => activeIds.has(p.id))
  }, [patients, activeAppointments, tokenData])

  // TODO: needs backend — GET /api/tokens/my?patientId=<uuid> for live position of other family members.
  const isPrimarySelected =
    Boolean(tokenData?.hasToken) &&
    (!selectedPatientId || tokenData?.token?.patientId === selectedPatientId)

  const selectedSecondaryAppt = useMemo(() => {
    if (isPrimarySelected || !selectedPatientId) return null
    return (
      activeAppointments.find((a) => a.patient_id === selectedPatientId) || null
    )
  }, [isPrimarySelected, selectedPatientId, activeAppointments])

  const cancellableAppointment = useMemo(() => {
    if (!isPrimarySelected) return selectedSecondaryAppt
    if (!tokenData?.token) return null
    return (
      activeAppointments.find(
        (a) =>
          a.token_id === tokenData.token.id ||
          a.patient_id === tokenData.token.patientId,
      ) || null
    )
  }, [isPrimarySelected, selectedSecondaryAppt, tokenData, activeAppointments])

  const canCancel =
    Boolean(cancellableAppointment) &&
    ['booked', 'checked_in'].includes(cancellableAppointment.status)

  async function handleCancelAppointment() {
    if (!cancellableAppointment?.id || isCancelling) return
    setIsCancelling(true)
    setCancelError('')

    try {
      await cancelAppointment(cancellableAppointment.id)
      setConfirmCancel(false)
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

  const hasAnyActive =
    Boolean(tokenData?.hasToken) || activeAppointments.length > 0

  if (!hasAnyActive) {
    return (
      <main className="min-h-screen bg-background text-ink">
        <header className="bg-primary px-4 pt-6 pb-20 text-white md:px-8 md:pt-8 md:pb-24">
          <div className="mx-auto w-full max-w-md md:max-w-xl lg:max-w-4xl">
            <div className="flex items-center justify-between gap-2">
              <span className="text-lg font-bold tracking-tight">LineUp</span>
              <div className="flex items-center gap-2">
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
              My Token
            </h1>
          </div>
        </header>

        <div className="mx-auto -mt-12 w-full max-w-md px-4">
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
        </div>
      </main>
    )
  }

  const hasLivePosition = isPrimarySelected && Boolean(tokenData?.hasToken)
  const yourToken = hasLivePosition
    ? tokenData.yourToken
    : selectedSecondaryAppt?.token_code || '—'
  const nowServing = hasLivePosition ? tokenData.nowServing || '—' : '—'
  const peopleAhead = hasLivePosition ? tokenData.peopleAhead : 0
  const waitMinutes = hasLivePosition
    ? tokenData.waitMinutes
    : selectedSecondaryAppt?.estimated_wait_minutes ?? null
  const currentStatus = hasLivePosition
    ? tokenData.token?.status
    : selectedSecondaryAppt?.token_status || 'booked'
  const activePatientName = hasLivePosition
    ? tokenData.token?.patientName
    : selectedSecondaryAppt?.patient_name
  const activeSlotDate = hasLivePosition
    ? tokenData.token?.slotDate
    : selectedSecondaryAppt?.slot_date
  const activeStartTime = hasLivePosition
    ? tokenData.token?.startTime
    : selectedSecondaryAppt?.start_time
  const activeEndTime = hasLivePosition
    ? tokenData.token?.endTime
    : selectedSecondaryAppt?.end_time
  const clinicName = hasLivePosition
    ? tokenData.clinicName
    : selectedSecondaryAppt?.clinic_name || ''

  const header = getHeaderState(peopleAhead, hasLivePosition, currentStatus)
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
              <span
                role="status"
                className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-white backdrop-blur-xs"
              >
                <span
                  className="h-2 w-2 rounded-full bg-white"
                  aria-hidden="true"
                />
                <span>{header.statusLabel}</span>
              </span>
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
        </div>
      </header>

      <div className="mx-auto -mt-12 flex w-full max-w-md flex-col gap-4 px-4 md:-mt-14 md:max-w-xl md:gap-5 md:px-8 lg:max-w-4xl">
        {bookedBanner && (
          <div role="status" className="book-saved-banner">
            {bookedBanner}
          </div>
        )}

        {hasLivePosition && tokenData.onBreak && (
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
                selectedPatientId={selectedPatientId}
                onSelect={(patient) => setSelectedPatientId(patient.id)}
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
                  hasLivePosition && peopleAhead <= 2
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
                <p className="text-xs font-medium text-ink/65">Now serving</p>
                <p className="mt-1 text-2xl font-bold text-ink">{nowServing}</p>
              </div>
              <div className="px-2">
                <p className="text-xs font-medium text-ink/65">Approx. wait</p>
                <p className="mt-1 text-2xl font-bold text-ink">
                  {typeof waitMinutes === 'number' ? `~${waitMinutes} min` : '—'}
                </p>
              </div>
            </div>

            {canCancel && (
              <div className="border-t border-ink/10 px-5 py-4">
                {cancelError && (
                  <p className="patients-alert-error mb-3" role="alert">
                    {cancelError}
                  </p>
                )}

                {confirmCancel ? (
                  <div className="flex flex-col gap-2 text-center" role="alert">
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
                    onClick={() => setConfirmCancel(true)}
                  >
                    Cancel appointment
                  </button>
                )}
              </div>
            )}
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
                  {hasLivePosition
                    ? `${peopleAhead} ${peopleAhead === 1 ? 'person' : 'people'} ahead`
                    : TOKEN_STATUS_LABELS[currentStatus] || currentStatus}
                </span>
              </div>

              {hasLivePosition ? (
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
                  Live queue position is only returned for your primary active
                  token right now.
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
      </div>
    </main>
  )
}
