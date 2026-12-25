import dotenv from 'dotenv'
import pg from 'pg'

dotenv.config({ path: new URL('../../.env', import.meta.url) })

const { Pool } = pg

const connectionString = process.env.DATABASE_URL

if (!connectionString) {
  throw new Error('DATABASE_URL environment variable is required.')
}

const useSsl =
  process.env.DB_SSL === 'true' ||
  connectionString.includes('supabase.co') ||
  connectionString.includes('supabase.com')

const TRANSIENT_ERROR_CODES = new Set([
  'ECONNRESET',
  'ETIMEDOUT',
  'EPIPE',
  'ENETRESET',
  'ECONNREFUSED',
  '57P01',
  '57P02',
  '57P03',
  '08003',
  '08006',
])

function isTransientConnectionError(error) {
  if (!error) return false
  if (TRANSIENT_ERROR_CODES.has(error.code)) return true
  const message = String(error.message || '')
  return (
    message.includes('Connection terminated unexpectedly') ||
    message.includes('Client has encountered a connection error') ||
    message.includes('Connection timeout') ||
    message.includes('ECONNRESET')
  )
}

/**
 * Shared PostgreSQL connection pool for Supabase / PostgreSQL.
 */
export const pool = new Pool({
  connectionString,
  ssl: useSsl ? { rejectUnauthorized: false } : false,
  max: 10,
  idleTimeoutMillis: 20000,
  connectionTimeoutMillis: 15000,
  keepAlive: true,
  keepAliveInitialDelayMillis: 10000,
})

pool.on('error', (err) => {
  console.error('Unexpected PostgreSQL pool error:', err.message)
})

/**
 * Run a parameterized SQL query against the pool, retrying up to 2 times if
 * an idle or cold remote connection drops transiently.
 */
export async function query(text, params) {
  const maxAttempts = 3
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await pool.query(text, params)
    } catch (error) {
      if (attempt < maxAttempts && isTransientConnectionError(error)) {
        await new Promise((resolve) => setTimeout(resolve, 150 * attempt))
        continue
      }
      throw error
    }
  }
}

/**
 * Execute a callback inside a database transaction.
 */
export async function withTransaction(callback) {
  const client = await pool.connect()
  const onClientError = (err) => {
    console.error('PostgreSQL transaction client error:', err.message)
  }
  client.on('error', onClientError)

  let releaseError = false
  try {
    await client.query('BEGIN')
    const result = await callback(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    releaseError = error
    try {
      await client.query('ROLLBACK')
    } catch {
      // Ignore rollback errors when the socket was already dropped.
    }
    throw error
  } finally {
    client.off('error', onClientError)
    client.release(Boolean(releaseError))
  }
}

/**
 * Verify database connectivity on startup or health check.
 */
export async function checkDbConnection() {
  await query('SELECT 1')
}
