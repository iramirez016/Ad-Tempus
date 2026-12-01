export type ReleaseStatus = 'now-playing' | 'coming-soon'
export type SeatZone = 'front' | 'middle' | 'back'
export type SeatType = 'RECLINER' | 'STANDARD' | 'WHEELCHAIR' | 'COMPANION'
export type SeatStatus = 'AVAILABLE' | 'BOOKED'
export type SeatPreference = 'front' | 'middle' | 'back'
export type SeatAlignment = 'center' | 'aisle' | 'accessible'
export type GuidePreferencesStatus = 'unconfigured' | 'completed' | 'skipped'
export type ThemePreference = 'automatic' | 'titan' | 'signal' | 'afterglow' | 'midnight'
export type TheaterProvider = 'Regal' | 'AMC' | 'Alamo Drafthouse' | 'Independent'
export type ExperienceType = 'IMAX' | 'Dolby Cinema' | '4DX' | 'RPX' | 'Standard'
export type ShowtimeWindow = 'any' | 'matinee' | 'evening' | 'late-night'
export type FeeSensitivity = 'low' | 'balanced' | 'strict'
export type MustHaveCategory = 'none' | 'seats' | 'genres' | 'experience' | 'context'

export interface HardFilterPreferences {
  requireWheelchairCompanion: boolean
  requireClosedCaptioning: boolean
  requireAudioDescription: boolean
  avoidMotion4DX: boolean
}

export interface ContextPreferences {
  maxTicketPriceCents: number | null
  feeSensitivity: FeeSensitivity
  preferredCity: string
  maxDistanceMiles: number
  showtimeWindow: ShowtimeWindow
}

export interface AnsweredStepsState {
  seats: boolean
  genres: boolean
  experience: boolean
  context: boolean
}

export interface ImplicitBookingSignal {
  experience: ExperienceType
  seatZone: SeatZone
  seatAlignment: SeatAlignment
  genre: string
  showtimeWindow: ShowtimeWindow
  timestamp: string
}

export interface ImplicitSignalsDTO {
  bookingsCount: number
  experienceCounts: Partial<Record<ExperienceType, number>>
  seatZoneCounts: Partial<Record<SeatZone, number>>
  seatAlignmentCounts: Partial<Record<SeatAlignment, number>>
  genreCounts: Record<string, number>
  showtimeWindowCounts: Partial<Record<ShowtimeWindow, number>>
  recentBookings: ImplicitBookingSignal[]
  dismissedPromptSignature?: string | null
}

export interface MovieDTO {
  id: string
  title: string
  rating: string
  durationMinutes: number
  genre: string
  audienceScore: number
  releaseStatus: ReleaseStatus
  artKey: 'titan' | 'afterglow' | 'reckoning' | 'signal'
  accent: string
  accentSoft: string
  glow: string
  kicker: string
  description: string
  releaseDateLabel: string
}

export interface TheaterDTO {
  id: string
  name: string
  provider: TheaterProvider
  city: string
  region: string
  postalCode: string
  distanceMiles: number
  address: string
  bookingFeeCents: number
}

export interface ShowtimeSummaryDTO {
  id: string
  movieId: string
  movieTitle: string
  theaterId: string
  theaterName: string
  provider: TheaterProvider
  city: string
  region: string
  distanceMiles: number
  address: string
  bookingFeeCents: number
  startsAt: string
  experience: ExperienceType
  auditorium: string
  closedCaptioning: boolean
  audioDescription: boolean
  minSeatPriceCents: number
  hasAccessibleOpen: boolean
  totalAvailable: number
  zoneAvailability: {
    front: number
    middle: number
    back: number
  }
  bestSeatScore: number
  bestSeatLabel: string
}

export interface ShowtimeSeatDTO {
  id: string
  showtimeId: string
  seatCode: string
  rowLabel: string
  colNumber: number
  zone: SeatZone
  seatType: SeatType
  priceCents: number
  status: SeatStatus
  version: number
  heldBy?: 'me' | 'other' | null
  heldByBot?: boolean
  holdExpiresAt?: string | null
}

export interface HoldStateDTO {
  showtimeId: string
  seatIds: string[]
  seatCodes: string[]
  expiresAt: string | null
}

export interface RecommendedSeatGroupDTO {
  seatIds: string[]
  seatCodes: string[]
  rowLabel: string
  zone: SeatZone
  score: number
  label: string
  totalPriceCents: number
  hasAccessible: boolean
}

export interface SimulatorTelemetryDTO {
  activeBots: number
  conflictsCaught: number
  holdsExpired: number
  doubleBookings: number
  running: boolean
}

export interface ShowtimeSnapshotDTO {
  showtime: ShowtimeSummaryDTO
  seats: ShowtimeSeatDTO[]
  myHold: HoldStateDTO
  viewerCount: number
  telemetry: SimulatorTelemetryDTO
}

export type SseEventType =
  | 'SNAPSHOT'
  | 'SEAT_HELD'
  | 'SEAT_RELEASED'
  | 'SEAT_BOOKED'
  | 'SEAT_EXPIRED'
  | 'VIEWER_COUNT'
  | 'TELEMETRY'

export interface SseEventPayload {
  type: SseEventType
  showtimeId: string
  seatId?: string
  seatIds?: string[]
  seatCode?: string
  sessionToken?: string
  isBot?: boolean
  expiresAt?: string | null
  viewerCount?: number
  telemetry?: SimulatorTelemetryDTO
  snapshot?: ShowtimeSnapshotDTO
}

export interface GuidePreferencesDTO {
  seatPreference: SeatPreference
  seatAlignment: SeatAlignment
  favoriteGenres: string[]
  preferredExperiences: ExperienceType[]
  hardFilters: HardFilterPreferences
  mustHaveCategory: MustHaveCategory
  context: ContextPreferences
  answeredSteps: AnsweredStepsState
  status: GuidePreferencesStatus
}

export interface GuideScoreResultDTO {
  score: number
  isDefault: boolean
  status: GuidePreferencesStatus
  tierLabel: string
  filmMatchScore: number
  seatAuditoriumScore: number
  excluded: boolean
  excludedReasons: string[]
  isPartial: boolean
  answeredCount: number
  behavioralAdjustment: number
  breakdown: {
    seatPoints: number
    genrePoints: number
    experiencePoints: number
    contextPoints: number
    seatMax: number
    genreMax: number
    experienceMax: number
    contextMax: number
  }
  reasons: string[]
}

export interface UserProfileDTO {
  uid: string
  email: string
  displayName: string
  location: {
    city: string
    region: string
    postalCode: string
    searchRadius: number
  }
  seatPreference: SeatPreference
  seatAlignment: SeatAlignment
  favoriteGenres: string[]
  preferredExperiences: ExperienceType[]
  preferencesStatus: GuidePreferencesStatus
  guidePreferences?: GuidePreferencesDTO
  implicitSignals?: ImplicitSignalsDTO
  themePreference: ThemePreference
}

export interface BookingConfirmationDTO {
  id: string
  showtimeId: string
  movieTitle: string
  theaterName: string
  provider: string
  experience: string
  startsAt: string
  seatIds: string[]
  seatLabels: string[]
  subtotalCents: number
  bookingFeeCents: number
  totalCents: number
  guestName: string
  guestEmail: string
  createdAt: string
}
