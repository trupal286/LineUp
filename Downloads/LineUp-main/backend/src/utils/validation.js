const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE_DIGITS_PATTERN = /^\d{10,15}$/
const ALLOWED_LANGUAGES = new Set(['en', 'hi', 'gu'])
const ALLOWED_GENDERS = new Set(['male', 'female', 'other'])
const ALLOWED_LOGIN_ROLES = new Set([
  'patient',
  'clinic',
  'admin',
  'receptionist',
  'doctor',
])

export function normalizePhone(value = '') {
  return String(value).trim().replace(/[\s\-().+]/g, '')
}

export function normalizeEmail(value = '') {
  return String(value).trim().toLowerCase()
}

export function isValidEmail(value) {
  return EMAIL_PATTERN.test(normalizeEmail(value))
}

export function isValidPhone(value) {
  return PHONE_DIGITS_PATTERN.test(normalizePhone(value))
}

export function validateSignupPayload(body = {}) {
  const errors = {}

  const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : ''
  const phone = normalizePhone(body.phone)
  const email =
    typeof body.email === 'string' && body.email.trim() !== ''
      ? normalizeEmail(body.email)
      : null
  const password = typeof body.password === 'string' ? body.password : ''
  const consent = Boolean(body.consent)
  const preferredLanguage =
    typeof body.preferredLanguage === 'string' && body.preferredLanguage.trim()
      ? body.preferredLanguage.trim().toLowerCase()
      : 'en'
  const gender =
    typeof body.gender === 'string' && body.gender.trim()
      ? body.gender.trim().toLowerCase()
      : null
  const dateOfBirth =
    typeof body.dateOfBirth === 'string' && body.dateOfBirth.trim()
      ? body.dateOfBirth.trim()
      : null
  const clinicId =
    typeof body.clinicId === 'string' && body.clinicId.trim()
      ? body.clinicId.trim()
      : null

  if (!fullName) {
    errors.fullName = 'Full name is required.'
  } else if (fullName.length < 2) {
    errors.fullName = 'Enter at least 2 characters for your full name.'
  } else if (fullName.length > 120) {
    errors.fullName = 'Full name must be 120 characters or fewer.'
  }

  if (!phone) {
    errors.phone = 'Phone number is required.'
  } else if (!PHONE_DIGITS_PATTERN.test(phone)) {
    errors.phone = 'Enter a valid phone number (10 to 15 digits).'
  }

  if (!email) {
    errors.email = 'Email address is required.'
  } else if (!EMAIL_PATTERN.test(email) || email.length > 255) {
    errors.email = 'Enter a valid email address.'
  }

  if (!password) {
    errors.password = 'Password is required.'
  } else if (password.length < 6) {
    errors.password = 'Password must be at least 6 characters.'
  }

  if (!consent) {
    errors.consent = 'Please agree to the consent terms to create an account.'
  }

  if (!ALLOWED_LANGUAGES.has(preferredLanguage)) {
    errors.preferredLanguage = 'Preferred language must be en, hi, or gu.'
  }

  if (gender && !ALLOWED_GENDERS.has(gender)) {
    errors.gender = 'Gender must be male, female, or other.'
  }

  return {
    errors,
    data: {
      fullName,
      phone,
      email,
      password,
      consent,
      preferredLanguage,
      gender,
      dateOfBirth,
      clinicId,
    },
  }
}

export function validateLoginPayload(body = {}) {
  const errors = {}

  const rawIdentifier =
    typeof body.emailOrPhone === 'string' ? body.emailOrPhone.trim() : ''
  const password = typeof body.password === 'string' ? body.password : ''
  const role =
    typeof body.role === 'string' && body.role.trim()
      ? body.role.trim().toLowerCase()
      : null

  const isEmail = rawIdentifier.includes('@')
  const identifier = isEmail
    ? normalizeEmail(rawIdentifier)
    : normalizePhone(rawIdentifier)

  if (!rawIdentifier) {
    errors.emailOrPhone = 'Email or phone number is required.'
  } else if (isEmail && !EMAIL_PATTERN.test(identifier)) {
    errors.emailOrPhone = 'Enter a valid email address or phone number.'
  } else if (!isEmail && !PHONE_DIGITS_PATTERN.test(identifier)) {
    errors.emailOrPhone = 'Enter a valid email address or phone number.'
  }

  if (!password) {
    errors.password = 'Password is required.'
  } else if (password.length < 6) {
    errors.password = 'Password must be at least 6 characters.'
  }

  if (role && !ALLOWED_LOGIN_ROLES.has(role)) {
    errors.role = 'Invalid account role.'
  }

  return {
    errors,
    data: {
      isEmail,
      identifier,
      password,
      role,
    },
  }
}
