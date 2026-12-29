import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  calculateAge,
  deletePatient,
  getInitials,
  getPatients,
} from '../api/patients'
import '../styles/patients.css'
import { clearAuthSession, handleUnauthorizedError } from '../utils/authApi'

export default function PatientsPage() {
  const navigate = useNavigate()
  const location = useLocation()

  const [patients, setPatients] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [savedBanner, setSavedBanner] = useState(
    location.state?.savedMessage || '',
  )
  const [confirmDeleteId, setConfirmDeleteId] = useState('')
  const [deletingId, setDeletingId] = useState('')

  const loadPatients = useCallback(
    async (isCancelled = () => false) => {
      setIsLoading(true)
      setLoadError('')
      setActionError('')

      try {
        const list = await getPatients()
        if (!isCancelled()) {
          setPatients(list)
        }
      } catch (error) {
        if (isCancelled()) return
        if (handleUnauthorizedError(error, navigate)) return
        setLoadError(error.message || 'Unable to load family members.')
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
    loadPatients(() => cancelled)
    return () => {
      cancelled = true
    }
  }, [loadPatients])

  async function handleConfirmDelete(patientId) {
    setDeletingId(patientId)
    setActionError('')
    setSavedBanner('')

    try {
      await deletePatient(patientId)
      setPatients((prev) => prev.filter((item) => item.id !== patientId))
      setConfirmDeleteId('')
    } catch (error) {
      if (handleUnauthorizedError(error, navigate)) return
      setConfirmDeleteId('')
      setActionError(error.message || 'Unable to delete patient profile.')
    } finally {
      setDeletingId('')
    }
  }

  function handleLogout() {
    clearAuthSession()
    navigate('/login', { replace: true })
  }

  return (
    <main className="patients-page">
      <header className="patients-header">
        <div className="patients-header-inner">
          <div className="patients-topbar">
            <div className="patients-brand-group">
              <Link to="/my-token" className="patients-brand">
                LineUp
              </Link>
            </div>

            <div className="patients-nav-actions">
              <Link to="/my-token" className="patients-header-link">
                My Token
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

          <h1 className="patients-title">Family members</h1>
          <p className="patients-subtitle">
            Manage patient profiles for yourself and your family before booking
            a visit.
          </p>
        </div>
      </header>

      <div className="patients-main">
        <section aria-label="Family members list" className="patients-ticket">
          <div className="patients-ticket-top">
            <div>
              <p className="patient-card-name">
                {isLoading
                  ? 'Loading profiles...'
                  : `${patients.length} ${
                      patients.length === 1 ? 'patient' : 'patients'
                    }`}
              </p>
              <p className="patient-card-meta">
                Select Edit to update health details or add someone new.
              </p>
            </div>

            <Link to="/patients/new" className="patients-btn-primary">
              Add patient
            </Link>
          </div>

          <div className="patients-tear-line" aria-hidden="true">
            <span className="patients-tear-notch patients-tear-notch-left" />
            <div className="patients-tear-dashes" />
            <span className="patients-tear-notch patients-tear-notch-right" />
          </div>

          <div className="patients-ticket-body">
            {savedBanner && (
              <p
                className="patients-alert-success"
                role="status"
                style={{ marginBottom: '1rem' }}
              >
                {savedBanner}
              </p>
            )}

            {actionError && (
              <p
                className="patients-alert-error"
                role="alert"
                style={{ marginBottom: '1rem' }}
              >
                {actionError}
              </p>
            )}

            {isLoading ? (
              <p className="patient-card-meta">Loading family members...</p>
            ) : loadError ? (
              <div className="patients-empty" role="alert">
                <h2 className="patients-empty-title">Could not load patients</h2>
                <p className="patients-empty-desc">{loadError}</p>
                <button
                  type="button"
                  className="patients-btn-primary"
                  onClick={() => loadPatients()}
                >
                  Retry
                </button>
              </div>
            ) : patients.length === 0 ? (
              <div className="patients-empty">
                <span className="patients-empty-badge" aria-hidden="true">
                  +
                </span>
                <h2 className="patients-empty-title">No patients registered yet</h2>
                <p className="patients-empty-desc">
                  Add your own profile or a family member to make clinic
                  check-ins faster.
                </p>
                <Link to="/patients/new" className="patients-btn-primary">
                  Add patient
                </Link>
              </div>
            ) : (
              <div className="patients-grid">
                {patients.map((patient) => {
                  const ageLabel = calculateAge(patient.dateOfBirth)
                  const isConfirming = confirmDeleteId === patient.id
                  const isDeleting = deletingId === patient.id

                  return (
                    <article key={patient.id} className="patient-card">
                      <div className="patient-card-top">
                        <span className="patient-avatar" aria-hidden="true">
                          {getInitials(patient.fullName)}
                        </span>
                        <div>
                          <h2 className="patient-card-name">
                            {patient.fullName}
                          </h2>
                          <p className="patient-card-meta">
                            {ageLabel ? `Age ${ageLabel}` : 'Age unavailable'}
                            {patient.gender ? ` • ${patient.gender}` : ''}
                          </p>
                        </div>
                      </div>

                      {isConfirming ? (
                        <div className="patient-delete-confirm">
                          <p className="patient-delete-prompt">
                            Remove {patient.fullName}?
                          </p>
                          <div className="patient-card-actions">
                            <button
                              type="button"
                              className="patients-btn-outline"
                              disabled={isDeleting}
                              onClick={() => setConfirmDeleteId('')}
                            >
                              Keep
                            </button>
                            <button
                              type="button"
                              className="patients-btn-danger"
                              disabled={isDeleting}
                              onClick={() => handleConfirmDelete(patient.id)}
                            >
                              {isDeleting ? 'Deleting...' : 'Confirm delete'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="patient-card-actions">
                          <Link
                            to="/book"
                            state={{ selectedPatientId: patient.id }}
                            className="patients-btn-primary patients-btn-sm"
                          >
                            Book appointment
                          </Link>
                          <Link
                            to={`/patients/${patient.id}/edit`}
                            className="patients-btn-outline"
                          >
                            Edit
                          </Link>
                          <button
                            type="button"
                            className="patients-btn-danger-outline"
                            onClick={() => setConfirmDeleteId(patient.id)}
                          >
                            Delete
                          </button>
                        </div>
                      )}
                    </article>
                  )
                })}
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  )
}
