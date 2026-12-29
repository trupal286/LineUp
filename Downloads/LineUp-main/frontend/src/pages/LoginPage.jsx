import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import AuthFormField from '../components/AuthFormField'
import AuthTicketLayout from '../components/AuthTicketLayout'
import { loginRequest, saveAuthSession } from '../utils/authApi'
import {
  validateEmailOrPhone,
  validateLoginForm,
  validatePassword,
} from '../utils/authValidation'

const FIELD_VALIDATORS = {
  emailOrPhone: validateEmailOrPhone,
  password: validatePassword,
}

export default function LoginPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const nextPathRaw = searchParams.get('next') || ''
  const safeNextPath =
    nextPathRaw.startsWith('/') && !nextPathRaw.startsWith('//')
      ? nextPathRaw
      : ''
  const [role, setRole] = useState('patient')
  const [formData, setFormData] = useState({
    emailOrPhone: '',
    password: '',
  })
  const [errors, setErrors] = useState({})
  const [touched, setTouched] = useState({})
  const [submitError, setSubmitError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  function handleChange(event) {
    const { name, value } = event.target
    setFormData((prev) => ({ ...prev, [name]: value }))
    if (submitError) setSubmitError('')

    if (touched[name]) {
      const validate = FIELD_VALIDATORS[name]
      const fieldError = validate ? validate(value) : ''
      setErrors((prev) => ({ ...prev, [name]: fieldError }))
    }
  }

  function handleBlur(event) {
    const { name, value } = event.target
    setTouched((prev) => ({ ...prev, [name]: true }))
    const validate = FIELD_VALIDATORS[name]
    const fieldError = validate ? validate(value) : ''
    setErrors((prev) => ({ ...prev, [name]: fieldError }))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    const validationErrors = validateLoginForm(formData)
    setTouched({ emailOrPhone: true, password: true })
    setErrors(validationErrors)
    setSubmitError('')

    if (Object.keys(validationErrors).length > 0) {
      return
    }

    setIsSubmitting(true)
    try {
      const response = await loginRequest({
        role,
        emailOrPhone: formData.emailOrPhone.trim(),
        password: formData.password,
      })
      saveAuthSession(response)
      const isClinicStaff =
        response?.user?.role && response.user.role !== 'patient'
      if (isClinicStaff) {
        navigate(safeNextPath.startsWith('/clinic') ? safeNextPath : '/clinic', {
          replace: true,
        })
      } else {
        navigate(
          safeNextPath && !safeNextPath.startsWith('/clinic')
            ? safeNextPath
            : '/patients',
          { replace: true },
        )
      }
    } catch (error) {
      if (error.fieldErrors && Object.keys(error.fieldErrors).length > 0) {
        setErrors((prev) => ({ ...prev, ...error.fieldErrors }))
      }
      setSubmitError(error.message || 'Unable to log in. Please try again.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const ticketTop = (
    <div>
      <p className="auth-ticket-eyebrow">Sign in as</p>
      <div className="auth-role-toggle" role="group" aria-label="Account type">
        <button
          type="button"
          className={`auth-role-btn${role === 'patient' ? ' is-active' : ''}`}
          aria-pressed={role === 'patient'}
          onClick={() => {
            setRole('patient')
            setSubmitError('')
          }}
        >
          Patient
        </button>
        <button
          type="button"
          className={`auth-role-btn${role === 'clinic' ? ' is-active' : ''}`}
          aria-pressed={role === 'clinic'}
          onClick={() => {
            setRole('clinic')
            setSubmitError('')
          }}
        >
          Clinic
        </button>
      </div>
    </div>
  )

  return (
    <AuthTicketLayout
      statusLabel={role === 'patient' ? 'Patient Portal' : 'Clinic Portal'}
      title="Welcome back"
      subtitle={
        role === 'patient'
          ? 'Log in to check your live token and queue status.'
          : 'Log in to manage your clinic queue and active tokens.'
      }
      ticketAriaLabel="Login ticket"
      ticketTop={ticketTop}
    >
      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        {submitError && (
          <p className="auth-form-alert" role="alert">
            {submitError}
          </p>
        )}

        <AuthFormField
          id="login-identifier"
          name="emailOrPhone"
          label="Email or phone"
          type="text"
          value={formData.emailOrPhone}
          onChange={handleChange}
          onBlur={handleBlur}
          placeholder="you@example.com or +1 555 123 4567"
          autoComplete="username"
          error={errors.emailOrPhone}
        />

        <AuthFormField
          id="login-password"
          name="password"
          label="Password"
          value={formData.password}
          onChange={handleChange}
          onBlur={handleBlur}
          placeholder="Enter your password"
          autoComplete="current-password"
          error={errors.password}
          showPasswordToggle
        />

        <button
          type="submit"
          className="auth-submit-btn"
          disabled={isSubmitting}
        >
          {isSubmitting ? 'Logging in...' : 'Log in'}
        </button>
      </form>

      <div className="auth-footer">
        New patient?{' '}
        <Link to="/signup" className="auth-link">
          Create an account
        </Link>
      </div>
    </AuthTicketLayout>
  )
}

