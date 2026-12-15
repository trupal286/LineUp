import cors from 'cors'
import express from 'express'
import { checkDbConnection } from './config/db.js'
import authRoutes from './routes/auth.routes.js'

const app = express()

const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean)

app.use(
  cors({
    origin: allowedOrigins.length === 1 ? allowedOrigins[0] : allowedOrigins,
    credentials: true,
  }),
)
app.use(express.json())

app.get('/', (_req, res) => {
  res.status(200).json({
    service: 'LineUp API',
    status: 'ok',
    endpoints: [
      'GET /api/health',
      'POST /api/auth/signup',
      'POST /api/auth/login',
      'GET /api/auth/me',
    ],
  })
})

app.get('/api/health', async (_req, res) => {
  try {
    await checkDbConnection()
    return res.status(200).json({ status: 'ok', database: 'connected' })
  } catch (error) {
    return res.status(503).json({
      status: 'error',
      database: 'disconnected',
      message: error.message,
    })
  }
})

app.use('/api/auth', authRoutes)

app.use((_req, res) => {
  res.status(404).json({ message: 'Route not found.' })
})

app.use((err, _req, res, _next) => {
  console.error('Unhandled error:', err)
  res.status(500).json({ message: 'Internal server error.' })
})

export default app
