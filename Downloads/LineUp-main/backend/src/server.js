import 'dotenv/config'
import app from './app.js'
import { checkDbConnection, pool } from './config/db.js'
import { ensureFixedClinicAccount } from './config/seedClinic.js'
import { startNotificationWorker } from './services/notificationWorker.js'

const PORT = Number(process.env.PORT) || 5000
let stopNotificationWorker = () => {}

async function initializeDatabase() {
  try {
    await checkDbConnection()
    console.log('PostgreSQL database connected.')
    const seeded = await ensureFixedClinicAccount()
    console.log(`Fixed clinic login ready (${seeded.email}).`)
    stopNotificationWorker = startNotificationWorker()
  } catch (error) {
    console.warn(
      'Database initialization check failed on startup:',
      error.message,
    )
  }
}

const server = app.listen(PORT, () => {
  console.log(`LineUp backend listening on http://localhost:${PORT}`)
  initializeDatabase()
})

// Keep HTTP keep-alive longer than Vite's proxy idle reuse window to avoid ECONNRESET.
server.keepAliveTimeout = 65000
server.headersTimeout = 66000

const shutdown = async () => {
  stopNotificationWorker()
  server.close(async () => {
    await pool.end()
    process.exit(0)
  })
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
