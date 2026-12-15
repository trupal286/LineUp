import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import ClinicBookingSlots from '../components/ClinicBookingSlots'
import { INITIAL_CLINIC_QUEUE } from '../data/mockClinicData'
import '../styles/clinic.css'
import {
  clearAuthSession,
  getAuthSession,
  getMeRequest,
  saveAuthSession,
} from '../utils/authApi'

function formatTokenCode(seq) {
  return `A-${String(seq).padStart(2, '0')}`
}

function getCurrentTimeLabel() {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  })
}

function getStatusPillClass(status) {
  if (status === 'Done') return 'clinic-pill clinic-pill-teal'
  if (status === 'In consultation') return 'clinic-pill clinic-pill-teal'
  if (status === 'Waiting') return 'clinic-pill clinic-pill-amber'
  if (status === 'No-show') return 'clinic-pill clinic-pill-danger'
  return 'clinic-pill clinic-pill-muted'
}

export default function ClinicDashboardPage() {
  const navigate = useNavigate()
  const [session, setSession] = useState(() => getAuthSession())
  const [activeTab, setActiveTab] = useState('all')

  const [queue, setQueue] = useState(INITIAL_CLINIC_QUEUE)
  const [walkIn, setWalkIn] = useState({ name: '', mobile: '', reason: '' })
  const [walkInError, setWalkInError] = useState('')

  const [patientSearch, setPatientSearch] = useState('')
  const [patientStatusFilter, setPatientStatusFilter] = useState('All')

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

  const handleCallNext = useCallback(() => {
    setQueue((prev) => {
      if (!prev.currentPatient && prev.waitingList.length === 0) {
        return prev
      }

      const [nextUp, ...remainingWaiting] = prev.waitingList
      const updatedEarlier = prev.currentPatient
        ? [
            {
              id: prev.currentPatient.id,
              tokenCode: prev.currentPatient.tokenCode,
              patientName: prev.currentPatient.patientName,
              doctor: prev.doctorName,
              time: prev.currentPatient.checkedInAt || getCurrentTimeLabel(),
              type: prev.currentPatient.type,
              reason: prev.currentPatient.reason || 'Consultation',
              status: 'Done',
            },
            ...prev.earlierToday,
          ]
        : prev.earlierToday

      return {
        ...prev,
        currentPatient: nextUp || null,
        waitingList: remainingWaiting,
        earlierToday: updatedEarlier,
      }
    })
  }, [])

  const handleNoShow = useCallback(() => {
    setQueue((prev) => {
      if (!prev.currentPatient) return prev

      const [nextUp, ...remainingWaiting] = prev.waitingList
      const markedNoShow = {
        id: prev.currentPatient.id,
        tokenCode: prev.currentPatient.tokenCode,
        patientName: prev.currentPatient.patientName,
        doctor: prev.doctorName,
        time: prev.currentPatient.checkedInAt || getCurrentTimeLabel(),
        type: prev.currentPatient.type,
        reason: prev.currentPatient.reason || 'Consultation',
        status: 'No-show',
      }

      return {
        ...prev,
        currentPatient: nextUp || null,
        waitingList: remainingWaiting,
        earlierToday: [markedNoShow, ...prev.earlierToday],
      }
    })
  }, [])

  function handleFinishWithoutCallingNext() {
    setQueue((prev) => {
      if (!prev.currentPatient) return prev

      const finished = {
        id: prev.currentPatient.id,
        tokenCode: prev.currentPatient.tokenCode,
        patientName: prev.currentPatient.patientName,
        doctor: prev.doctorName,
        time: prev.currentPatient.checkedInAt || getCurrentTimeLabel(),
        type: prev.currentPatient.type,
        reason: prev.currentPatient.reason || 'Consultation',
        status: 'Done',
      }

      return {
        ...prev,
        currentPatient: null,
        earlierToday: [finished, ...prev.earlierToday],
      }
    })
  }

  useEffect(() => {
    function onKeyDown(event) {
      const tag = event.target?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (event.metaKey || event.ctrlKey || event.altKey) return

      const key = event.key.toLowerCase()
      if (key === 'n') {
        event.preventDefault()
        handleCallNext()
      } else if (key === 'm') {
        event.preventDefault()
        handleNoShow()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handleCallNext, handleNoShow])

  function handleWalkInSubmit(event) {
    event.preventDefault()
    const trimmedName = walkIn.name.trim()
    if (!trimmedName) {
      setWalkInError('Patient name is required to issue a walk-in token.')
      return
    }

    setWalkInError('')
    setQueue((prev) => {
      const tokenCode = formatTokenCode(prev.nextTokenSeq)
      const waitMinutes =
        (prev.waitingList.length + (prev.currentPatient ? 1 : 0)) *
        prev.avgMinutesPerPatient

      const created = {
        id: `tok-${prev.nextTokenSeq}-${Date.now()}`,
        tokenCode,
        patientName: trimmedName,
        mobile: walkIn.mobile.trim(),
        reason: walkIn.reason.trim() || 'Walk-in visit',
        type: 'Walk-in',
        priority: 'normal',
        waitMinutes,
        checkedInAt: getCurrentTimeLabel(),
      }

      return {
        ...prev,
        nextTokenSeq: prev.nextTokenSeq + 1,
        waitingList: [...prev.waitingList, created],
      }
    })

    setWalkIn({ name: '', mobile: '', reason: '' })
  }

  function handleLogout() {
    clearAuthSession()
    navigate('/login', { replace: true })
  }

  const clinicTitle =
    session?.clinicStaff?.[0]?.clinicName || queue.clinicName

  const completedCount = queue.earlierToday.length
  const inConsultCount = queue.currentPatient ? 1 : 0
  const waitingCount = queue.waitingList.length
  const totalCount = Math.max(1, completedCount + inConsultCount + waitingCount)

  const arcLength = 157
  const completedArc = (completedCount / totalCount) * arcLength
  const consultArc = (inConsultCount / totalCount) * arcLength

  const allPatientsRows = useMemo(() => {
    const rows = []

    if (queue.currentPatient) {
      rows.push({
        id: queue.currentPatient.id,
        tokenCode: queue.currentPatient.tokenCode,
        patientName: queue.currentPatient.patientName,
        doctor: queue.doctorName,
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
        doctor: queue.doctorName,
        time: item.checkedInAt || `~${item.waitMinutes}m`,
        type: item.type,
        reason: item.reason || 'Consultation',
        status: 'Waiting',
      })
    }

    for (const item of queue.earlierToday) {
      rows.push(item)
    }

    const query = patientSearch.trim().toLowerCase()
    return rows.filter((row) => {
      const matchesStatus =
        patientStatusFilter === 'All' || row.status === patientStatusFilter
      const matchesQuery =
        !query ||
        row.patientName.toLowerCase().includes(query) ||
        row.tokenCode.toLowerCase().includes(query) ||
        row.reason.toLowerCase().includes(query)
      return matchesStatus && matchesQuery
    })
  }, [queue, patientSearch, patientStatusFilter])

  const showLiveQueue = activeTab === 'all' || activeTab === 'queue'
  const showBookingSlots = activeTab === 'all' || activeTab === 'slots'

  return (
    <main className="clinic-page">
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
                  className={`clinic-live-dot${queue.onBreak ? ' is-paused' : ''}`}
                  aria-hidden="true"
                />
                <span>{queue.onBreak ? 'On break' : 'Live'}</span>
              </span>

              {session?.user?.fullName && (
                <span className="clinic-name-label">
                  {session.user.fullName}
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

          <div className="clinic-header-summary">
            <div>
              <h1 className="clinic-headline">Clinic Queue & Booking Slots</h1>
              <p className="clinic-subheadline">
                {waitingCount} waiting •{' '}
                {queue.onlineBookingEnabled
                  ? 'Online booking open'
                  : 'Online booking paused'}
              </p>
            </div>

            <div
              className="clinic-section-tabs"
              role="tablist"
              aria-label="Clinic workspace views"
            >
              {[
                { key: 'all', label: 'Overview' },
                { key: 'queue', label: 'Live Queue' },
                { key: 'slots', label: 'Booking Slots' },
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
            </div>
          </div>
        </div>
      </header>

      <div className="clinic-main">
        {queue.onBreak && (
          <div className="clinic-break-banner" role="status">
            <span>
              Doctor on a break — Notice shown to patients:{' '}
              <strong>{queue.breakMessage || 'Back shortly.'}</strong>
            </span>
            <button
              type="button"
              className="clinic-btn-outline"
              onClick={() =>
                setQueue((prev) => ({ ...prev, onBreak: false }))
              }
            >
              Resume queue
            </button>
          </div>
        )}

        {showLiveQueue && (
          <div className="clinic-queue-grid">
            {/* Left column: With the Doctor, Waiting, Earlier Today */}
            <div className="clinic-col-primary">
              <section aria-label="With the doctor" className="clinic-card">
                <div className="clinic-card-head">
                  <span className="clinic-eyebrow">With the doctor</span>
                  <span className="clinic-meta-text">
                    {queue.onBreak ? 'Break active' : '● Live'}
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
                    </div>
                  ) : (
                    <p className="clinic-empty-text">
                      {queue.waitingList.length > 0
                        ? 'Consultation desk is free. Call the next patient.'
                        : 'Nobody is waiting right now.'}
                    </p>
                  )}
                </div>

                <div className="clinic-action-row">
                  <button
                    type="button"
                    className="clinic-btn-primary"
                    disabled={
                      !queue.currentPatient && queue.waitingList.length === 0
                    }
                    onClick={handleCallNext}
                  >
                    <span>Call next</span>
                    <kbd className="clinic-kbd">N</kbd>
                  </button>

                  <button
                    type="button"
                    className="clinic-btn-outline"
                    disabled={!queue.currentPatient}
                    onClick={handleNoShow}
                  >
                    <span>Not here (no-show)</span>
                    <kbd className="clinic-kbd">M</kbd>
                  </button>

                  <button
                    type="button"
                    className="clinic-btn-ghost"
                    disabled={!queue.currentPatient}
                    onClick={handleFinishWithoutCallingNext}
                  >
                    Finish without calling next
                  </button>
                </div>
              </section>

              <section aria-label="Waiting queue" className="clinic-card">
                <div className="clinic-card-head">
                  <span className="clinic-eyebrow">
                    Waiting · {queue.waitingList.length}
                  </span>
                  <span className="clinic-meta-text">
                    About {queue.avgMinutesPerPatient} min per patient today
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
                              {item.reason} • ~
                              {(index + 1) * queue.avgMinutesPerPatient} min
                              wait
                            </p>
                          </div>
                        </div>

                        <div className="clinic-badge-group">
                          {item.priority === 'senior' && (
                            <span className="clinic-pill clinic-pill-amber">
                              Senior
                            </span>
                          )}
                          <span className="clinic-pill clinic-pill-teal">
                            {item.type}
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

            {/* Right column: Add Walk-in Patient + Queue Controls */}
            <div className="clinic-col-side">
              <section
                aria-label="Add a walk-in patient"
                className="clinic-card"
              >
                <div className="clinic-card-head">
                  <h2 className="clinic-item-name">Add a walk-in patient</h2>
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
                      onChange={(e) => {
                        setWalkIn((prev) => ({ ...prev, name: e.target.value }))
                        if (walkInError) setWalkInError('')
                      }}
                    />
                    {walkInError && (
                      <p className="clinic-field-error" role="alert">
                        {walkInError}
                      </p>
                    )}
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
                      value={walkIn.mobile}
                      onChange={(e) =>
                        setWalkIn((prev) => ({
                          ...prev,
                          mobile: e.target.value,
                        }))
                      }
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
                      value={walkIn.reason}
                      onChange={(e) =>
                        setWalkIn((prev) => ({
                          ...prev,
                          reason: e.target.value,
                        }))
                      }
                    />
                  </div>

                  <button
                    type="submit"
                    className="clinic-btn-primary clinic-full-btn"
                  >
                    Give token
                  </button>
                </form>
              </section>

              <section aria-label="Queue controls" className="clinic-card">
                <div className="clinic-card-head">
                  <h2 className="clinic-item-name">Queue controls</h2>
                </div>

                <div className="clinic-control-list">
                  <div className="clinic-control-row">
                    <div>
                      <p className="clinic-control-title">Online booking</p>
                      <p className="clinic-control-desc">
                        Patients can take tokens from their phones.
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
                      onClick={() =>
                        setQueue((prev) => ({
                          ...prev,
                          onlineBookingEnabled: !prev.onlineBookingEnabled,
                        }))
                      }
                    >
                      <span className="clinic-switch-thumb" />
                    </button>
                  </div>

                  <div className="clinic-control-row">
                    <div>
                      <p className="clinic-control-title">Doctor on a break</p>
                      <p className="clinic-control-desc">
                        Shows a notice on every screen.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={queue.onBreak}
                      aria-label="Toggle doctor on a break"
                      className={`clinic-switch${queue.onBreak ? ' is-on' : ''}`}
                      onClick={() =>
                        setQueue((prev) => ({
                          ...prev,
                          onBreak: !prev.onBreak,
                        }))
                      }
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
                      onChange={(e) =>
                        setQueue((prev) => ({
                          ...prev,
                          breakMessage: e.target.value,
                        }))
                      }
                    />
                  </div>
                </div>
              </section>
            </div>
          </div>
        )}

        {showBookingSlots && <ClinicBookingSlots />}

        {/* Bottom row inspired by laptop dashboard: Queue Status Gauge + All Patients table */}
        <div className="clinic-bottom-grid">
          <section aria-label="Queue status summary" className="clinic-card">
            <div className="clinic-card-head">
              <h2 className="clinic-item-name">Queue Status</h2>
              <span className="clinic-meta-text">Today</span>
            </div>

            <div className="gauge-wrap">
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

              <div className="gauge-legend">
                <div className="gauge-legend-row">
                  <span className="gauge-legend-left">
                    <span
                      className="gauge-dot"
                      style={{ backgroundColor: '#0F766E' }}
                    />
                    <span>Completed</span>
                  </span>
                  <strong>{completedCount}</strong>
                </div>
                <div className="gauge-legend-row">
                  <span className="gauge-legend-left">
                    <span
                      className="gauge-dot"
                      style={{ backgroundColor: '#B45309' }}
                    />
                    <span>In consultation</span>
                  </span>
                  <strong>{inConsultCount}</strong>
                </div>
                <div className="gauge-legend-row">
                  <span className="gauge-legend-left">
                    <span
                      className="gauge-dot"
                      style={{ backgroundColor: '#CBD5E1' }}
                    />
                    <span>Waiting</span>
                  </span>
                  <strong>{waitingCount}</strong>
                </div>
              </div>
            </div>
          </section>

          <section aria-label="All patients today" className="clinic-card">
            <div className="clinic-card-head">
              <h2 className="clinic-item-name">All Patients</h2>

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
        </div>
      </div>
    </main>
  )
}

