const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const INDIAN_MOBILE_PATTERN = /^\d{10}$/

// TODO: confirm final format expected by backend & WhatsApp provider (e.g. +91XXXXXXXXXX vs 91XXXXXXXXXX vs XXXXXXXXXX)
export function normalizeIndianMobile(value = '') {
  const cleaned = String(value).trim().replace(/[\s\-().]/g, '')
  if (cleaned.startsWith('+91')) {
    return cleaned.slice(3)
  }
  const digitsOnly = cleaned.replace(/^\+/, '')
  if (digitsOnly.length === 12 && digitsOnly.startsWith('91')) {
    return digitsOnly.slice(2)
  }
  return digitsOnly
}

export function formatPhoneForApi(value = '') {
  return normalizeIndianMobile(value)
}

export function isValidEmail(value) {
  return EMAIL_PATTERN.test(value.trim())
}

export function isValidPhone(value) {
  return INDIAN_MOBILE_PATTERN.test(normalizeIndianMobile(value))
}

export function validateFullName(value) {
  const trimmed = value.trim()
  if (!trimmed) {
    return 'Full name is required.'
  }
  if (trimmed.length < 2) {
    return 'Enter at least 2 characters for your full name.'
  }
  return ''
}

export function validatePhone(value) {
  const trimmed = value.trim()
  if (!trimmed) {
    return 'Phone number is required.'
  }
  if (!isValidPhone(trimmed)) {
    return 'Enter a valid 10-digit mobile number.'
  }
  return ''
}

export function validateEmail(value) {
  const trimmed = value.trim()
  if (!trimmed) {
    return 'Email address is required.'
  }
  if (!isValidEmail(trimmed)) {
    return 'Enter a valid email address.'
  }
  return ''
}

export function validateEmailOrPhone(value) {
  const trimmed = value.trim()
  if (!trimmed) {
    return 'Email or phone number is required.'
  }
  if (!isValidEmail(trimmed) && !isValidPhone(trimmed)) {
    return 'Enter a valid email address or phone number.'
  }
  return ''
}

export function validatePassword(value) {
  if (!value) {
    return 'Password is required.'
  }
  if (value.length < 6) {
    return 'Password must be at least 6 characters.'
  }
  return ''
}

export function validateConsent(checked) {
  if (!checked) {
    return 'Please agree to the consent terms to create an account.'
  }
  return ''
}

export function validateLoginForm({ emailOrPhone, password }) {
  const errors = {}

  const identifierError = validateEmailOrPhone(emailOrPhone)
  if (identifierError) {
    errors.emailOrPhone = identifierError
  }

  const passwordError = validatePassword(password)
  if (passwordError) {
    errors.password = passwordError
  }

  return errors
}

export function validateSignupForm({ fullName, phone, email, password, consent }) {
  const errors = {}

  const fullNameError = validateFullName(fullName)
  if (fullNameError) {
    errors.fullName = fullNameError
  }

  const phoneError = validatePhone(phone)
  if (phoneError) {
    errors.phone = phoneError
  }

  const emailError = validateEmail(email)
  if (emailError) {
    errors.email = emailError
  }

  const passwordError = validatePassword(password)
  if (passwordError) {
    errors.password = passwordError
  }

  const consentError = validateConsent(consent)
  if (consentError) {
    errors.consent = consentError
  }

  return errors
}

