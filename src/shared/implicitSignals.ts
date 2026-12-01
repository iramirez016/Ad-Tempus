import type {
  ExperienceType,
  GuidePreferencesDTO,
  ImplicitBookingSignal,
  ImplicitSignalsDTO,
  SeatAlignment,
  SeatZone,
  ShowtimeWindow,
} from './types.ts'

export const EMPTY_IMPLICIT_SIGNALS: ImplicitSignalsDTO = {
  bookingsCount: 0,
  experienceCounts: {},
  seatZoneCounts: {},
  seatAlignmentCounts: {},
  genreCounts: {},
  showtimeWindowCounts: {},
  recentBookings: [],
  dismissedPromptSignature: null,
}

export function getShowtimeWindowFromIso(startsAtIso: string): Exclude<ShowtimeWindow, 'any'> {
  const dt = new Date(startsAtIso)
  const hour = Number.isNaN(dt.getTime()) ? 19 : dt.getHours()
  if (hour < 17) return 'matinee'
  if (hour < 21) return 'evening'
  return 'late-night'
}

export function normalizeImplicitSignals(raw?: Partial<ImplicitSignalsDTO> | null): ImplicitSignalsDTO {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_IMPLICIT_SIGNALS }
  return {
    bookingsCount: typeof raw.bookingsCount === 'number' && raw.bookingsCount >= 0 ? raw.bookingsCount : 0,
    experienceCounts: raw.experienceCounts && typeof raw.experienceCounts === 'object' ? { ...raw.experienceCounts } : {},
    seatZoneCounts: raw.seatZoneCounts && typeof raw.seatZoneCounts === 'object' ? { ...raw.seatZoneCounts } : {},
    seatAlignmentCounts:
      raw.seatAlignmentCounts && typeof raw.seatAlignmentCounts === 'object'
        ? { ...raw.seatAlignmentCounts }
        : {},
    genreCounts: raw.genreCounts && typeof raw.genreCounts === 'object' ? { ...raw.genreCounts } : {},
    showtimeWindowCounts:
      raw.showtimeWindowCounts && typeof raw.showtimeWindowCounts === 'object'
        ? { ...raw.showtimeWindowCounts }
        : {},
    recentBookings: Array.isArray(raw.recentBookings) ? raw.recentBookings.slice(0, 20) : [],
    dismissedPromptSignature:
      typeof raw.dismissedPromptSignature === 'string' ? raw.dismissedPromptSignature : null,
  }
}

export function recordBookingSignal(
  current: ImplicitSignalsDTO,
  entry: Omit<ImplicitBookingSignal, 'timestamp'> & { timestamp?: string },
): ImplicitSignalsDTO {
  const base = normalizeImplicitSignals(current)
  const timestamp = entry.timestamp ?? new Date().toISOString()

  return {
    bookingsCount: base.bookingsCount + 1,
    experienceCounts: {
      ...base.experienceCounts,
      [entry.experience]: (base.experienceCounts[entry.experience] ?? 0) + 1,
    },
    seatZoneCounts: {
      ...base.seatZoneCounts,
      [entry.seatZone]: (base.seatZoneCounts[entry.seatZone] ?? 0) + 1,
    },
    seatAlignmentCounts: {
      ...base.seatAlignmentCounts,
      [entry.seatAlignment]: (base.seatAlignmentCounts[entry.seatAlignment] ?? 0) + 1,
    },
    genreCounts: {
      ...base.genreCounts,
      [entry.genre]: (base.genreCounts[entry.genre] ?? 0) + 1,
    },
    showtimeWindowCounts: {
      ...base.showtimeWindowCounts,
      [entry.showtimeWindow]: (base.showtimeWindowCounts[entry.showtimeWindow] ?? 0) + 1,
    },
    recentBookings: [{ ...entry, timestamp }, ...base.recentBookings].slice(0, 20),
    dismissedPromptSignature: base.dismissedPromptSignature ?? null,
  }
}

function getDominantEntry<K extends string>(
  counts: Partial<Record<K, number>>,
  total: number,
): { key: K; count: number } | null {
  if (total < 2) return null
  let bestKey: K | null = null
  let bestCount = 0
  for (const [k, v] of Object.entries(counts) as [K, number | undefined][]) {
    if (typeof v === 'number' && v > bestCount) {
      bestKey = k
      bestCount = v
    }
  }
  if (!bestKey || bestCount < 2 || bestCount / total < 0.5) return null
  return { key: bestKey, count: bestCount }
}

export interface PreferenceDriftSuggestion {
  signature: string
  suggestedExperience?: ExperienceType
  suggestedSeatZone?: SeatZone
  suggestedShowtimeWindow?: Exclude<ShowtimeWindow, 'any'>
  message: string
  updatedPreferences: GuidePreferencesDTO
}

export function computeBehavioralDrift(
  preferences: GuidePreferencesDTO,
  signals: ImplicitSignalsDTO,
): PreferenceDriftSuggestion | null {
  if (preferences.status !== 'completed') return null
  if (signals.bookingsCount < 2) return null

  const domExp = getDominantEntry<ExperienceType>(signals.experienceCounts, signals.bookingsCount)
  const domZone = getDominantEntry<SeatZone>(signals.seatZoneCounts, signals.bookingsCount)
  const domWindow = getDominantEntry<ShowtimeWindow>(
    signals.showtimeWindowCounts,
    signals.bookingsCount,
  )

  const expDiffers =
    domExp &&
    !(domExp.key === '4DX' && preferences.hardFilters.avoidMotion4DX) &&
    (preferences.preferredExperiences.length === 0 ||
      !preferences.preferredExperiences.includes(domExp.key))

  const zoneDiffers = domZone && domZone.key !== preferences.seatPreference

  const windowDiffers =
    domWindow &&
    domWindow.key !== 'any' &&
    preferences.context.showtimeWindow !== 'any' &&
    domWindow.key !== preferences.context.showtimeWindow

  if (!expDiffers && !zoneDiffers && !windowDiffers) return null

  const parts: string[] = []
  const nextPrefs: GuidePreferencesDTO = {
    ...preferences,
    favoriteGenres: [...preferences.favoriteGenres],
    preferredExperiences: [...preferences.preferredExperiences],
    hardFilters: { ...preferences.hardFilters },
    context: { ...preferences.context },
    answeredSteps: { ...preferences.answeredSteps },
  }

  let sigParts: string[] = []
  if (expDiffers && domExp) {
    parts.push(`${domExp.key} (${domExp.count} bookings)`)
    sigParts.push(`exp:${domExp.key}:${domExp.count}`)
    nextPrefs.preferredExperiences = Array.from(
      new Set([domExp.key, ...nextPrefs.preferredExperiences]),
    )
    nextPrefs.answeredSteps.experience = true
  }
  if (zoneDiffers && domZone) {
    parts.push(`${domZone.key} rows (${domZone.count} bookings)`)
    sigParts.push(`zone:${domZone.key}:${domZone.count}`)
    nextPrefs.seatPreference = domZone.key
    nextPrefs.answeredSteps.seats = true
  }
  if (windowDiffers && domWindow && domWindow.key !== 'any') {
    parts.push(`${domWindow.key} screenings (${domWindow.count} bookings)`)
    sigParts.push(`win:${domWindow.key}:${domWindow.count}`)
    nextPrefs.context.showtimeWindow = domWindow.key
    nextPrefs.answeredSteps.context = true
  }

  const signature = sigParts.join('|')
  if (signals.dismissedPromptSignature === signature) return null

  return {
    signature,
    suggestedExperience: expDiffers ? domExp?.key : undefined,
    suggestedSeatZone: zoneDiffers ? domZone?.key : undefined,
    suggestedShowtimeWindow:
      windowDiffers && domWindow && domWindow.key !== 'any' ? domWindow.key : undefined,
    message: `Update your Guide preferences? Your recent bookings favor ${parts.join(' and ')}.`,
    updatedPreferences: nextPrefs,
  }
}

export function computeBehavioralBlendAdjustment(params: {
  signals?: ImplicitSignalsDTO
  experience?: string
  movieGenre?: string
  showtimeWindow?: Exclude<ShowtimeWindow, 'any'>
  seatPreference?: SeatZone
}): { delta: number; reason: string | null } {
  const { signals, experience, movieGenre, showtimeWindow } = params
  if (!signals || signals.bookingsCount < 2) {
    return { delta: 0, reason: null }
  }

  let delta = 0
  const cues: string[] = []

  if (experience) {
    const expCount = signals.experienceCounts[experience as ExperienceType] ?? 0
    if (expCount >= 2 && expCount / signals.bookingsCount >= 0.45) {
      delta += 3
      cues.push(experience)
    }
  }

  if (movieGenre) {
    const genreCount = signals.genreCounts[movieGenre] ?? 0
    if (genreCount >= 2 && genreCount / signals.bookingsCount >= 0.45) {
      delta += 2
      cues.push(movieGenre)
    }
  }

  if (showtimeWindow) {
    const winCount = signals.showtimeWindowCounts[showtimeWindow] ?? 0
    if (winCount >= 2 && winCount / signals.bookingsCount >= 0.45) {
      delta += 2
      cues.push(showtimeWindow)
    }
  }

  const bounded = Math.min(5, Math.max(-3, delta))
  if (bounded === 0) return { delta: 0, reason: null }

  return {
    delta: bounded,
    reason: `Behavioral history blend (+${bounded} for frequent ${cues.join(' & ')} bookings).`,
  }
}
