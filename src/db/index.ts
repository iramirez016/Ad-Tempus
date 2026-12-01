import fs from 'node:fs'
import path from 'node:path'
import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import * as schema from './schema.ts'

declare global {
  var _postgresPool: Pool | undefined
}

let dbUnavailableUntil = 0

export function isDatabaseReachable(): boolean {
  const host = process.env.SQL_HOST
  const user = process.env.SQL_USER
  const database = process.env.SQL_DB_NAME
  if (!host || !user || !database) return false
  if (Date.now() < dbUnavailableUntil) return false

  if (host.startsWith('/') && !fs.existsSync(path.join(host, '.s.PGSQL.5432'))) {
    dbUnavailableUntil = Date.now() + 60_000
    return false
  }
  return true
}

export function markDatabaseUnavailable(_scope: string, _error: unknown): void {
  dbUnavailableUntil = Date.now() + 60_000
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 10,
      connectionTimeoutMillis: 15000,
    })

    global._postgresPool.on('error', (err) => {
      markDatabaseUnavailable('pool', err)
    })
  }
  return global._postgresPool
}

export const pool = createPool()
export const db = drizzle(pool, { schema })
