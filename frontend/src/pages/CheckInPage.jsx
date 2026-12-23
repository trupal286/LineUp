import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { getAppointments } from '../api/appointments'
import { checkInToken, getMyToken } from '../api/tokens'
import {
  clearAuthSession,
  handleUnauthorizedError,
} from '../utils/authApi'
import {
  formatTimeIst,
  getCheckInWindowState,
  getTodayIsoIst,
  isAppointmentMissed,
  useMinuteTick,
} from '../utils/clinicTime'
import { formatDayLabel, formatSlotRange } from '../utils/slots'

/**
 * Protected patient QR check-in page (/check-in).
 *
 * TODO: needs backend — a static QR code pointing to /check-in cannot prove the patient
 * is physically at the clinic. Staff-confirmed check-in is the reliable one.
 */
export default function CheckInPage() {
  const navigate = useNavigate()
  const nowMs = useMinuteTick(60000)
  const todayIso = useMemo(() => getTodayIsoIst(nowMs), [nowMs])

  const [appointments, setAppointments] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [checkingInTokenId, setCheckingInTokenId] = useState('')
  const [confirmEarlyTokenId, setConfirmEarlyTokenId] = useState('')
  const [actionError, setActionError] = useState('')
  const [checkedInInfo, setCheckedInInfo] = useState(null)

  const loadCurrentAppointment = useCallback(
    async (isCancelled = () => false) => {
      setIsLoading(true)
      setLoadError('')
      setActionError('')

      try {
        const [appts, myToken] = await Promise.all([
          getAppointments(),
          getMyToken(),
        ])
        if (isCancelled()) return

        const active = appts.filter(
          (a) =>
            ['booked', 'checked_in'].includes(a.status) &&
            ['booked', 'waiting', 'called', 'in_consultation'].includes(
              a.token_status || a.status,
            ),
        )

        setAppointments(active)

        if (myToken?.token?.checkedInAt && myToken.token.status === 'waiting') {
          setCheckedInInfo({
            tokenCode: myToken.token.tokenCode,
            patientName: myToken.token.patientName,
            time: formatTimeIst(myToken.token.checkedInAt),
          })
        }
      } catch (error) {
        if (isCancelled()) return
        if (handleUnauthorizedError(error, navigate)) return
        setLoadError(
          error.message || 'Could not load your appointment. Please try again.',
        )
      } finally {
        if (!isCancelled()) {
          setIsLoading(false)
        }
      }
    },
    [navigate],
  )

  useEffect(() => {
    let cancelled = false
    loadCurrentAppointment(() => cancelled)
    return () => {
      cancelled = true
    }
  }, [loadCurrentAppointment])

  const currentAppts = useMemo(() => {
    return appointments
      .filter((a) => !isAppointmentMissed(a, nowMs))
      .sort((a, b) => {
        const dateCmp = String(a.slot_date || '').localeCompare(
          String(b.slot_date || ''),
        )
        if (dateCmp !== 0) return dateCmp
        return String(a.start_time || '').localeCompare(
          String(b.start_time || ''),
        )
      })
  }, [appointments, nowMs])

  const primaryAppt =
    currentAppts.find((a) => a.slot_date === todayIso) ||
    currentAppts[0] ||
    null

  async function performCheckIn(appt) {
    if (!appt?.token_id || checkingInTokenId) return
    setCheckingInTokenId(appt.token_id)
    setActionError('')
    setConfirmEarlyTokenId('')

    try {
      const res = await checkInToken(appt.token_id)
      const checkedAt = res?.token?.checked_in_at || new Date().toISOString()
      setCheckedInInfo({
        tokenCode: appt.token_code || res?.token?.token_code || '',
        patientName: appt.patient_name || '',
        time: formatTimeIst(checkedAt),
      })
      await loadCurrentAppointment()
    } catch (error) {
      if (handleUnauthorizedError(error, navigate)) return
      setActionError(
        error.message || 'Could not check in right now. Please ask reception.',
      )
    } finally {
      setCheckingInTokenId('')
    }
  }

  function handleCheckInClick(appt, windowInfo) {
    setActionError('')
    if (windowInfo.state === 'too_early') {
      setConfirmEarlyTokenId(appt.token_id)
      return
    }
    performCheckIn(appt)
  }

  function handleLogout() {
    clearAuthSession()
    navigate('/login?next=%2Fcheck-in', { replace: true })
  }

  const windowInfo = primaryAppt
    ? getCheckInWindowState(
        primaryAppt.slot_date,
        primaryAppt.start_time,
        primaryAppt.end_time,
        nowMs,
      )
    : null

  const alreadyCheckedIn =
    primaryAppt &&
    ['waiting', 'called', 'in_consultation'].includes(
      primaryAppt.token_status,
    )

  return (
    <main className="min-h-screen bg-background text-ink pb-10">
      <header className="bg-primary px-4 pt-6 pb-20 text-white md:px-8">
        <div className="mx-auto w-full max-w-md">
          <div className="flex items-center justify-between gap-2">
            <span className="text-lg font-bold tracking-tight">LineUp</span>
            <div className="flex items-center gap-2">
              <Link
                to="/my-token"
                className="rounded-full border border-white/25 bg-white/10 px-3 py-1 text-xs font-semibold text-white transition hover:bg-white/20"
              >
                My Token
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
          <h1 className="mt-5 text-2xl font-extrabold tracking-tight">
            Clinic Check-in
          </h1>
          <p className="mt-1 text-sm text-white/90">
            Confirm your arrival to join the waiting queue.
          </p>
        </div>
      </header>

      <div className="mx-auto -mt-12 w-full max-w-md px-4">
        <section className="rounded-2xl bg-white p-6 shadow-md ring-1 ring-ink/5">
          {isLoading ? (
            <p className="text-center text-sm font-medium text-ink/70" role="status">
              Checking your appointment...
            </p>
          ) : loadError ? (
            <div className="text-center" role="alert">
              <p className="text-sm font-semibold text-danger">{loadError}</p>
              <button
                type="button"
                onClick={() => loadCurrentAppointment()}
                className="mt-4 cursor-pointer rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white"
              >
                Retry
              </button>
            </div>
          ) : !primaryAppt ? (
            <div className="text-center">
              <h2 className="text-lg font-bold text-ink">
                No active appointment found
              </h2>
              <p className="mt-2 text-sm text-ink/70">
                Book a slot first or speak with the reception desk.
              </p>
              <Link
                to="/book"
                className="mt-4 inline-flex items-center justify-center rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white"
              >
                Book appointment
              </Link>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="text-center">
                <p className="text-xs font-semibold uppercase tracking-wider text-ink/60">
                  {primaryAppt.patient_name}
                </p>
                <p className="mt-1 text-4xl font-extrabold text-primary">
                  {primaryAppt.token_code || '—'}
                </p>
                <p className="mt-1 text-sm font-semibold text-ink/80">
                  {formatDayLabel(primaryAppt.slot_date, todayIso)} ·{' '}
                  {formatSlotRange(primaryAppt.start_time, primaryAppt.end_time)}
                </p>
              </div>

              {checkedInInfo && alreadyCheckedIn && (
                <div
                  role="status"
                  className="rounded-xl border border-primary/30 bg-primary/10 px-4 py-3 text-center text-sm font-semibold text-primary"
                >
                  You&apos;re checked in
                  {checkedInInfo.time ? ` at ${checkedInInfo.time}` : ''}.
                </div>
              )}

              {alreadyCheckedIn && !checkedInInfo && (
                <div
                  role="status"
                  className="rounded-xl border border-primary/30 bg-primary/10 px-4 py-3 text-center text-sm font-semibold text-primary"
                >
                  You&apos;re checked in.
                </div>
              )}

              {!alreadyCheckedIn && windowInfo?.state === 'too_early' && (
                <p
                  role="status"
                  className="rounded-xl border border-warning/35 bg-warning/10 px-4 py-2.5 text-xs font-semibold text-warning"
                >
                  Check-in normally opens at {windowInfo.opensAtLabel} (30
                  minutes before your slot).
                </p>
              )}

              {!alreadyCheckedIn && windowInfo?.state === 'too_late' && (
                <p
                  role="alert"
                  className="rounded-xl border border-danger/30 bg-danger/10 px-4 py-2.5 text-xs font-semibold text-danger"
                >
                  This slot ended at {windowInfo.closesAtLabel}. You can still
                  try checking in or ask reception.
                </p>
              )}

              {actionError && (
                <p className="text-center text-sm font-semibold text-danger" role="alert">
                  {actionError}
                </p>
              )}

              {!alreadyCheckedIn && confirmEarlyTokenId === primaryAppt.token_id ? (
                <div
                  role="alert"
                  className="rounded-xl border border-warning/35 bg-warning/10 p-4 text-center"
                >
                  <p className="text-sm font-bold text-warning">
                    Checking in early
                  </p>
                  <p className="mt-1 text-xs text-ink/80">
                    Your slot starts at{' '}
                    {formatTimeIst(primaryAppt.start_time)}. Proceed with
                    check-in now?
                  </p>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={Boolean(checkingInTokenId)}
                      onClick={() => setConfirmEarlyTokenId('')}
                      className="cursor-pointer rounded-xl border border-ink/20 bg-white px-3 py-2 text-sm font-semibold text-ink"
                    >
                      Wait
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(checkingInTokenId)}
                      onClick={() => performCheckIn(primaryAppt)}
                      className="cursor-pointer rounded-xl bg-primary px-3 py-2 text-sm font-bold text-white"
                    >
                      {checkingInTokenId ? 'Checking in...' : 'Check in anyway'}
                    </button>
                  </div>
                </div>
              ) : !alreadyCheckedIn ? (
                <button
                  type="button"
                  disabled={Boolean(checkingInTokenId)}
                  onClick={() => handleCheckInClick(primaryAppt, windowInfo)}
                  className="w-full min-h-11 cursor-pointer rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white transition hover:brightness-95 disabled:opacity-50"
                >
                  {checkingInTokenId ? 'Checking in...' : "I've arrived"}
                </button>
              ) : null}

              <Link
                to="/my-token"
                className="w-full min-h-11 inline-flex items-center justify-center rounded-xl border border-ink/20 bg-white px-5 py-2.5 text-sm font-semibold text-ink transition hover:bg-background"
              >
                View My Token
              </Link>
            </div>
          )}
        </section>
      </div>
    </main>
  )
}
