import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { createPatient, getPatients, updatePatient } from '../api/patients'
import PatientForm from '../components/PatientForm'
import '../styles/patients.css'
import { clearAuthSession, getAuthSession } from '../utils/authApi'

export default function PatientFormPage() {
  const { id } = useParams()
  const isEditMode = Boolean(id)
  const navigate = useNavigate()
  const location = useLocation()
  const session = getAuthSession()

  const [initialValues, setInitialValues] = useState(null)
  const [isFirstPatient, setIsFirstPatient] = useState(
    Boolean(location.state?.isFirstPatient),
  )
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [serverError, setServerError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [savedMessage, setSavedMessage] = useState('')
  const [isFormDirty, setIsFormDirty] = useState(false)

  useEffect(() => {
    let cancelled = false
    setIsLoading(true)
    setLoadError('')

    getPatients()
      .then((list) => {
        if (cancelled) return

        if (isEditMode) {
          const found = list.find((item) => item.id === id)
          if (!found) {
            setLoadError('Patient profile not found.')
          } else {
            setInitialValues(found)
          }
        } else if (list.length === 0) {
          setIsFirstPatient(true)
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setLoadError(error.message || 'Unable to load patient details.')
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [id, isEditMode])

  function confirmNavigationIfDirty(event) {
    if (!isFormDirty) return true
    const ok = window.confirm(
      'You have unsaved changes. Leave without saving this patient?',
    )
    if (!ok) {
      event?.preventDefault()
      return false
    }
    return true
  }

  async function handleSubmit(payload) {
    setIsSubmitting(true)
    setServerError('')

    try {
      const saved = isEditMode
        ? await updatePatient(id, payload)
        : await createPatient(payload)

      setIsFormDirty(false)
      setSavedMessage('Patient saved')

      setTimeout(() => {
        navigate('/book', {
          replace: true,
          state: {
            selectedPatientId: saved.id,
            savedMessage: 'Patient saved',
          },
        })
      }, 450)
    } catch (error) {
      setServerError(error.message || 'Unable to save patient profile.')
    } finally {
      setIsSubmitting(false)
    }
  }

  function handleLogout() {
    if (!confirmNavigationIfDirty()) return
    clearAuthSession()
    navigate('/login', { replace: true })
  }

  const pageTitle = isEditMode
    ? 'Edit patient'
    : isFirstPatient
      ? 'Add your first patient'
      : 'Add patient'

  const pageSubtitle = isEditMode
    ? 'Update profile and optional health details for this family member.'
    : 'Save a profile so checking into your clinic takes seconds.'

  return (
    <main className="patients-page is-wizard-page">
      <header className="patients-header">
        <div className="patients-header-inner is-wizard">
          <div className="patients-topbar">
            <div className="patients-brand-group">
              <Link
                to="/my-token"
                className="patients-brand"
                onClick={confirmNavigationIfDirty}
              >
                LineUp
              </Link>
            </div>

            <div className="patients-nav-actions">
              <Link
                to="/patients"
                className="patients-header-link"
                onClick={confirmNavigationIfDirty}
              >
                Family members
              </Link>
              <Link
                to="/my-token"
                className="patients-header-link"
                onClick={confirmNavigationIfDirty}
              >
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

          <h1 className="patients-title">{pageTitle}</h1>
          <p className="patients-subtitle">{pageSubtitle}</p>
        </div>
      </header>

      <div className="patients-main is-wizard">
        {isLoading ? (
          <section aria-label={pageTitle} className="patients-ticket">
            <div className="patients-ticket-body">
              <p className="patient-card-meta">Loading patient form...</p>
            </div>
          </section>
        ) : loadError ? (
          <section aria-label={pageTitle} className="patients-ticket">
            <div className="patients-ticket-body patient-form">
              <p className="patients-alert-error" role="alert">
                {loadError}
              </p>
              <div>
                <Link to="/patients" className="patients-btn-outline">
                  Back to Family members
                </Link>
              </div>
            </div>
          </section>
        ) : (
          <PatientForm
            initialValues={initialValues}
            onSubmit={handleSubmit}
            onCancel={() => navigate('/patients')}
            onDirtyChange={setIsFormDirty}
            submitLabel={isEditMode ? 'Save changes' : 'Save patient'}
            isAddMode={!isEditMode}
            isFirstPatient={isFirstPatient}
            prefillFullName={session?.user?.fullName || ''}
            serverError={serverError}
            isSubmitting={isSubmitting}
            savedMessage={savedMessage}
          />
        )}
      </div>
    </main>
  )
}
