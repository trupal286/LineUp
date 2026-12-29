const API_BASE_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')
const AUTH_TOKEN_KEY = 'lineup_auth_token'
const AUTH_SESSION_KEY = 'lineup_auth_session'

async function fetchWithRetry(url, fetchOptions, { retryOnServer500 = false } = {}) {
  const maxAttempts = 3
  let lastNetworkError = null

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const response = await fetch(url, fetchOptions)
      const isProxyTransient =
        response.status === 502 ||
        response.status === 503 ||
        response.status === 504 ||
        (response.status === 500 &&
          (retryOnServer500 ||
            !response.headers.get('content-type')?.includes('application/json')))

      if (isProxyTransient && attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 300 * attempt))
        continue
      }

      return response
    } catch (err) {
      lastNetworkError = err
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 300 * attempt))
      }
    }
  }

  throw lastNetworkError
}

async function request(path, options = {}) {
  const { headers = {}, retryOnServer500 = false, ...rest } = options
  let response

  try {
    response = await fetchWithRetry(
      `${API_BASE_URL}${path}`,
      {
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        ...rest,
      },
      { retryOnServer500 },
    )
  } catch {
    const error = new Error(
      'Cannot reach the LineUp server. Make sure the backend is running.',
    )
    error.status = 0
    error.fieldErrors = {}
    throw error
  }

  let data = null
  try {
    data = await response.json()
  } catch {
    data = null
  }

  if (!response.ok) {
    const error = new Error(data?.message || 'Request failed.')
    error.status = response.status
    error.fieldErrors = data?.errors || {}
    throw error
  }

  return data
}

export function signupRequest(payload) {
  return request('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function loginRequest(payload) {
  return request('/api/auth/login', {
    method: 'POST',
    retryOnServer500: true,
    body: JSON.stringify(payload),
  })
}

export function getMeRequest(token) {
  return request('/api/auth/me', {
    method: 'GET',
    retryOnServer500: true,
    headers: {
      Authorization: `Bearer ${token}`,
    },
  })
}

export function saveAuthSession({ token, user, patient = null, clinicStaff = [] }) {
  if (!token || !user) return
  // Use sessionStorage so separate tabs (e.g. Patient vs Clinic Admin) stay isolated.
  sessionStorage.setItem(AUTH_TOKEN_KEY, token)
  sessionStorage.setItem(
    AUTH_SESSION_KEY,
    JSON.stringify({ user, patient, clinicStaff, verifiedAt: Date.now() }),
  )
}

export function getAuthSession() {
  const token = sessionStorage.getItem(AUTH_TOKEN_KEY)
  if (!token) return null

  try {
    const rawSession = sessionStorage.getItem(AUTH_SESSION_KEY)
    const parsed = rawSession ? JSON.parse(rawSession) : {}
    return {
      token,
      user: parsed.user || null,
      patient: parsed.patient || null,
      clinicStaff: parsed.clinicStaff || [],
      verifiedAt: parsed.verifiedAt || 0,
    }
  } catch {
    return {
      token,
      user: null,
      patient: null,
      clinicStaff: [],
      verifiedAt: 0,
    }
  }
}

export function clearAuthSession() {
  sessionStorage.removeItem(AUTH_TOKEN_KEY)
  sessionStorage.removeItem(AUTH_SESSION_KEY)
  // Clean up any legacy shared localStorage keys from older builds.
  localStorage.removeItem(AUTH_TOKEN_KEY)
  localStorage.removeItem(AUTH_SESSION_KEY)
}

export function handleUnauthorizedError(error, navigate) {
  if (error?.status === 401) {
    clearAuthSession()
    if (typeof navigate === 'function') {
      navigate('/login', { replace: true })
    }
    return true
  }
  return false
}
