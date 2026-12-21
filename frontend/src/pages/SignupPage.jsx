import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import AuthFormField from '../components/AuthFormField'
import AuthTicketLayout from '../components/AuthTicketLayout'
import { saveAuthSession, signupRequest } from '../utils/authApi'
import {
  formatPhoneForApi,
  validateConsent,
  validateEmail,
  validateFullName,
  validatePassword,
  validatePhone,
  validateSignupForm,
} from '../utils/authValidation'

const FIELD_VALIDATORS = {
  fullName: validateFullName,
  phone: validatePhone,
  email: validateEmail,
  password: validatePassword,
  consent: validateConsent,
}

export default function SignupPage() {
  const navigate = useNavigate()
  const [formData, setFormData] = useState({
    fullName: '',
    phone: '',
    email: '',
    password: '',
    consent: false,
  })
  const [errors, setErrors] = useState({})
  const [touched, setTouched] = useState({})
  const [submitError, setSubmitError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  function handleChange(event) {
    const { name, type, value, checked } = event.target
    const nextValue = type === 'checkbox' ? checked : value
    setFormData((prev) => ({ ...prev, [name]: nextValue }))
    if (submitError) setSubmitError('')

    if (touched[name] || type === 'checkbox') {
      const validate = FIELD_VALIDATORS[name]
      const fieldError = validate ? validate(nextValue) : ''
      setErrors((prev) => ({ ...prev, [name]: fieldError }))
    }
  }

  function handleBlur(event) {
    const { name, type, value, checked } = event.target
    const currentValue = type === 'checkbox' ? checked : value
    setTouched((prev) => ({ ...prev, [name]: true }))
    const validate = FIELD_VALIDATORS[name]
    const fieldError = validate ? validate(currentValue) : ''
    setErrors((prev) => ({ ...prev, [name]: fieldError }))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    const validationErrors = validateSignupForm(formData)
    setTouched({
      fullName: true,
      phone: true,
      email: true,
      password: true,
      consent: true,
    })
    setErrors(validationErrors)
    setSubmitError('')

    if (Object.keys(validationErrors).length > 0) {
      return
    }

    setIsSubmitting(true)
    try {
      const response = await signupRequest({
        fullName: formData.fullName.trim(),
        phone: formatPhoneForApi(formData.phone),
        email: formData.email.trim(),
        password: formData.password,
        consent: formData.consent,
      })
      saveAuthSession(response)
      navigate('/patients/new', { state: { isFirstPatient: true } })
    } catch (error) {
      if (error.fieldErrors && Object.keys(error.fieldErrors).length > 0) {
        setErrors((prev) => ({ ...prev, ...error.fieldErrors }))
      }
      setSubmitError(
        error.message || 'Unable to create account. Please try again.',
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const ticketTop = (
    <p className="auth-single-note">
      <strong>Patient registration</strong> — Clinic accounts are managed by
      your admin.
    </p>
  )

  return (
    <AuthTicketLayout
      statusLabel="Patients Only"
      title="Create patient account"
      subtitle="Sign up to track your clinic queue token and receive turn alerts."
      ticketAriaLabel="Patient signup ticket"
      ticketTop={ticketTop}
      wideDesktop
    >
      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        {submitError && (
          <p className="auth-form-alert" role="alert">
            {submitError}
          </p>
        )}

        <div className="auth-form-grid">
          <AuthFormField
            id="signup-full-name"
            name="fullName"
            label="Full name"
            type="text"
            value={formData.fullName}
            onChange={handleChange}
            onBlur={handleBlur}
            placeholder="Riddhi Gandhi"
            autoComplete="name"
            error={errors.fullName}
          />

          <AuthFormField
            id="signup-phone"
            name="phone"
            label="Phone"
            type="tel"
            value={formData.phone}
            onChange={handleChange}
            onBlur={handleBlur}
            placeholder="+91 98765 43210"
            autoComplete="tel"
            inputMode="tel"
            error={errors.phone}
          />

          <AuthFormField
            id="signup-email"
            name="email"
            label="Email"
            type="email"
            value={formData.email}
            onChange={handleChange}
            onBlur={handleBlur}
            placeholder="you@example.com"
            autoComplete="email"
            inputMode="email"
            error={errors.email}
          />

          <AuthFormField
            id="signup-password"
            name="password"
            label="Password"
            value={formData.password}
            onChange={handleChange}
            onBlur={handleBlur}
            placeholder="At least 6 characters"
            autoComplete="new-password"
            error={errors.password}
            showPasswordToggle
          />
        </div>

        <div className="auth-field">
          <label htmlFor="signup-consent" className="auth-checkbox-row">
            <input
              id="signup-consent"
              name="consent"
              type="checkbox"
              className="auth-checkbox"
              checked={formData.consent}
              onChange={handleChange}
              onBlur={handleBlur}
              aria-invalid={Boolean(errors.consent)}
              aria-describedby={errors.consent ? 'signup-consent-error' : undefined}
            />
            <span className="auth-checkbox-label">
              I agree to receive queue status notifications and accept the
              patient privacy terms.
            </span>
          </label>
          {errors.consent && (
            <p id="signup-consent-error" className="auth-error" role="alert">
              {errors.consent}
            </p>
          )}
        </div>

        <button
          type="submit"
          className="auth-submit-btn"
          disabled={!formData.consent || isSubmitting}
        >
          {isSubmitting ? 'Signing up...' : 'Sign up'}
        </button>
      </form>

      <div className="auth-footer">
        Already have an account?{' '}
        <Link to="/login" className="auth-link">
          Log in
        </Link>
      </div>
    </AuthTicketLayout>
  )
}

