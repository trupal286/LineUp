import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { calculateAge, getInitials, getPatients } from '../api/patients'
import '../styles/patients.css'
import { handleUnauthorizedError } from '../utils/authApi'

/**
 * Reusable selectable patient cards list for booking flows.
 * Accepts an optional `patients` array or fetches via getPatients().
 */
export default function PatientPicker({
  patients: controlledPatients = null,
  selectedPatientId = '',
  onSelect,
}) {
  const navigate = useNavigate()
  const [loadedPatients, setLoadedPatients] = useState([])
  const [isLoading, setIsLoading] = useState(!controlledPatients)
  const [error, setError] = useState('')

  useEffect(() => {
    if (controlledPatients) {
      setIsLoading(false)
      return undefined
    }

    let cancelled = false
    setIsLoading(true)
    setError('')

    getPatients()
      .then((list) => {
        if (!cancelled) {
          setLoadedPatients(list)
        }
      })
      .catch((err) => {
        if (cancelled) return
        if (handleUnauthorizedError(err, navigate)) return
        setError(err.message || 'Could not load patients.')
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [controlledPatients, navigate])

  const patients = controlledPatients || loadedPatients

  if (isLoading) {
    return <p className="patient-card-meta">Loading family members...</p>
  }

  if (error) {
    return (
      <p className="patients-alert-error" role="alert">
        {error}
      </p>
    )
  }

  if (patients.length === 0) {
    return (
      <div className="patients-empty">
        <p className="patients-empty-title">No patients added yet</p>
        <p className="patients-empty-desc">
          Add a patient profile first so you can select them when booking.
        </p>
        <Link to="/patients/new" className="patients-btn-primary">
          Add patient
        </Link>
      </div>
    )
  }

  return (
    <div
      className="patient-picker-list"
      role="radiogroup"
      aria-label="Select a patient"
    >
      {patients.map((patient) => {
        const isSelected = patient.id === selectedPatientId
        const ageLabel = calculateAge(patient.dateOfBirth)
        return (
          <button
            key={patient.id}
            type="button"
            role="radio"
            aria-checked={isSelected}
            className={`patient-picker-card${isSelected ? ' is-selected' : ''}`}
            onClick={() => onSelect?.(patient)}
          >
            <div className="patient-card-top">
              <span className="patient-avatar" aria-hidden="true">
                {getInitials(patient.fullName)}
              </span>
              <div>
                <p className="patient-card-name">{patient.fullName}</p>
                <p className="patient-card-meta">
                  {[ageLabel, patient.gender].filter(Boolean).join(' • ') ||
                    'Patient profile'}
                </p>
              </div>
            </div>

            <span className="patient-picker-check" aria-hidden="true">
              {isSelected ? '✓' : ''}
            </span>
          </button>
        )
      })}
    </div>
  )
}
