import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import AuthFormField from '../components/AuthFormField'
import AuthTicketLayout from '../components/AuthTicketLayout'
import {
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

  function handleChange(event) {
    const { name, type, value, checked } = event.target
    const nextValue = type === 'checkbox' ? checked : value
    setFormData((prev) => ({ ...prev, [name]: nextValue }))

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

  function handleSubmit(event) {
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

    if (Object.keys(validationErrors).length > 0) {
      return
    }

    console.log('Signup form submitted:', {
      role: 'patient',
      fullName: formData.fullName.trim(),
      phone: formData.phone.trim(),
      email: formData.email.trim(),
      password: formData.password,
      consent: formData.consent,
    })

    navigate('/my-token')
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
          disabled={!formData.consent}
        >
          Sign up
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

