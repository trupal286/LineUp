import { useState } from 'react'

/**
 * Reusable form field with inline validation error and optional password toggle.
 */
export default function AuthFormField({
  id,
  name,
  label,
  type = 'text',
  value,
  onChange,
  onBlur,
  placeholder,
  autoComplete,
  inputMode,
  error,
  showPasswordToggle = false,
}) {
  const [isPasswordVisible, setIsPasswordVisible] = useState(false)
  const resolvedType = showPasswordToggle
    ? isPasswordVisible
      ? 'text'
      : 'password'
    : type
  const errorId = `${id}-error`

  return (
    <div className="auth-field">
      <label htmlFor={id} className="auth-label">
        {label}
      </label>

      <div className="auth-input-wrap">
        <input
          id={id}
          name={name}
          type={resolvedType}
          value={value}
          onChange={onChange}
          onBlur={onBlur}
          placeholder={placeholder}
          autoComplete={autoComplete}
          inputMode={inputMode}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          className={`auth-input${showPasswordToggle ? ' has-toggle' : ''}${
            error ? ' is-error' : ''
          }`}
        />

        {showPasswordToggle && (
          <button
            type="button"
            className="auth-password-toggle"
            onClick={() => setIsPasswordVisible((prev) => !prev)}
            aria-label={isPasswordVisible ? 'Hide password' : 'Show password'}
            aria-pressed={isPasswordVisible}
          >
            {isPasswordVisible ? 'Hide' : 'Show'}
          </button>
        )}
      </div>

      {error && (
        <p id={errorId} className="auth-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

