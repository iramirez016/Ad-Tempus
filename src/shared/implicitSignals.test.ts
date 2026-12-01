import test from 'node:test'
import assert from 'node:assert/strict'
import {
  computeBehavioralBlendAdjustment,
  computeBehavioralDrift,
  EMPTY_IMPLICIT_SIGNALS,
  getShowtimeWindowFromIso,
  recordBookingSignal,
} from './implicitSignals.ts'
import { DEFAULT_GUIDE_PREFERENCES } from './scorer.ts'
import type { GuidePreferencesDTO } from './types.ts'

function makePrefs(): GuidePreferencesDTO {
  return {
    ...DEFAULT_GUIDE_PREFERENCES,
    seatPreference: 'middle',
    preferredExperiences: ['IMAX'],
    favoriteGenres: ['Sci-Fi'],
    answeredSteps: { seats: true, genres: true, experience: true, context: true },
    status: 'completed',
  }
}

test('getShowtimeWindowFromIso classifies matinee, evening, and late-night correctly', () => {
  assert.equal(getShowtimeWindowFromIso('2026-12-01T15:30:00'), 'matinee')
  assert.equal(getShowtimeWindowFromIso('2026-12-01T19:15:00'), 'evening')
  assert.equal(getShowtimeWindowFromIso('2026-12-01T21:30:00'), 'late-night')
})

test('detects behavioral drift after 2+ divergent bookings and stops after dismissal', () => {
  const prefs = makePrefs()
  let signals = { ...EMPTY_IMPLICIT_SIGNALS }

  signals = recordBookingSignal(signals, {
    experience: 'Dolby Cinema',
    seatZone: 'back',
    seatAlignment: 'aisle',
    genre: 'Sci-Fi',
    showtimeWindow: 'evening',
  })
  assert.equal(computeBehavioralDrift(prefs, signals), null)

  signals = recordBookingSignal(signals, {
    experience: 'Dolby Cinema',
    seatZone: 'back',
    seatAlignment: 'aisle',
    genre: 'Sci-Fi',
    showtimeWindow: 'evening',
  })

  const drift = computeBehavioralDrift(prefs, signals)
  assert.ok(drift !== null)
  assert.equal(drift.suggestedExperience, 'Dolby Cinema')
  assert.equal(drift.suggestedSeatZone, 'back')
  assert.match(drift.message, /Update your Guide preferences\?/)
  assert.ok(drift.updatedPreferences.preferredExperiences.includes('Dolby Cinema'))
  assert.equal(drift.updatedPreferences.seatPreference, 'back')

  // Dismissing the suggestion prevents re-prompting for the same signature
  const dismissedSignals = { ...signals, dismissedPromptSignature: drift.signature }
  assert.equal(computeBehavioralDrift(prefs, dismissedSignals), null)
})

test('never suggests 4DX drift when avoidMotion4DX hard filter is enabled', () => {
  const prefs = makePrefs()
  prefs.hardFilters.avoidMotion4DX = true
  let signals = { ...EMPTY_IMPLICIT_SIGNALS }
  signals = recordBookingSignal(signals, {
    experience: '4DX',
    seatZone: 'middle',
    seatAlignment: 'center',
    genre: 'Sci-Fi',
    showtimeWindow: 'evening',
  })
  signals = recordBookingSignal(signals, {
    experience: '4DX',
    seatZone: 'middle',
    seatAlignment: 'center',
    genre: 'Sci-Fi',
    showtimeWindow: 'evening',
  })
  assert.equal(computeBehavioralDrift(prefs, signals), null)
})

test('computes bounded behavioral blend adjustment from booking history', () => {
  let signals = { ...EMPTY_IMPLICIT_SIGNALS }
  signals = recordBookingSignal(signals, {
    experience: 'Dolby Cinema',
    seatZone: 'back',
    seatAlignment: 'center',
    genre: 'Drama',
    showtimeWindow: 'matinee',
  })
  signals = recordBookingSignal(signals, {
    experience: 'Dolby Cinema',
    seatZone: 'back',
    seatAlignment: 'center',
    genre: 'Drama',
    showtimeWindow: 'matinee',
  })

  const blend = computeBehavioralBlendAdjustment({
    signals,
    experience: 'Dolby Cinema',
    movieGenre: 'Drama',
    showtimeWindow: 'matinee',
  })
  assert.ok(blend.delta > 0 && blend.delta <= 5)
  assert.ok(blend.reason !== null)
})
