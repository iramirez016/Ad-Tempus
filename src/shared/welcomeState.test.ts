import test from 'node:test'
import assert from 'node:assert/strict'
import {
  persistWelcomeDismissed,
  shouldShowWelcome,
  WELCOME_DISMISSED_STORAGE_KEY,
} from './welcomeState'

test('shouldShowWelcome returns true for first-time users without autostart or dismissal', () => {
  assert.equal(shouldShowWelcome('', () => null), true)
  assert.equal(shouldShowWelcome('?movie=titan', () => null), true)
})

test('shouldShowWelcome returns false when autostart=1 is present', () => {
  assert.equal(shouldShowWelcome('?autostart=1', () => null), false)
  assert.equal(shouldShowWelcome('?foo=bar&autostart=1', () => null), false)
})

test('shouldShowWelcome returns false after dismissal is persisted', () => {
  const store = new Map<string, string>()
  persistWelcomeDismissed((k, v) => store.set(k, v))
  assert.equal(store.get(WELCOME_DISMISSED_STORAGE_KEY), '1')
  assert.equal(shouldShowWelcome('', (k) => store.get(k) ?? null), false)
})
