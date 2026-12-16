import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { mockTokenData } from '../data/mockTokenData'
import {
  clearAuthSession,
  getAuthSession,
  getMeRequest,
  saveAuthSession,
} from '../utils/authApi'

const MAX_UNTRUNCATED_AHEAD = 5
const VISIBLE_MIDDLE_DOTS_WHEN_LONG = 2

function getHeaderState(peopleAhead) {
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

function hasValidTokenData(data) {
  return (
    data &&
    typeof data.yourToken === 'string' &&
    data.yourToken.trim().length > 0 &&
    typeof data.nowServing === 'string' &&
    data.nowServing.trim().length > 0 &&
    typeof data.peopleAhead === 'number' &&
    data.peopleAhead >= 0 &&
    typeof data.waitMinutes === 'number' &&
    data.waitMinutes >= 0
  )
}

export default function MyTokenPage() {
  const navigate = useNavigate()
  const [session, setSession] = useState(() => getAuthSession())

  useEffect(() => {
    const current = getAuthSession()
    if (!current?.token) {
      navigate('/login', { replace: true })
      return
    }

    let cancelled = false
    getMeRequest(current.token)
      .then((data) => {
        if (cancelled) return
        const updated = {
          token: current.token,
          user: data.user,
          patient: data.patient,
          clinicStaff: current.clinicStaff || [],
        }
        saveAuthSession(updated)
        setSession(updated)
      })
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) {
          clearAuthSession()
          navigate('/login', { replace: true })
        }
      })

    return () => {
      cancelled = true
    }
  }, [navigate])

  function handleLogout() {
    clearAuthSession()
    navigate('/login', { replace: true })
  }

  if (!hasValidTokenData(mockTokenData)) {
    return (
      <main className="min-h-screen bg-background px-4 py-8 text-ink">
        <div className="mx-auto w-full max-w-md">
          <section
            role="alert"
            className="rounded-2xl border border-danger/30 bg-white p-6 shadow-sm"
          >
            <div className="inline-flex items-center gap-2 rounded-full border border-danger/30 bg-danger/10 px-3 py-1 text-sm font-semibold text-danger">
              <span className="h-2 w-2 rounded-full bg-danger" aria-hidden="true" />
              <span>Error loading token</span>
            </div>
            <h1 className="mt-4 text-xl font-bold text-ink">
              Token details unavailable
            </h1>
            <p className="mt-2 text-sm text-ink/80">
              We could not display your queue token right now. Please refresh the
              page or check with the clinic reception desk.
            </p>
          </section>
        </div>
      </main>
    )
  }

  const { yourToken, nowServing, peopleAhead, waitMinutes } = mockTokenData
  const header = getHeaderState(peopleAhead)
  const { items: queueItems } = buildQueueDots(peopleAhead)

  return (
    <main className="min-h-screen bg-background pb-10 text-ink md:pb-14">
      {/* Header Band */}
      <header
        className={`${header.bandClasses} px-4 pt-6 pb-20 transition-colors md:px-8 md:pt-8 md:pb-24`}
      >
        <div className="mx-auto w-full max-w-md md:max-w-xl lg:max-w-4xl">
          <div className="flex items-center justify-between gap-2">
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
                <span className="h-2 w-2 rounded-full bg-white" aria-hidden="true" />
                <span>{header.statusLabel}</span>
              </span>
              <Link
                to="/patients"
                className="rounded-full border border-white/25 bg-white/10 px-3 py-1 text-xs font-semibold text-white transition hover:bg-white/20"
              >
                Family members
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

      <div className="mx-auto -mt-12 flex w-full max-w-md flex-col gap-4 px-4 md:-mt-14 md:max-w-xl md:gap-6 md:px-8 lg:grid lg:max-w-4xl lg:grid-cols-12 lg:items-start lg:gap-6">
        {/* Ticket-Style Card */}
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
                peopleAhead <= 2 ? 'text-warning' : 'text-primary'
              }`}
            >
              {yourToken}
            </p>
          </div>

          {/* Dashed Tear Line with Side Notches */}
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
                ~{waitMinutes} min
              </p>
            </div>
          </div>
        </section>

        {/* Right Column on lg: Queue Line + Alert Message */}
        <div className="flex flex-col gap-4 md:gap-6 lg:col-span-7">
          {/* Queue Line Card */}
          <section
            aria-label="Queue progress"
            className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-ink/5 md:p-6"
          >
            <div className="flex items-center justify-between text-xs font-medium text-ink/70">
              <span>Queue progress</span>
              <span>
                {peopleAhead} {peopleAhead === 1 ? 'person' : 'people'} ahead
              </span>
            </div>

            <div className="relative mt-5 flex items-center justify-between gap-2 px-1">
              {/* Connecting track line */}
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
          </section>

          {/* Alert Message Card */}
          <section
            aria-label="Turn alert message"
            className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-ink/5 md:p-6"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-ink/60">
                Alert message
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
    </main>
  )
}
