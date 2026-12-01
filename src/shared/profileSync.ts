import { DEFAULT_GUIDE_PREFERENCES } from './scorer.ts'
import type {
  ExperienceType,
  GuidePreferencesDTO,
  MustHaveCategory,
  ShowtimeWindow,
  UserProfileDTO,
} from './types.ts'

const VALID_EXPERIENCES: ExperienceType[] = ['IMAX', 'Dolby Cinema', '4DX', 'RPX', 'Standard']
const VALID_MUST_HAVE: MustHaveCategory[] = ['none', 'seats', 'genres', 'experience', 'context']
const VALID_WINDOWS: ShowtimeWindow[] = ['any', 'matinee', 'evening', 'late-night']

export function normalizeGuidePreferences(
  raw?: Partial<GuidePreferencesDTO> | null,
): GuidePreferencesDTO {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_GUIDE_PREFERENCES,
      favoriteGenres: [],
      preferredExperiences: [],
      hardFilters: { ...DEFAULT_GUIDE_PREFERENCES.hardFilters },
      context: { ...DEFAULT_GUIDE_PREFERENCES.context },
      answeredSteps: { ...DEFAULT_GUIDE_PREFERENCES.answeredSteps },
    }
  }

  const seatPreference =
    raw.seatPreference === 'front' || raw.seatPreference === 'middle' || raw.seatPreference === 'back'
      ? raw.seatPreference
      : 'middle'

  const seatAlignment =
    raw.seatAlignment === 'center' ||
    raw.seatAlignment === 'aisle' ||
    raw.seatAlignment === 'accessible'
      ? raw.seatAlignment
      : 'center'

  const favoriteGenres = Array.isArray(raw.favoriteGenres)
    ? raw.favoriteGenres.filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
    : []

  const preferredExperiences = Array.isArray(raw.preferredExperiences)
    ? raw.preferredExperiences.filter((e): e is ExperienceType =>
        VALID_EXPERIENCES.includes(e as ExperienceType),
      )
    : []

  const status =
    raw.status === 'completed' || raw.status === 'skipped' ? raw.status : 'unconfigured'

  const hardFilters = {
    requireWheelchairCompanion: Boolean(raw.hardFilters?.requireWheelchairCompanion),
    requireClosedCaptioning: Boolean(raw.hardFilters?.requireClosedCaptioning),
    requireAudioDescription: Boolean(raw.hardFilters?.requireAudioDescription),
    avoidMotion4DX: Boolean(raw.hardFilters?.avoidMotion4DX),
  }

  const mustHaveCategory: MustHaveCategory = VALID_MUST_HAVE.includes(
    raw.mustHaveCategory as MustHaveCategory,
  )
    ? (raw.mustHaveCategory as MustHaveCategory)
    : 'none'

  const context = {
    maxTicketPriceCents:
      typeof raw.context?.maxTicketPriceCents === 'number' && raw.context.maxTicketPriceCents > 0
        ? raw.context.maxTicketPriceCents
        : null,
    feeSensitivity:
      raw.context?.feeSensitivity === 'low' ||
      raw.context?.feeSensitivity === 'balanced' ||
      raw.context?.feeSensitivity === 'strict'
        ? raw.context.feeSensitivity
        : 'balanced',
    preferredCity:
      typeof raw.context?.preferredCity === 'string' && raw.context.preferredCity.trim()
        ? raw.context.preferredCity.trim()
        : 'All Locations',
    maxDistanceMiles:
      typeof raw.context?.maxDistanceMiles === 'number' && raw.context.maxDistanceMiles > 0
        ? raw.context.maxDistanceMiles
        : 15,
    showtimeWindow: VALID_WINDOWS.includes(raw.context?.showtimeWindow as ShowtimeWindow)
      ? (raw.context?.showtimeWindow as ShowtimeWindow)
      : 'any',
  }

  const defaultStepFlag = status === 'completed'
  const answeredSteps = {
    seats:
      typeof raw.answeredSteps?.seats === 'boolean' ? raw.answeredSteps.seats : defaultStepFlag,
    genres:
      typeof raw.answeredSteps?.genres === 'boolean'
        ? raw.answeredSteps.genres
        : defaultStepFlag && favoriteGenres.length > 0,
    experience:
      typeof raw.answeredSteps?.experience === 'boolean'
        ? raw.answeredSteps.experience
        : defaultStepFlag && preferredExperiences.length > 0,
    context:
      typeof raw.answeredSteps?.context === 'boolean' ? raw.answeredSteps.context : false,
  }

  return {
    seatPreference,
    seatAlignment,
    favoriteGenres,
    preferredExperiences,
    hardFilters,
    mustHaveCategory,
    context,
    answeredSteps,
    status,
  }
}

export function extractCloudPreferences(profile: UserProfileDTO): GuidePreferencesDTO {
  if (profile.guidePreferences) {
    return normalizeGuidePreferences(profile.guidePreferences)
  }
  return normalizeGuidePreferences({
    seatPreference: profile.seatPreference,
    seatAlignment: profile.seatAlignment,
    favoriteGenres: profile.favoriteGenres,
    preferredExperiences: profile.preferredExperiences,
    status: profile.preferencesStatus,
  })
}

export function formatPreferenceSummary(prefs: GuidePreferencesDTO): string {
  if (prefs.status === 'skipped') return 'Default Score (75/100 · Skipped)'
  if (prefs.status === 'unconfigured') return 'Not configured'
  const parts: string[] = [
    `${prefs.seatPreference.toUpperCase()} rows (${prefs.seatAlignment})`,
    prefs.favoriteGenres.length > 0 ? prefs.favoriteGenres.join(', ') : 'Any genre',
    prefs.preferredExperiences.length > 0 ? prefs.preferredExperiences.join(', ') : 'Any format',
  ]
  if (prefs.context.showtimeWindow !== 'any') {
    parts.push(prefs.context.showtimeWindow)
  }
  if (prefs.mustHaveCategory !== 'none') {
    parts.push(`Must-Have: ${prefs.mustHaveCategory}`)
  }
  return parts.join(' · ')
}

function stablePrefsSignature(prefs: GuidePreferencesDTO): string {
  return JSON.stringify({
    seatPreference: prefs.seatPreference,
    seatAlignment: prefs.seatAlignment,
    favoriteGenres: [...prefs.favoriteGenres].sort(),
    preferredExperiences: [...prefs.preferredExperiences].sort(),
    hardFilters: prefs.hardFilters,
    mustHaveCategory: prefs.mustHaveCategory,
    context: prefs.context,
    answeredSteps: prefs.answeredSteps,
    status: prefs.status,
  })
}

export interface ProfileSyncDecision {
  promptRequired: boolean
  autoSyncTarget: 'none' | 'upload-local' | 'apply-cloud'
  localPrefs: GuidePreferencesDTO
  cloudPrefs: GuidePreferencesDTO
  localSummary: string
  cloudSummary: string
}

export function evaluateProfileSyncOnAuth(
  rawLocalPrefs: GuidePreferencesDTO,
  cloudProfile: UserProfileDTO,
): ProfileSyncDecision {
  const localPrefs = normalizeGuidePreferences(rawLocalPrefs)
  const cloudPrefs = extractCloudPreferences(cloudProfile)
  const localConfigured = localPrefs.status !== 'unconfigured'
  const cloudConfigured = cloudPrefs.status !== 'unconfigured'

  const localSummary = formatPreferenceSummary(localPrefs)
  const cloudSummary = formatPreferenceSummary(cloudPrefs)

  if (!localConfigured && !cloudConfigured) {
    return {
      promptRequired: false,
      autoSyncTarget: 'none',
      localPrefs,
      cloudPrefs,
      localSummary,
      cloudSummary,
    }
  }

  if (localConfigured && !cloudConfigured) {
    return {
      promptRequired: false,
      autoSyncTarget: 'upload-local',
      localPrefs,
      cloudPrefs,
      localSummary,
      cloudSummary,
    }
  }

  if (!localConfigured && cloudConfigured) {
    return {
      promptRequired: false,
      autoSyncTarget: 'apply-cloud',
      localPrefs,
      cloudPrefs,
      localSummary,
      cloudSummary,
    }
  }

  const differs = stablePrefsSignature(localPrefs) !== stablePrefsSignature(cloudPrefs)
  return {
    promptRequired: differs,
    autoSyncTarget: differs ? 'none' : 'apply-cloud',
    localPrefs,
    cloudPrefs,
    localSummary,
    cloudSummary,
  }
}
