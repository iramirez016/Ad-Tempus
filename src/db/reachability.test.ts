import test from 'node:test'
import assert from 'node:assert/strict'
import { isDatabaseReachable, markDatabaseUnavailable } from './index.ts'
import { ensureDatabaseSeeded } from './seed.ts'

test('isDatabaseReachable returns false cleanly when SQL_HOST Unix socket is missing', async () => {
  const prevHost = process.env.SQL_HOST
  const prevUser = process.env.SQL_USER
  const prevDb = process.env.SQL_DB_NAME
  const originalError = console.error
  const errorCalls: unknown[][] = []
  console.error = (...args: unknown[]) => {
    errorCalls.push(args)
  }

  try {
    process.env.SQL_HOST = '/app/cloudsql/non-existent-instance-socket'
    process.env.SQL_USER = 'appuser'
    process.env.SQL_DB_NAME = 'appdb'

    assert.equal(isDatabaseReachable(), false)
    const seeded = await ensureDatabaseSeeded()
    assert.equal(seeded, false)
    assert.equal(errorCalls.length, 0)
  } finally {
    console.error = originalError
    process.env.SQL_HOST = prevHost
    process.env.SQL_USER = prevUser
    process.env.SQL_DB_NAME = prevDb
  }
})

test('markDatabaseUnavailable suppresses repeated DB connection attempts during cooldown', () => {
  const prevHost = process.env.SQL_HOST
  const prevUser = process.env.SQL_USER
  const prevDb = process.env.SQL_DB_NAME
  try {
    process.env.SQL_HOST = '127.0.0.1'
    process.env.SQL_USER = 'appuser'
    process.env.SQL_DB_NAME = 'appdb'

    markDatabaseUnavailable('unit-test', new Error('connect ENOENT'))
    assert.equal(isDatabaseReachable(), false)
  } finally {
    process.env.SQL_HOST = prevHost
    process.env.SQL_USER = prevUser
    process.env.SQL_DB_NAME = prevDb
  }
})
