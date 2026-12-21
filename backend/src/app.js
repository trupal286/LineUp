import cors from 'cors'
import express from 'express'
import { checkDbConnection } from './config/db.js'
import appointmentsRoutes from './routes/appointments.routes.js'
import authRoutes from './routes/auth.routes.js'
import clinicRoutes from './routes/clinic.routes.js'
import patientsRoutes from './routes/patients.routes.js'
import slotsRoutes from './routes/slots.routes.js'
import tokensRoutes from './routes/tokens.routes.js'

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
      'GET /api/patients',
      'POST /api/patients',
      'PUT /api/patients/:id',
      'DELETE /api/patients/:id',
      'GET /api/slots',
      'POST /api/slots/generate',
      'GET /api/appointments',
      'POST /api/appointments',
      'PATCH /api/appointments/:id/cancel',
      'GET /api/tokens/my',
      'POST /api/tokens/:id/check-in',
      'PATCH /api/tokens/:id/priority',
      'GET /api/clinic/dashboard',
      'POST /api/clinic/queue/call-next',
      'POST /api/clinic/queue/no-show',
      'POST /api/clinic/queue/finish',
      'POST /api/clinic/walk-in',
      'PATCH /api/clinic/settings',
      'GET /api/clinic/slots',
      'POST /api/clinic/slots',
      'PATCH /api/clinic/slots/:id',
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
app.use('/api/patients', patientsRoutes)
app.use('/api/slots', slotsRoutes)
app.use('/api/appointments', appointmentsRoutes)
app.use('/api/tokens', tokensRoutes)
app.use('/api/clinic', clinicRoutes)

app.use((_req, res) => {
  res.status(404).json({ message: 'Route not found.' })
})

app.use((err, _req, res, _next) => {
  console.error('Unhandled error:', err)
  res.status(500).json({ message: 'Internal server error.' })
})

export default app
