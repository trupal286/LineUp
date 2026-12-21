import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  addDaysIso,
  countOpenSlotsForDate,
  deriveTodayWorkingHours,
  getClinicDashboard,
  getClinicSlots,
  getTodayIsoDate,
} from '../api/clinic'
import ClinicBookingSlots from '../components/ClinicBookingSlots'
import { DEFAULT_DOCTOR_NAME } from '../config/clinicDefaults'
import '../styles/clinic.css'
import {
  clearAuthSession,
  getAuthSession,
  handleUnauthorizedError,
} from '../utils/authApi'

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

  const todayIso = useMemo(() => getTodayIsoDate(), [])
  const dayDates = useMemo(
    () => Array.from({ length: 3 }, (_, idx) => addDaysIso(todayIso, idx)),
    [todayIso],
  )
  const endDateIso = dayDates[dayDates.length - 1]

  const [activeTab, setActiveTab] = useState('queue')

  const [queue, setQueue] = useState(null)
  const [isDashboardLoading, setIsDashboardLoading] = useState(true)
  const [dashboardError, setDashboardError] = useState('')

  const [slots, setSlots] = useState([])
  const [isSlotsLoading, setIsSlotsLoading] = useState(true)
  const [slotsError, setSlotsError] = useState('')

  const [patientSearch, setPatientSearch] = useState('')
  const [patientStatusFilter, setPatientStatusFilter] = useState('All')

  const loadDashboard = useCallback(
    async (isCancelled = () => false) => {
      setIsDashboardLoading(true)
      setDashboardError('')

      try {
        const data = await getClinicDashboard()
        if (!isCancelled()) {
          setQueue(data)
        }
      } catch (error) {
        if (isCancelled()) return
        if (handleUnauthorizedError(error, navigate)) return
        setDashboardError(
          error.message || 'Unable to load clinic dashboard. Please try again.',
        )
      } finally {
        if (!isCancelled()) {
          setIsDashboardLoading(false)
        }
      }
    },
    [navigate],
  )

  const loadSlots = useCallback(
    async (isCancelled = () => false) => {
      setIsSlotsLoading(true)
      setSlotsError('')

      try {
        const list = await getClinicSlots({ from: todayIso, to: endDateIso })
        if (!isCancelled()) {
          setSlots(list)
        }
      } catch (error) {
        if (isCancelled()) return
        if (handleUnauthorizedError(error, navigate)) return
        setSlotsError(
          error.message || 'Unable to load clinic slots. Please try again.',
        )
      } finally {
        if (!isCancelled()) {
          setIsSlotsLoading(false)
        }
      }
    },
    [navigate, todayIso, endDateIso],
  )

  useEffect(() => {
    let cancelled = false
    loadDashboard(() => cancelled)
    loadSlots(() => cancelled)
    return () => {
      cancelled = true
    }
  }, [loadDashboard, loadSlots])

  // TODO: wire to API — POST /api/clinic/queue/call-next
  // TODO: wire to API — POST /api/clinic/queue/no-show
  // TODO: wire to API — POST /api/clinic/queue/finish
  // TODO: wire to API — POST /api/clinic/walk-in
  // TODO: wire to API — PATCH /api/clinic/settings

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

  const workingHoursLabel = isSlotsLoading
    ? 'Loading hours...'
    : slotsError
      ? 'Hours unavailable'
      : deriveTodayWorkingHours(slots, todayIso) || 'No slots scheduled today'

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

              {loggedInName && (
                <span className="clinic-name-label clinic-hide-mobile">
                  {loggedInName}
                  {loggedInRoleLabel ? ` · ${loggedInRoleLabel}` : ''}
                </span>
              )}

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

                  {/* TODO: wire to API — call-next, no-show, finish endpoints */}
                  <div className="clinic-action-row">
                    <button
                      type="button"
                      className="clinic-btn-primary"
                      disabled
                      title="Coming soon"
                    >
                      Call next
                    </button>
                    <button
                      type="button"
                      className="clinic-btn-outline"
                      disabled
                      title="Coming soon"
                    >
                      No-show
                    </button>
                    <button
                      type="button"
                      className="clinic-btn-ghost"
                      disabled
                      title="Coming soon"
                    >
                      Finish
                    </button>
                    <span className="clinic-coming-soon-note">Coming soon</span>
                  </div>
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
                      {queue.waitingList.map((item, index) => (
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
                                {item.reason} • {item.type} • ~
                                {typeof item.waitMinutes === 'number'
                                  ? item.waitMinutes
                                  : (index + 1) * queue.avgMinutesPerPatient}{' '}
                                min wait
                              </p>
                            </div>
                          </div>

                          <div className="clinic-badge-group">
                            <span className={getLanePillClass(item.lane)}>
                              {LANE_LABELS[item.lane] || item.lane}
                            </span>
                            <span
                              className={getPriorityPillClass(item.priority)}
                            >
                              {PRIORITY_LABELS[item.priority] || item.priority}
                            </span>
                          </div>
                        </li>
                      ))}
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

                  <div className="clinic-stats-grid">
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
                        {openSlotsTodayCount === null ? '—' : openSlotsTodayCount}
                      </span>
                      <span className="clinic-stat-label">Open slots today</span>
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
                        stroke="#E2EFECE6"
                        strokeWidth="12"
                        strokeLinecap="round"
                      />
                      <path
                        d="M 10 60 A 50 50 0 0 1 110 60"
                        fill="none"
                        stroke="#0F766E"
                        strokeWidth="12"
                        strokeLinecap="round"
                        strokeDasharray={`${completedArc} ${arcLength}`}
                      />
                      {inConsultCount > 0 && (
                        <path
                          d="M 10 60 A 50 50 0 0 1 110 60"
                          fill="none"
                          stroke="#B45309"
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
                    <span className="clinic-coming-soon-note">Coming soon</span>
                  </div>

                  {/* TODO: wire to API — POST /api/clinic/walk-in */}
                  <form
                    className="clinic-form"
                    onSubmit={(e) => e.preventDefault()}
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
                        disabled
                        title="Coming soon"
                      />
                    </div>

                    <div className="clinic-field">
                      <label htmlFor="walkin-mobile" className="clinic-label">
                        Mobile (optional)
                      </label>
                      <input
                        id="walkin-mobile"
                        type="tel"
                        className="clinic-input"
                        placeholder="+91 98765 43210"
                        disabled
                        title="Coming soon"
                      />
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
                        disabled
                        title="Coming soon"
                      />
                    </div>

                    <button
                      type="submit"
                      className="clinic-btn-primary clinic-full-btn"
                      disabled
                      title="Coming soon"
                    >
                      Give token
                    </button>
                  </form>
                </section>

                <section aria-label="Queue controls" className="clinic-card">
                  <div className="clinic-card-head">
                    <h2 className="clinic-item-name">Queue controls</h2>
                    <span className="clinic-coming-soon-note">Coming soon</span>
                  </div>

                  {/* TODO: wire to API — PATCH /api/clinic/settings */}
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
                        disabled
                        title="Coming soon"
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
                        disabled
                        title="Coming soon"
                      >
                        <span className="clinic-switch-thumb" />
                      </button>
                    </div>

                    <div className="clinic-field">
                      <label htmlFor="break-message" className="clinic-label">
                        Break notice message
                      </label>
                      <input
                        id="break-message"
                        type="text"
                        className="clinic-input"
                        value={queue.breakMessage}
                        readOnly
                        disabled
                        title="Coming soon"
                      />
                    </div>
                  </div>
                </section>
              </div>
            </div>
          )}

        {/* SLOTS TAB */}
        {activeTab === 'slots' && (
          <ClinicBookingSlots
            slots={slots}
            isLoading={isSlotsLoading}
            loadError={slotsError}
            onRetry={() => loadSlots()}
            onRefreshSlots={() => loadSlots()}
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
      </div>
    </main>
  )
}
