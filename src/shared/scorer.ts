import {
  computeBehavioralBlendAdjustment,
  getShowtimeWindowFromIso,
} from './implicitSignals.ts'
import type {
  AnsweredStepsState,
  ExperienceType,
  GuidePreferencesDTO,
  GuideScoreResultDTO,
  HardFilterPreferences,
  ImplicitSignalsDTO,
  MovieDTO,
  MustHaveCategory,
  RecommendedSeatGroupDTO,
  SeatAlignment,
  SeatPreference,
  SeatType,
  SeatZone,
} from './types.ts'

export interface ScorableSeat {
  id: string
  seatCode: string
  rowLabel: string
  colNumber: number
  zone: SeatZone
  seatType: SeatType
  priceCents: number
  isAvailable: boolean
}

export interface ScorerOptions {
  seatAlignment?: SeatAlignment
  preferredExperiences?: ExperienceType[]
  hardFilters?: Partial<HardFilterPreferences>
  maxTicketPriceCents?: number | null
}

export interface ShowtimeScoreMetadata {
  startsAt?: string
  distanceMiles?: number
  city?: string
  bookingFeeCents?: number
  minSeatPriceCents?: number
  closedCaptioning?: boolean
  audioDescription?: boolean
  hasAccessibleOpen?: boolean
}

export const DEFAULT_GUIDE_SCORE = 75

export const DEFAULT_HARD_FILTERS: HardFilterPreferences = {
  requireWheelchairCompanion: false,
  requireClosedCaptioning: false,
  requireAudioDescription: false,
  avoidMotion4DX: false,
}

export const DEFAULT_GUIDE_PREFERENCES: GuidePreferencesDTO = {
  seatPreference: 'middle',
  seatAlignment: 'center',
  favoriteGenres: [],
  preferredExperiences: [],
  hardFilters: { ...DEFAULT_HARD_FILTERS },
  mustHaveCategory: 'none',
  context: {
    maxTicketPriceCents: null,
    feeSensitivity: 'balanced',
    preferredCity: 'All Locations',
    maxDistanceMiles: 15,
    showtimeWindow: 'any',
  },
  answeredSteps: {
    seats: false,
    genres: false,
    experience: false,
    context: false,
  },
  status: 'unconfigured',
}

export const AVAILABLE_GENRES = [
  'Sci-Fi',
  'Action',
  'Drama',
  'Thriller',
  'Family',
  'Comedy',
  'Horror',
  'Animation',
] as const

export const AVAILABLE_EXPERIENCES: {
  id: ExperienceType
  label: string
  tagline: string
}[] = [
  { id: 'IMAX', label: 'IMAX', tagline: 'Monumental scale & laser projection' },
  { id: 'Dolby Cinema', label: 'Dolby Cinema', tagline: 'Dual-laser HDR & Dolby Atmos' },
  { id: '4DX', label: '4DX', tagline: 'Motion seats & sensory effects' },
  { id: 'RPX', label: 'RPX', tagline: 'Regal Premium large-format sound' },
  { id: 'Standard', label: 'Standard', tagline: 'Classic neighborhood screening' },
]

const EXPERIENCE_WEIGHTS: Record<ExperienceType | string, number> = {
  IMAX: 400,
  'Dolby Cinema': 340,
  RPX: 260,
  '4DX': 220,
  Standard: 140,
}

const PREMIUM_EXPERIENCES = new Set<string>(['IMAX', 'Dolby Cinema', 'RPX', '4DX'])

const SEAT_TYPE_WEIGHTS: Record<SeatType, number> = {
  RECLINER: 90,
  STANDARD: 45,
  WHEELCHAIR: 30,
  COMPANION: 30,
}

const ROW_INDEX: Record<string, number> = {
  A: 0,
  B: 1,
  C: 2,
  D: 3,
  E: 4,
  F: 5,
}

export function getExperienceWeight(
  experience: string,
  preferredExperiences?: ExperienceType[],
): number {
  const base = EXPERIENCE_WEIGHTS[experience] ?? 140
  if (preferredExperiences && preferredExperiences.length > 0) {
    if (preferredExperiences.includes(experience as ExperienceType)) {
      return base + 120
    }
  }
  return base
}

export function getSeatTypeWeight(
  seatType: SeatType,
  seatAlignment: SeatAlignment = 'center',
  requireWheelchairCompanion = false,
): number {
  if (requireWheelchairCompanion || seatAlignment === 'accessible') {
    if (seatType === 'WHEELCHAIR') return 185
    if (seatType === 'COMPANION') return 165
    if (seatType === 'RECLINER') return 55
    return 35
  }
  return SEAT_TYPE_WEIGHTS[seatType] ?? 30
}

export function getRowDistanceScore(rowLabel: string, preference: SeatPreference = 'middle'): number {
  const idx = ROW_INDEX[rowLabel] ?? 2
  const peak = preference === 'front' ? 0.75 : preference === 'back' ? 4.5 : 2.6
  const dist = Math.abs(idx - peak)
  return Math.max(10, Math.round(200 - dist * dist * 34))
}

export function getCenterOffsetScore(
  colNumber: number,
  seatAlignment: SeatAlignment = 'center',
): number {
  if (seatAlignment === 'aisle') {
    const edgeDist = Math.min(colNumber - 1, 8 - colNumber)
    return Math.max(15, Math.round(95 - edgeDist * 22))
  }
  const dist = Math.abs(colNumber - 4.5)
  return Math.max(10, Math.round(95 - dist * 24))
}

export function scoreSingleSeat(
  seat: ScorableSeat,
  experience: string,
  preference: SeatPreference = 'middle',
  options?: ScorerOptions,
): number {
  const alignment = options?.seatAlignment ?? 'center'
  const requireAccessible = Boolean(options?.hardFilters?.requireWheelchairCompanion)
  const budgetBonus =
    options?.maxTicketPriceCents && seat.priceCents <= options.maxTicketPriceCents ? 35 : 0
  return (
    getExperienceWeight(experience, options?.preferredExperiences) +
    getSeatTypeWeight(seat.seatType, alignment, requireAccessible) +
    getRowDistanceScore(seat.rowLabel, requireAccessible ? 'front' : preference) +
    getCenterOffsetScore(seat.colNumber, alignment) +
    budgetBonus
  )
}

function describeGroupPlacement(
  cols: number[],
  experience: string,
  rowLabel: string,
  hasAccessible = false,
): string {
  const avg = cols.reduce((a, b) => a + b, 0) / cols.length
  const horizontal =
    avg >= 3.5 && avg <= 5.5 ? 'Center' : avg < 3.5 ? 'Left Aisle' : 'Right Aisle'
  const rowTag = hasAccessible
    ? `Row ${rowLabel} · Accessible`
    : rowLabel === 'C' || rowLabel === 'D'
      ? 'Sweet Spot'
      : `Row ${rowLabel}`
  return `${experience} ${horizontal} · ${rowTag}`
}

export function rankRecommendedSeatGroups(
  seats: ScorableSeat[],
  experience: string,
  partySize = 2,
  preference: SeatPreference = 'middle',
  limit = 5,
  options?: ScorerOptions,
): RecommendedSeatGroupDTO[] {
  if (options?.hardFilters?.avoidMotion4DX && experience === '4DX') {
    return []
  }

  const clampedParty = Math.max(1, Math.min(8, Math.floor(partySize)))
  const alignment = options?.seatAlignment ?? 'center'
  const requireWheelchair = Boolean(options?.hardFilters?.requireWheelchairCompanion)
  const byRow = new Map<string, ScorableSeat[]>()

  for (const seat of seats) {
    const list = byRow.get(seat.rowLabel) ?? []
    list.push(seat)
    byRow.set(seat.rowLabel, list)
  }

  const candidates: RecommendedSeatGroupDTO[] = []

  for (const [rowLabel, rowSeats] of byRow.entries()) {
    const sorted = [...rowSeats].sort((a, b) => a.colNumber - b.colNumber)
    for (let i = 0; i <= sorted.length - clampedParty; i++) {
      const window = sorted.slice(i, i + clampedParty)
      const isContiguous = window.every(
        (s, idx) => s.isAvailable && (idx === 0 || s.colNumber === window[idx - 1].colNumber + 1),
      )
      if (!isContiguous) continue

      const hasWheelchair = window.some((s) => s.seatType === 'WHEELCHAIR')
      const hasAccessible = window.some(
        (s) => s.seatType === 'WHEELCHAIR' || s.seatType === 'COMPANION',
      )

      // Hard non-negotiable filter: wheelchair/companion requirement must include accessible seating
      if (requireWheelchair) {
        if (!hasAccessible) continue
        if (clampedParty >= 2 && !hasWheelchair && window.some((s) => s.seatType !== 'COMPANION')) {
          continue
        }
      }

      const avgSeatScore =
        window.reduce((sum, s) => sum + scoreSingleSeat(s, experience, preference, options), 0) /
        window.length

      const touchesEdge = window[0].colNumber === 1 || window[window.length - 1].colNumber === 8
      const spansCenter = window.some((s) => s.colNumber === 4 || s.colNumber === 5)

      let alignmentBonus = 14
      if (requireWheelchair) {
        alignmentBonus = hasWheelchair ? 75 : 42
      } else if (alignment === 'aisle') {
        alignmentBonus = touchesEdge ? 32 : 8
      } else if (alignment === 'accessible') {
        alignmentBonus = hasAccessible ? 48 : 8
      } else {
        alignmentBonus = spansCenter ? 24 : touchesEdge ? 10 : 14
      }

      const adjacencyBonus = (clampedParty > 1 ? 60 : 25) + alignmentBonus
      const score = Math.round(avgSeatScore + adjacencyBonus)
      const seatCodes = window.map((s) => s.seatCode)
      const codeRange =
        seatCodes.length === 1 ? seatCodes[0] : `${seatCodes[0]}–${seatCodes[seatCodes.length - 1]}`

      candidates.push({
        seatIds: window.map((s) => s.id),
        seatCodes,
        rowLabel,
        zone: window[0].zone,
        score,
        label: `Best: ${codeRange} · ${describeGroupPlacement(
          window.map((s) => s.colNumber),
          experience,
          rowLabel,
          hasAccessible && (alignment === 'accessible' || requireWheelchair),
        )}`,
        totalPriceCents: window.reduce((sum, s) => sum + s.priceCents, 0),
        hasAccessible,
      })
    }
  }

  candidates.sort((a, b) => b.score - a.score)
  return candidates.slice(0, limit)
}

function matchesSeatAlignment(seat: ScorableSeat, alignment: SeatAlignment): boolean {
  if (alignment === 'aisle') {
    return seat.colNumber <= 2 || seat.colNumber >= 7
  }
  if (alignment === 'accessible') {
    return seat.seatType === 'WHEELCHAIR' || seat.seatType === 'COMPANION'
  }
  return seat.colNumber >= 3 && seat.colNumber <= 6
}

function getCategoryMaxWeights(mustHaveCategory: MustHaveCategory): {
  seatMax: number
  genreMax: number
  experienceMax: number
  contextMax: number
} {
  if (mustHaveCategory === 'seats') {
    return { seatMax: 50, genreMax: 17, experienceMax: 17, contextMax: 16 }
  }
  if (mustHaveCategory === 'genres') {
    return { seatMax: 17, genreMax: 50, experienceMax: 17, contextMax: 16 }
  }
  if (mustHaveCategory === 'experience') {
    return { seatMax: 17, genreMax: 17, experienceMax: 50, contextMax: 16 }
  }
  if (mustHaveCategory === 'context') {
    return { seatMax: 17, genreMax: 17, experienceMax: 16, contextMax: 50 }
  }
  return { seatMax: 25, genreMax: 25, experienceMax: 25, contextMax: 25 }
}

function resolveAnsweredSteps(preferences: GuidePreferencesDTO): AnsweredStepsState {
  if (preferences.answeredSteps) {
    return preferences.answeredSteps
  }
  const active = preferences.status === 'completed'
  return {
    seats: active,
    genres: active && preferences.favoriteGenres.length > 0,
    experience: active && preferences.preferredExperiences.length > 0,
    context: active,
  }
}

export function calculateAdTempusGuideScore(params: {
  movie: Pick<MovieDTO, 'genre' | 'audienceScore' | 'title'>
  preferences: GuidePreferencesDTO
  experience?: ExperienceType | string
  availableExperiences?: (ExperienceType | string)[]
  availableSeats?: ScorableSeat[]
  showtimeMeta?: ShowtimeScoreMetadata
  implicitSignals?: ImplicitSignalsDTO
}): GuideScoreResultDTO {
  const {
    movie,
    preferences,
    experience,
    availableExperiences,
    availableSeats,
    showtimeMeta,
    implicitSignals,
  } = params

  const hardFilters = preferences.hardFilters ?? DEFAULT_HARD_FILTERS
  const mustHave = preferences.mustHaveCategory ?? 'none'
  const context = preferences.context ?? DEFAULT_GUIDE_PREFERENCES.context
  const answered = resolveAnsweredSteps(preferences)
  const answeredCount = [answered.seats, answered.genres, answered.experience, answered.context].filter(
    Boolean,
  ).length

  // Check hard non-negotiable constraints first, regardless of questionnaire completion
  const excludedReasons: string[] = []
  const candidateFormatsRaw = experience
    ? [experience]
    : availableExperiences && availableExperiences.length > 0
      ? availableExperiences
      : ['IMAX', 'Dolby Cinema', 'RPX', '4DX', 'Standard']

  if (hardFilters.avoidMotion4DX) {
    if (experience === '4DX' || candidateFormatsRaw.every((fmt) => fmt === '4DX')) {
      excludedReasons.push('4DX sensory-motion format excluded by your hard filter.')
    }
  }
  if (hardFilters.requireClosedCaptioning && showtimeMeta?.closedCaptioning === false) {
    excludedReasons.push('Closed captioning (CC) is unavailable for this screening.')
  }
  if (hardFilters.requireAudioDescription && showtimeMeta?.audioDescription === false) {
    excludedReasons.push('Audio description (AD) is unavailable for this screening.')
  }
  if (hardFilters.requireWheelchairCompanion) {
    if (availableSeats && availableSeats.length > 0) {
      const openAccess = availableSeats.some(
        (s) => s.isAvailable && (s.seatType === 'WHEELCHAIR' || s.seatType === 'COMPANION'),
      )
      if (!openAccess) {
        excludedReasons.push('No wheelchair/companion seating remains open for this screening.')
      }
    } else if (showtimeMeta?.hasAccessibleOpen === false) {
      excludedReasons.push('No wheelchair/companion seating remains open for this screening.')
    }
  }

  const candidateFormats = hardFilters.avoidMotion4DX
    ? candidateFormatsRaw.filter((f) => f !== '4DX')
    : candidateFormatsRaw

  const weights = getCategoryMaxWeights(mustHave)

  if (preferences.status !== 'completed' || answeredCount === 0) {
    if (excludedReasons.length > 0) {
      return {
        score: 0,
        isDefault: false,
        status: preferences.status,
        tierLabel: 'Excluded',
        filmMatchScore: Math.min(100, Math.max(55, movie.audienceScore)),
        seatAuditoriumScore: 0,
        excluded: true,
        excludedReasons,
        isPartial: false,
        answeredCount,
        behavioralAdjustment: 0,
        breakdown: {
          seatPoints: 0,
          genrePoints: 0,
          experiencePoints: 0,
          contextPoints: 0,
          ...weights,
        },
        reasons: excludedReasons,
      }
    }

    return {
      score: DEFAULT_GUIDE_SCORE,
      isDefault: true,
      status: preferences.status,
      tierLabel: 'Default Score',
      filmMatchScore: DEFAULT_GUIDE_SCORE,
      seatAuditoriumScore: DEFAULT_GUIDE_SCORE,
      excluded: false,
      excludedReasons: [],
      isPartial: false,
      answeredCount: 0,
      behavioralAdjustment: 0,
      breakdown: {
        seatPoints: 19,
        genrePoints: 19,
        experiencePoints: 19,
        contextPoints: 18,
        seatMax: 25,
        genreMax: 25,
        experienceMax: 25,
        contextMax: 25,
      },
      reasons: [
        preferences.status === 'skipped'
          ? 'Preferences skipped — showing the balanced default Ad Tempus Guide score (75/100).'
          : 'Complete the questionnaire to personalize your Ad Tempus Guide score.',
      ],
    }
  }

  // 1. Seat preference fit
  let seatRatio = 0.75
  let seatReason = 'Neutral seat baseline (step skipped).'
  if (answered.seats) {
    seatRatio = 0.92
    seatReason = hardFilters.requireWheelchairCompanion
      ? 'Prioritizing wheelchair & companion seating.'
      : `Tailored to ${preferences.seatPreference} rows (${preferences.seatAlignment} alignment).`

    if (availableSeats && availableSeats.length > 0) {
      const openSeats = availableSeats.filter((s) => s.isAvailable)
      if (hardFilters.requireWheelchairCompanion) {
        const accessOpen = openSeats.filter(
          (s) => s.seatType === 'WHEELCHAIR' || s.seatType === 'COMPANION',
        )
        seatRatio = accessOpen.length >= 2 ? 1.0 : accessOpen.length === 1 ? 0.85 : 0.0
        seatReason = `${accessOpen.length} open wheelchair/companion seats prioritized.`
      } else {
        const zoneMatches = openSeats.filter((s) => s.zone === preferences.seatPreference)
        const exactMatches = zoneMatches.filter((s) =>
          matchesSeatAlignment(s, preferences.seatAlignment),
        )
        if (exactMatches.length >= 2) {
          seatRatio = 1.0
          seatReason = `${exactMatches.length} open seats match ${preferences.seatPreference} · ${preferences.seatAlignment}.`
        } else if (zoneMatches.length >= 1) {
          seatRatio = 0.78
          seatReason = `${zoneMatches.length} open seats in ${preferences.seatPreference} zone.`
        } else if (openSeats.length > 0) {
          seatRatio = 0.45
          seatReason = `Preferred ${preferences.seatPreference} zone is tight; other rows open.`
        } else {
          seatRatio = 0.15
          seatReason = 'Very limited seating remains in this screening.'
        }
      }
    }
  }

  // 2. Movie genre match
  let genreRatio = 0.75
  let genreReason = 'Neutral genre baseline (step skipped).'
  if (answered.genres) {
    const normalizedGenres = preferences.favoriteGenres.map((g) => g.toLowerCase())
    const movieGenreLower = movie.genre.toLowerCase()
    if (normalizedGenres.length === 0) {
      genreRatio = 0.75
      genreReason = 'Open to all cinema genres.'
    } else {
      const qualityBonus = Math.min(0.12, Math.max(0, (movie.audienceScore - 85) / 100))
      if (normalizedGenres.includes(movieGenreLower)) {
        genreRatio = Math.min(1, 0.88 + qualityBonus)
        genreReason = `Matches your ${movie.genre} cinema genre preference.`
      } else {
        genreRatio = Math.min(0.45, 0.28 + qualityBonus)
        genreReason = `${movie.genre} sits outside your chosen genres.`
      }
    }
  }

  // 3. Experience format match
  let experienceRatio = 0.75
  let experienceReason = 'Neutral cinema format baseline (step skipped).'
  if (answered.experience) {
    if (preferences.preferredExperiences.length === 0) {
      experienceRatio = 0.75
      experienceReason = 'Open to all auditorium formats.'
    } else {
      const directMatch = candidateFormats.find((fmt) =>
        preferences.preferredExperiences.includes(fmt as ExperienceType),
      )
      if (directMatch) {
        experienceRatio = 1.0
        experienceReason = `${directMatch} matches your preferred cinema experience.`
      } else {
        const userWantsPremium = preferences.preferredExperiences.some((p) =>
          PREMIUM_EXPERIENCES.has(p),
        )
        const hasPremium = candidateFormats.some((fmt) => PREMIUM_EXPERIENCES.has(fmt))
        if (userWantsPremium && hasPremium) {
          experienceRatio = 0.62
          experienceReason = 'Premium auditorium available, though not your primary format.'
        } else {
          experienceRatio = 0.3
          experienceReason = `${candidateFormats[0] ?? 'Standard'} differs from your preferred format.`
        }
      }
    }
  }

  // 4. Context & Logistics (Price Ceiling, Fee Sensitivity, City/Distance, Showtime Window)
  let contextRatio = 0.75
  let contextReason = 'Neutral logistics baseline (step skipped).'
  let showtimeWin: 'matinee' | 'evening' | 'late-night' | undefined
  if (showtimeMeta?.startsAt) {
    showtimeWin = getShowtimeWindowFromIso(showtimeMeta.startsAt)
  }

  if (answered.context) {
    const subScores: number[] = []
    const cues: string[] = []

    if (context.maxTicketPriceCents && showtimeMeta?.minSeatPriceCents) {
      if (showtimeMeta.minSeatPriceCents <= context.maxTicketPriceCents) {
        subScores.push(1.0)
        cues.push('within price ceiling')
      } else if (showtimeMeta.minSeatPriceCents <= context.maxTicketPriceCents + 300) {
        subScores.push(0.6)
        cues.push('slightly above price ceiling')
      } else {
        subScores.push(0.25)
        cues.push('exceeds price ceiling')
      }
    }

    if (typeof showtimeMeta?.bookingFeeCents === 'number') {
      if (context.feeSensitivity === 'strict') {
        subScores.push(
          showtimeMeta.bookingFeeCents <= 195
            ? 1.0
            : showtimeMeta.bookingFeeCents <= 225
              ? 0.68
              : 0.4,
        )
      } else if (context.feeSensitivity === 'balanced') {
        subScores.push(showtimeMeta.bookingFeeCents <= 225 ? 0.92 : 0.72)
      } else {
        subScores.push(0.95)
      }
    }

    if (typeof showtimeMeta?.distanceMiles === 'number') {
      const cityMatches =
        context.preferredCity === 'All Locations' || showtimeMeta.city === context.preferredCity
      const withinRadius = showtimeMeta.distanceMiles <= context.maxDistanceMiles
      if (cityMatches && withinRadius) {
        subScores.push(1.0)
        cues.push(`${showtimeMeta.distanceMiles.toFixed(1)} mi away`)
      } else if (withinRadius) {
        subScores.push(0.76)
      } else {
        subScores.push(0.32)
        cues.push('outside preferred radius')
      }
    }

    if (context.showtimeWindow !== 'any' && showtimeWin) {
      if (context.showtimeWindow === showtimeWin) {
        subScores.push(1.0)
        cues.push(`${showtimeWin} slot`)
      } else {
        subScores.push(0.35)
        cues.push(`outside ${context.showtimeWindow} window`)
      }
    }

    if (subScores.length > 0) {
      contextRatio = subScores.reduce((sum, n) => sum + n, 0) / subScores.length
      contextReason =
        cues.length > 0
          ? `Logistics fit: ${cues.join(', ')}.`
          : `Aligned with ${context.preferredCity} (${context.maxDistanceMiles} mi).`
    } else {
      contextRatio = 0.88
      contextReason = `Configured for ${context.preferredCity} · ${context.showtimeWindow} screenings.`
    }
  }

  const seatPoints = Math.round(seatRatio * weights.seatMax)
  const genrePoints = Math.round(genreRatio * weights.genreMax)
  const experiencePoints = Math.round(experienceRatio * weights.experienceMax)
  const contextPoints = Math.round(contextRatio * weights.contextMax)

  const filmMatchScore = Math.round(genreRatio * 100)
  const seatAuditoriumScore = Math.round(
    (seatRatio * 0.4 + experienceRatio * 0.35 + contextRatio * 0.25) * 100,
  )

  if (excludedReasons.length > 0) {
    return {
      score: 0,
      isDefault: false,
      status: preferences.status,
      tierLabel: 'Excluded',
      filmMatchScore,
      seatAuditoriumScore: 0,
      excluded: true,
      excludedReasons,
      isPartial: answeredCount < 4,
      answeredCount,
      behavioralAdjustment: 0,
      breakdown: {
        seatPoints: 0,
        genrePoints,
        experiencePoints: 0,
        contextPoints: 0,
        ...weights,
      },
      reasons: excludedReasons,
    }
  }

  let score = seatPoints + genrePoints + experiencePoints + contextPoints
  const reasons: string[] = [seatReason, genreReason, experienceReason, contextReason]

  // Must-Have guard: if user marked a category as must-have and it is answered & fails (< 0.55)
  const mustHaveCheck: Record<MustHaveCategory, { answered: boolean; ratio: number; label: string }> = {
    none: { answered: false, ratio: 1, label: '' },
    seats: { answered: answered.seats, ratio: seatRatio, label: 'Seats' },
    genres: { answered: answered.genres, ratio: genreRatio, label: 'Genres' },
    experience: { answered: answered.experience, ratio: experienceRatio, label: 'Experience' },
    context: { answered: answered.context, ratio: contextRatio, label: 'Logistics' },
  }
  const activeMustHave = mustHaveCheck[mustHave]
  if (mustHave !== 'none' && activeMustHave.answered && activeMustHave.ratio < 0.55) {
    score = Math.min(score, 58)
    reasons.unshift(`Must-have ${activeMustHave.label} did not match — overall score capped at 58.`)
  }

  // Gentle implicit behavioral blend
  const blend = computeBehavioralBlendAdjustment({
    signals: implicitSignals,
    experience,
    movieGenre: movie.genre,
    showtimeWindow: showtimeWin,
    seatPreference: preferences.seatPreference,
  })
  if (blend.delta !== 0 && blend.reason) {
    score += blend.delta
    reasons.push(blend.reason)
  }

  score = Math.min(100, Math.max(0, Math.round(score)))

  const tierLabel =
    score >= 88
      ? 'Prime Match'
      : score >= 72
        ? 'Strong Fit'
        : score >= 55
          ? 'Moderate Fit'
          : 'Low Match'

  return {
    score,
    isDefault: false,
    status: preferences.status,
    tierLabel,
    filmMatchScore,
    seatAuditoriumScore,
    excluded: false,
    excludedReasons: [],
    isPartial: answeredCount < 4,
    answeredCount,
    behavioralAdjustment: blend.delta,
    breakdown: {
      seatPoints,
      genrePoints,
      experiencePoints,
      contextPoints,
      ...weights,
    },
    reasons,
  }
}
