import test from 'node:test'
import assert from 'node:assert/strict'
import { evaluateProfileSyncOnAuth } from './profileSync.ts'
import { DEFAULT_GUIDE_PREFERENCES } from './scorer.ts'
import type { GuidePreferencesDTO, UserProfileDTO } from './types.ts'

function makeCloudProfile(prefs: GuidePreferencesDTO): UserProfileDTO {
  return {
    uid: 'u1',
    email: 'alex@example.com',
    displayName: 'Alex',
    location: { city: 'San Francisco', region: 'CA', postalCode: '94103', searchRadius: 15 },
    seatPreference: prefs.seatPreference,
    seatAlignment: prefs.seatAlignment,
    favoriteGenres: prefs.favoriteGenres,
    preferredExperiences: prefs.preferredExperiences,
    preferencesStatus: prefs.status,
    guidePreferences: prefs,
    themePreference: 'automatic',
  }
}

test('auto-uploads local preferences when cloud profile is unconfigured', () => {
  const local: GuidePreferencesDTO = {
    ...DEFAULT_GUIDE_PREFERENCES,
    seatPreference: 'back',
    status: 'completed',
    answeredSteps: { seats: true, genres: false, experience: false, context: false },
  }
  const cloud = makeCloudProfile({ ...DEFAULT_GUIDE_PREFERENCES, status: 'unconfigured' })
  const res = evaluateProfileSyncOnAuth(local, cloud)
  assert.equal(res.promptRequired, false)
  assert.equal(res.autoSyncTarget, 'upload-local')
})

test('auto-applies cloud preferences when local browser is unconfigured', () => {
  const local = { ...DEFAULT_GUIDE_PREFERENCES, status: 'unconfigured' as const }
  const cloudPrefs: GuidePreferencesDTO = {
    ...DEFAULT_GUIDE_PREFERENCES,
    seatPreference: 'front',
    favoriteGenres: ['Drama'],
    status: 'completed',
    answeredSteps: { seats: true, genres: true, experience: false, context: false },
  }
  const res = evaluateProfileSyncOnAuth(local, makeCloudProfile(cloudPrefs))
  assert.equal(res.promptRequired, false)
  assert.equal(res.autoSyncTarget, 'apply-cloud')
})

test('prompts user to choose when local and cloud preferences both exist and differ', () => {
  const local: GuidePreferencesDTO = {
    ...DEFAULT_GUIDE_PREFERENCES,
    seatPreference: 'back',
    favoriteGenres: ['Sci-Fi'],
    status: 'completed',
    answeredSteps: { seats: true, genres: true, experience: false, context: false },
  }
  const cloudPrefs: GuidePreferencesDTO = {
    ...DEFAULT_GUIDE_PREFERENCES,
    seatPreference: 'front',
    favoriteGenres: ['Drama'],
    status: 'completed',
    answeredSteps: { seats: true, genres: true, experience: false, context: false },
  }
  const res = evaluateProfileSyncOnAuth(local, makeCloudProfile(cloudPrefs))
  assert.equal(res.promptRequired, true)
  assert.equal(res.autoSyncTarget, 'none')
  assert.match(res.localSummary, /BACK rows/)
  assert.match(res.cloudSummary, /FRONT rows/)
})
