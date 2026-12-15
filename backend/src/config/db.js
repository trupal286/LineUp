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

/**
 * Shared PostgreSQL connection pool for Supabase / PostgreSQL.
 */
export const pool = new Pool({
  connectionString,
  ssl: useSsl ? { rejectUnauthorized: false } : false,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
})

pool.on('error', (err) => {
  console.error('Unexpected PostgreSQL pool error:', err)
})

/**
 * Run a parameterized SQL query against the pool.
 */
export function query(text, params) {
  return pool.query(text, params)
}

/**
 * Execute a callback inside a database transaction.
 */
export async function withTransaction(callback) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await callback(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

/**
 * Verify database connectivity on startup or health check.
 */
export async function checkDbConnection() {
  await pool.query('SELECT 1')
}
