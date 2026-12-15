import 'dotenv/config'
import app from './app.js'
import { checkDbConnection, pool } from './config/db.js'

const PORT = Number(process.env.PORT) || 5000

async function startServer() {
  try {
    await checkDbConnection()
    console.log('PostgreSQL database connected.')
  } catch (error) {
    console.warn(
      'Database connection check failed on startup:',
      error.message,
    )
  }

  const server = app.listen(PORT, () => {
    console.log(`LineUp backend listening on http://localhost:${PORT}`)
  })

  const shutdown = async () => {
    server.close(async () => {
      await pool.end()
      process.exit(0)
    })
  }

  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

startServer()
