import { useEffect, useMemo, useState } from 'react'

const GENDER_OPTIONS = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
  { value: 'other', label: 'Other' },
]

const KNOWN_CONDITION_OPTIONS = [
  { value: 'diabetes', label: 'Diabetes' },
  { value: 'blood_pressure', label: 'Blood pressure' },
  { value: 'asthma', label: 'Asthma' },
  { value: 'heart_condition', label: 'Heart condition' },
  { value: 'thyroid', label: 'Thyroid' },
]

const BLOOD_GROUP_OPTIONS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']

const WIZARD_STEPS = [
  {
    id: 1,
    title: 'Basics',
    subtitle: 'Required details for check-in',
  },
  {
    id: 2,
    title: 'Health',
    subtitle: 'Optional medical background',
  },
  {
    id: 3,
    title: 'Consent',
    subtitle: 'Confirm permission & save',
  },
]

function getTodayDateString() {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function buildFormState(initialValues, defaultFullName = '') {
  return {
    fullName: initialValues?.fullName ?? defaultFullName,
    dateOfBirth: initialValues?.dateOfBirth || '',
    gender: initialValues?.gender || '',
    conditions: Array.isArray(initialValues?.conditions)
      ? [...initialValues.conditions]
      : [],
    otherCondition: initialValues?.otherCondition || '',
    allergies: initialValues?.allergies || '',
    currentMedicines: initialValues?.currentMedicines || '',
    bloodGroup: initialValues?.bloodGroup || '',
    messagingConsent: Boolean(initialValues?.messagingConsent),
  }
}

function validatePatientFields(values, todayString) {
  const errors = {}
  const trimmedName = values.fullName.trim()

  if (!trimmedName) {
    errors.fullName = 'Full name is required.'
  } else if (trimmedName.length < 2) {
    errors.fullName = 'Enter at least 2 characters for the full name.'
  } else if (trimmedName.length > 120) {
    errors.fullName = 'Full name must be 120 characters or fewer.'
  }

  if (!values.dateOfBirth) {
    errors.dateOfBirth = 'Date of birth is required.'
  } else if (values.dateOfBirth > todayString) {
    errors.dateOfBirth = 'Date of birth cannot be in the future.'
  }

  if (!values.gender) {
    errors.gender = 'Please select a gender.'
  }

  if (!values.messagingConsent) {
    errors.messagingConsent =
      'Please tick consent before saving this patient profile.'
  }

  return errors
}

function statesEqual(a, b) {
  return (
    a.fullName === b.fullName &&
    a.dateOfBirth === b.dateOfBirth &&
    a.gender === b.gender &&
    a.otherCondition === b.otherCondition &&
    a.allergies === b.allergies &&
    a.currentMedicines === b.currentMedicines &&
    a.bloodGroup === b.bloodGroup &&
    a.messagingConsent === b.messagingConsent &&
    a.conditions.length === b.conditions.length &&
    a.conditions.every((item, idx) => item === b.conditions[idx])
  )
}

/**
 * Shared 3-step responsive form for adding and editing a patient profile.
 */
export default function PatientForm({
  initialValues = null,
  onSubmit,
  onCancel,
  onDirtyChange,
  submitLabel = 'Save patient',
  isAddMode = false,
  isFirstPatient = false,
  prefillFullName = '',
  serverError = '',
  isSubmitting = false,
  savedMessage = '',
}) {
  const todayString = useMemo(() => getTodayDateString(), [])
  const shouldDefaultToMe = isAddMode && isFirstPatient
  const baseline = useMemo(
    () =>
      buildFormState(
        initialValues,
        shouldDefaultToMe ? prefillFullName : '',
      ),
    [initialValues, shouldDefaultToMe, prefillFullName],
  )

  const [currentStep, setCurrentStep] = useState(1)
  const [values, setValues] = useState(baseline)
  const [subjectMode, setSubjectMode] = useState(
    shouldDefaultToMe ? 'me' : null,
  )
  const [wasAutoFilled, setWasAutoFilled] = useState(
    Boolean(shouldDefaultToMe && prefillFullName),
  )
  const [errors, setErrors] = useState({})
  const [touched, setTouched] = useState({})
  const [optionalSkipped, setOptionalSkipped] = useState(false)
  const [showLeavePrompt, setShowLeavePrompt] = useState(false)

  useEffect(() => {
    setCurrentStep(1)
    setValues(baseline)
    setSubjectMode(shouldDefaultToMe ? 'me' : null)
    setWasAutoFilled(Boolean(shouldDefaultToMe && prefillFullName))
    setErrors({})
    setTouched({})
    setOptionalSkipped(false)
    setShowLeavePrompt(false)
  }, [baseline, shouldDefaultToMe, prefillFullName])

  const isDirty = useMemo(
    () => !savedMessage && !statesEqual(values, baseline),
    [values, baseline, savedMessage],
  )

  useEffect(() => {
    onDirtyChange?.(isDirty)
  }, [isDirty, onDirtyChange])

  useEffect(() => {
    if (!isDirty) return undefined

    function handleBeforeUnload(event) {
      event.preventDefault()
      event.returnValue = ''
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [isDirty])

  function updateField(name, nextVal) {
    setValues((prev) => {
      const nextState = { ...prev, [name]: nextVal }
      if (touched[name]) {
        const nextErrors = validatePatientFields(nextState, todayString)
        setErrors((curr) => ({ ...curr, [name]: nextErrors[name] || '' }))
      }
      return nextState
    })
  }

  function handleBlur(name) {
    setTouched((prev) => ({ ...prev, [name]: true }))
    const nextErrors = validatePatientFields(values, todayString)
    setErrors((prev) => ({ ...prev, [name]: nextErrors[name] || '' }))
  }

  function handleToggleCondition(conditionValue) {
    setOptionalSkipped(false)
    setValues((prev) => {
      const exists = prev.conditions.includes(conditionValue)
      const nextConditions = exists
        ? prev.conditions.filter((item) => item !== conditionValue)
        : [...prev.conditions, conditionValue]
      return { ...prev, conditions: nextConditions }
    })
  }

  function handleSelectForMe() {
    setSubjectMode('me')
    if (!prefillFullName) return
    setWasAutoFilled(true)
    setTouched((prev) => ({ ...prev, fullName: true }))
    updateField('fullName', prefillFullName)
  }

  function handleSelectSomeoneElse() {
    setSubjectMode('other')
    if (
      wasAutoFilled ||
      (prefillFullName &&
        values.fullName.trim() === prefillFullName.trim())
    ) {
      setWasAutoFilled(false)
      updateField('fullName', '')
    }
  }

  function handleSkipOptional() {
    setValues((prev) => ({
      ...prev,
      conditions: [],
      otherCondition: '',
      allergies: '',
      currentMedicines: '',
      bloodGroup: '',
    }))
    setOptionalSkipped(true)
    setCurrentStep(3)
  }

  function handleBackClick() {
    if (currentStep > 1) {
      setCurrentStep((prev) => prev - 1)
      return
    }
    if (isDirty) {
      setShowLeavePrompt(true)
      return
    }
    onCancel?.()
  }

  function handleNextClick() {
    if (currentStep === 1) {
      const allErrors = validatePatientFields(values, todayString)
      setTouched((prev) => ({
        ...prev,
        fullName: true,
        dateOfBirth: true,
        gender: true,
      }))
      setErrors((prev) => ({
        ...prev,
        fullName: allErrors.fullName || '',
        dateOfBirth: allErrors.dateOfBirth || '',
        gender: allErrors.gender || '',
      }))

      if (allErrors.fullName || allErrors.dateOfBirth || allErrors.gender) {
        return
      }

      setCurrentStep(2)
      return
    }

    if (currentStep === 2) {
      setCurrentStep(3)
    }
  }

  async function handleFormSubmit(event) {
    event.preventDefault()

    if (currentStep < 3) {
      handleNextClick()
      return
    }

    const validationErrors = validatePatientFields(values, todayString)
    setTouched({
      fullName: true,
      dateOfBirth: true,
      gender: true,
      messagingConsent: true,
    })
    setErrors(validationErrors)

    if (Object.keys(validationErrors).length > 0) {
      if (
        validationErrors.fullName ||
        validationErrors.dateOfBirth ||
        validationErrors.gender
      ) {
        setCurrentStep(1)
      }
      return
    }

    await onSubmit({
      fullName: values.fullName.trim(),
      dateOfBirth: values.dateOfBirth,
      gender: values.gender,
      conditions: optionalSkipped ? [] : values.conditions,
      otherCondition: optionalSkipped ? '' : values.otherCondition.trim(),
      allergies: optionalSkipped ? '' : values.allergies.trim(),
      currentMedicines: optionalSkipped ? '' : values.currentMedicines.trim(),
      bloodGroup: optionalSkipped ? '' : values.bloodGroup,
      messagingConsent: values.messagingConsent,
    })
  }

  const activeStepMeta = WIZARD_STEPS[currentStep - 1]
  const progressPercent = (currentStep / WIZARD_STEPS.length) * 100

  return (
    <form className="patient-wizard" onSubmit={handleFormSubmit} noValidate>
      {/* Left rail on laptop (lg+): vertical step status + doctor info note */}
      <aside className="patient-wizard-rail" aria-label="Form progress">
        <div className="patients-ticket patient-steps-card">
          <ol className="patient-steps-list">
            {WIZARD_STEPS.map((step) => {
              const isDone = step.id < currentStep
              const isCurrent = step.id === currentStep
              const stateClass = isDone
                ? 'is-done'
                : isCurrent
                  ? 'is-current'
                  : 'is-upcoming'

              return (
                <li key={step.id} className={`patient-step-item ${stateClass}`}>
                  <span className="patient-step-marker" aria-hidden="true">
                    {isDone ? '✓' : step.id}
                  </span>
                  <div>
                    <p className="patient-step-title">{step.title}</p>
                    <p className="patient-step-desc">{step.subtitle}</p>
                  </div>
                </li>
              )
            })}
          </ol>
        </div>

        <div className="patient-info-box" role="note">
          This information is for your doctor. Please provide correct and
          accurate details.
        </div>
      </aside>

      {/* Right / main column */}
      <div className="patient-wizard-main">
        {/* Phone progress bar (< lg) + doctor info note */}
        <div className="patient-mobile-progress">
          <div className="patient-mobile-progress-head">
            <span className="patient-mobile-step-count">
              Step {currentStep} of {WIZARD_STEPS.length}
            </span>
            <span className="patient-mobile-step-name">
              {activeStepMeta.title}
            </span>
          </div>
          <div
            className="patient-progress-track"
            role="progressbar"
            aria-valuemin={1}
            aria-valuemax={WIZARD_STEPS.length}
            aria-valuenow={currentStep}
            aria-label={`Step ${currentStep} of ${WIZARD_STEPS.length}: ${activeStepMeta.title}`}
          >
            <div
              className="patient-progress-fill"
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          <div
            className="patient-info-box"
            role="note"
            style={{ marginTop: '0.75rem' }}
          >
            This information is for your doctor. Please provide correct and
            accurate details.
          </div>
        </div>

        <section
          aria-label={`Step ${currentStep}: ${activeStepMeta.title}`}
          className="patients-ticket"
        >
          <div className="patients-ticket-top">
            <div>
              <p className="patient-card-name">
                {currentStep}. {activeStepMeta.title}
              </p>
              <p className="patient-card-meta">{activeStepMeta.subtitle}</p>
            </div>
          </div>

          <div className="patients-tear-line" aria-hidden="true">
            <span className="patients-tear-notch patients-tear-notch-left" />
            <div className="patients-tear-dashes" />
            <span className="patients-tear-notch patients-tear-notch-right" />
          </div>

          <div className="patients-ticket-body patient-form">
            {serverError && (
              <p className="patients-alert-error" role="alert">
                {serverError}
              </p>
            )}

            {savedMessage && (
              <p className="patients-alert-success" role="status">
                {savedMessage}
              </p>
            )}

            {currentStep === 1 && (
              <>
                {isAddMode && (
                  <div
                    className="patient-subject-toggle"
                    role="group"
                    aria-label="Who is this patient profile for"
                  >
                    <button
                      type="button"
                      aria-pressed={subjectMode === 'me'}
                      className={`patient-toggle-btn${
                        subjectMode === 'me' ? ' is-selected' : ''
                      }`}
                      onClick={handleSelectForMe}
                    >
                      For me
                    </button>
                    <button
                      type="button"
                      aria-pressed={subjectMode === 'other'}
                      className={`patient-toggle-btn${
                        subjectMode === 'other' ? ' is-selected' : ''
                      }`}
                      onClick={handleSelectSomeoneElse}
                    >
                      For someone else
                    </button>
                  </div>
                )}

                <div className="patient-form-grid">
                  <div className="patient-field">
                    <label htmlFor="patient-full-name" className="patient-label">
                      Full name<span className="patient-required">*</span>
                    </label>
                    <input
                      id="patient-full-name"
                      name="fullName"
                      type="text"
                      className={`patient-input${
                        errors.fullName ? ' is-error' : ''
                      }`}
                      placeholder="Enter patient's full name"
                      value={values.fullName}
                      onChange={(e) => {
                        setWasAutoFilled(false)
                        updateField('fullName', e.target.value)
                      }}
                      onBlur={() => handleBlur('fullName')}
                      aria-invalid={Boolean(errors.fullName)}
                      aria-describedby={
                        errors.fullName ? 'patient-full-name-error' : undefined
                      }
                    />
                    {errors.fullName && (
                      <p
                        id="patient-full-name-error"
                        className="patient-field-error"
                        role="alert"
                      >
                        {errors.fullName}
                      </p>
                    )}
                  </div>

                  <div className="patient-field">
                    <label htmlFor="patient-dob" className="patient-label">
                      Date of birth<span className="patient-required">*</span>
                    </label>
                    <input
                      id="patient-dob"
                      name="dateOfBirth"
                      type="date"
                      max={todayString}
                      className={`patient-input${
                        errors.dateOfBirth ? ' is-error' : ''
                      }`}
                      value={values.dateOfBirth}
                      onChange={(e) =>
                        updateField('dateOfBirth', e.target.value)
                      }
                      onBlur={() => handleBlur('dateOfBirth')}
                      aria-invalid={Boolean(errors.dateOfBirth)}
                      aria-describedby={
                        errors.dateOfBirth ? 'patient-dob-error' : undefined
                      }
                    />
                    {errors.dateOfBirth && (
                      <p
                        id="patient-dob-error"
                        className="patient-field-error"
                        role="alert"
                      >
                        {errors.dateOfBirth}
                      </p>
                    )}
                  </div>
                </div>

                <div className="patient-field">
                  <span className="patient-label">
                    Gender<span className="patient-required">*</span>
                  </span>
                  <div className="patient-chips" role="group" aria-label="Gender">
                    {GENDER_OPTIONS.map((option) => {
                      const isSelected = values.gender === option.value
                      return (
                        <button
                          key={option.value}
                          type="button"
                          aria-pressed={isSelected}
                          className={`patient-chip${
                            isSelected ? ' is-selected' : ''
                          }`}
                          onClick={() => {
                            setTouched((prev) => ({ ...prev, gender: true }))
                            updateField('gender', option.value)
                          }}
                        >
                          {option.label}
                        </button>
                      )
                    })}
                  </div>
                  {errors.gender && (
                    <p className="patient-field-error" role="alert">
                      {errors.gender}
                    </p>
                  )}
                </div>
              </>
            )}

            {currentStep === 2 && (
              <>
                <section
                  aria-label="Optional health details"
                  className="patient-optional-box"
                >
                  <div className="patient-optional-head">
                    <div>
                      <h2 className="patient-optional-title">
                        Health details (optional)
                      </h2>
                      <p className="patient-optional-note">
                        Only share what you&apos;re comfortable with. This helps
                        your doctor.
                      </p>
                    </div>

                    <button
                      type="button"
                      className="patients-btn-outline"
                      onClick={handleSkipOptional}
                    >
                      Skip for now
                    </button>
                  </div>

                  <div className="patient-field">
                    <span className="patient-label">Known conditions</span>
                    <div
                      className="patient-chips"
                      role="group"
                      aria-label="Known conditions"
                    >
                      {KNOWN_CONDITION_OPTIONS.map((condition) => {
                        const isSelected = values.conditions.includes(
                          condition.value,
                        )
                        return (
                          <button
                            key={condition.value}
                            type="button"
                            aria-pressed={isSelected}
                            className={`patient-chip${
                              isSelected ? ' is-selected' : ''
                            }`}
                            onClick={() =>
                              handleToggleCondition(condition.value)
                            }
                          >
                            {condition.label}
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  <div className="patient-field">
                    <label
                      htmlFor="patient-other-condition"
                      className="patient-label"
                    >
                      Other condition
                    </label>
                    <input
                      id="patient-other-condition"
                      type="text"
                      className="patient-input"
                      placeholder="Any other condition to share"
                      value={values.otherCondition}
                      onChange={(e) => {
                        setOptionalSkipped(false)
                        updateField('otherCondition', e.target.value)
                      }}
                    />
                  </div>

                  <div className="patient-form-grid">
                    <div className="patient-field">
                      <label
                        htmlFor="patient-allergies"
                        className="patient-label"
                      >
                        Allergies
                      </label>
                      <textarea
                        id="patient-allergies"
                        className="patient-textarea"
                        placeholder="Medicine or food allergies"
                        value={values.allergies}
                        onChange={(e) => {
                          setOptionalSkipped(false)
                          updateField('allergies', e.target.value)
                        }}
                      />
                    </div>

                    <div className="patient-field">
                      <label
                        htmlFor="patient-medicines"
                        className="patient-label"
                      >
                        Current medicines
                      </label>
                      <textarea
                        id="patient-medicines"
                        className="patient-textarea"
                        placeholder="Medicines currently being taken"
                        value={values.currentMedicines}
                        onChange={(e) => {
                          setOptionalSkipped(false)
                          updateField('currentMedicines', e.target.value)
                        }}
                      />
                    </div>
                  </div>

                  <div className="patient-field">
                    <span className="patient-label">Blood group</span>
                    <div
                      className="patient-chips"
                      role="group"
                      aria-label="Blood group"
                    >
                      {BLOOD_GROUP_OPTIONS.map((group) => {
                        const isSelected = values.bloodGroup === group
                        return (
                          <button
                            key={group}
                            type="button"
                            aria-pressed={isSelected}
                            className={`patient-chip${
                              isSelected ? ' is-selected' : ''
                            }`}
                            onClick={() => {
                              setOptionalSkipped(false)
                              updateField('bloodGroup', isSelected ? '' : group)
                            }}
                          >
                            {group}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </section>

                <p className="patient-accuracy-note">
                  Incorrect details can affect your treatment.
                </p>
              </>
            )}

            {currentStep === 3 && (
              <>
                <div className="patient-review-summary">
                  <p className="patient-card-name">{values.fullName.trim()}</p>
                  <p className="patient-card-meta">
                    DOB: {values.dateOfBirth} • Gender: {values.gender}
                    {values.bloodGroup ? ` • Blood: ${values.bloodGroup}` : ''}
                  </p>
                  <p className="patient-card-meta">
                    {optionalSkipped
                      ? 'Optional health details skipped for now.'
                      : values.conditions.length > 0 ||
                          values.otherCondition.trim() ||
                          values.allergies.trim() ||
                          values.currentMedicines.trim()
                        ? 'Health details included for your doctor.'
                        : 'No extra health details added.'}
                  </p>
                </div>

                <div className="patient-field">
                  <label
                    htmlFor="patient-consent"
                    className="patient-consent-row"
                  >
                    <input
                      id="patient-consent"
                      name="messagingConsent"
                      type="checkbox"
                      className="patient-checkbox"
                      checked={values.messagingConsent}
                      onChange={(e) => {
                        setTouched((prev) => ({
                          ...prev,
                          messagingConsent: true,
                        }))
                        updateField('messagingConsent', e.target.checked)
                      }}
                      aria-invalid={Boolean(errors.messagingConsent)}
                      aria-describedby={
                        errors.messagingConsent
                          ? 'patient-consent-error'
                          : undefined
                      }
                    />
                    <span className="patient-consent-label">
                      I confirm I have permission to save this patient&apos;s
                      details and share them with the clinic for care and queue
                      updates.
                    </span>
                  </label>
                  {errors.messagingConsent && (
                    <p
                      id="patient-consent-error"
                      className="patient-field-error"
                      role="alert"
                    >
                      {errors.messagingConsent}
                    </p>
                  )}
                </div>
              </>
            )}

            {showLeavePrompt && (
              <div className="patient-leave-warning" role="alert">
                <p className="patient-leave-warning-text">
                  You have unsaved changes. Leave without saving this patient?
                </p>
                <div className="patient-card-actions">
                  <button
                    type="button"
                    className="patients-btn-outline"
                    onClick={() => setShowLeavePrompt(false)}
                  >
                    Keep editing
                  </button>
                  <button
                    type="button"
                    className="patients-btn-danger"
                    onClick={() => onCancel?.()}
                  >
                    Discard changes
                  </button>
                </div>
              </div>
            )}

            {/* Inline on laptop (bottom of card), fixed at bottom of screen on phone */}
            <div className="patient-wizard-actions">
              <button
                type="button"
                className="patients-btn-outline"
                onClick={handleBackClick}
                disabled={isSubmitting}
              >
                Back
              </button>

              {currentStep < 3 ? (
                <button
                  type="button"
                  className="patients-btn-primary"
                  onClick={handleNextClick}
                >
                  Next
                </button>
              ) : (
                <button
                  type="submit"
                  className="patients-btn-primary"
                  disabled={isSubmitting}
                >
                  {isSubmitting ? 'Saving...' : submitLabel}
                </button>
              )}
            </div>
          </div>
        </section>
      </div>
    </form>
  )
}
