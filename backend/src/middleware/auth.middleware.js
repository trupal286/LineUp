import jwt from 'jsonwebtoken'

export function getJwtSecret() {
  const secret = process.env.JWT_SECRET
  if (!secret) {
    throw new Error('JWT_SECRET environment variable is required.')
  }
  return secret
}

export function signAuthToken(payload) {
  return jwt.sign(payload, getJwtSecret(), {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  })
}

export function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || ''
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Authorization token is required.' })
  }

  const token = authHeader.slice(7).trim()
  if (!token) {
    return res.status(401).json({ message: 'Authorization token is required.' })
  }

  try {
    req.auth = jwt.verify(token, getJwtSecret())
    return next()
  } catch {
    return res.status(401).json({ message: 'Invalid or expired token.' })
  }
}
