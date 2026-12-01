import { count } from 'drizzle-orm'
import { db, isDatabaseReachable, markDatabaseUnavailable } from './index.ts'
import { movies, showtimes, showtimeSeats, theaters } from './schema.ts'

let seededOnce = false
let seedInFlight: Promise<boolean> | null = null

export const SEED_THEATERS = [
  {
    id: 'theater-regal-meridian',
    name: 'Regal Meridian 14',
    provider: 'Regal',
    city: 'San Francisco',
    region: 'CA',
    postalCode: '94103',
    distanceMiles: 1.4,
    address: '420 Market St, Downtown',
    bookingFeeCents: 225,
  },
  {
    id: 'theater-amc-metreon',
    name: 'AMC Metreon 16',
    provider: 'AMC',
    city: 'San Francisco',
    region: 'CA',
    postalCode: '94103',
    distanceMiles: 2.1,
    address: '135 4th St, SoMa',
    bookingFeeCents: 249,
  },
  {
    id: 'theater-alamo-mission',
    name: 'Alamo Drafthouse New Mission',
    provider: 'Alamo Drafthouse',
    city: 'San Francisco',
    region: 'CA',
    postalCode: '94110',
    distanceMiles: 3.4,
    address: '2550 Mission St, Mission',
    bookingFeeCents: 195,
  },
  {
    id: 'theater-indie-roxie',
    name: 'Grand Pavilion Cinema',
    provider: 'Independent',
    city: 'Oakland',
    region: 'CA',
    postalCode: '94612',
    distanceMiles: 6.8,
    address: '1920 Telegraph Ave, Uptown',
    bookingFeeCents: 125,
  },
]

export const SEED_MOVIES = [
  {
    id: 'movie-titan',
    title: 'Echoes of Titan',
    rating: 'PG-13',
    durationMinutes: 148,
    genre: 'Sci-Fi',
    audienceScore: 94,
    releaseStatus: 'now-playing',
    artKey: 'titan',
    accent: '#dfb74f',
    accentSoft: 'rgba(223, 183, 79, 0.16)',
    glow: '#dfb74f',
    kicker: 'Featured Presentation · IMAX Laser & 70mm',
    description:
      'A deep-orbit recovery crew intercepts a decades-old beacon beneath Saturn’s golden haze and discovers the transmission was sent from tomorrow.',
    releaseDateLabel: 'Now Playing',
  },
  {
    id: 'movie-afterglow',
    title: 'Afterglow',
    rating: 'PG',
    durationMinutes: 118,
    genre: 'Drama',
    audienceScore: 91,
    releaseStatus: 'now-playing',
    artKey: 'afterglow',
    accent: '#f4c566',
    accentSoft: 'rgba(244, 197, 102, 0.16)',
    glow: '#f4c566',
    kicker: 'Official Selection · Spatial Audio',
    description:
      'During the final summer of a coastal conservatory, two estranged musicians reconstruct an unfinished score before the tide reclaims their studio.',
    releaseDateLabel: 'Now Playing',
  },
  {
    id: 'movie-signal',
    title: 'The Last Signal',
    rating: 'R',
    durationMinutes: 132,
    genre: 'Thriller',
    audienceScore: 88,
    releaseStatus: 'now-playing',
    artKey: 'signal',
    accent: '#dd5735',
    accentSoft: 'rgba(221, 87, 53, 0.16)',
    glow: '#dd5735',
    kicker: 'Late Night Feature · Spatial Audio',
    description:
      'A maritime radio archivist uncovers a coded distress sequence looping across three continents—and realizes every broadcast predicts the next blackout.',
    releaseDateLabel: 'Now Playing',
  },
  {
    id: 'movie-reckoning',
    title: 'Reckoning',
    rating: 'PG-13',
    durationMinutes: 141,
    genre: 'Action',
    audienceScore: 92,
    releaseStatus: 'now-playing',
    artKey: 'reckoning',
    accent: '#d79d33',
    accentSoft: 'rgba(215, 157, 51, 0.16)',
    glow: '#d79d33',
    kicker: 'Opening Week · Premium Format',
    description:
      'A retired negotiator has twelve hours across a snowbound rail corridor to retrieve an encrypted ledger before the summit convenes at dawn.',
    releaseDateLabel: 'Now Playing',
  },
  {
    id: 'movie-horizon',
    title: 'Horizon Meridian',
    rating: 'PG',
    durationMinutes: 126,
    genre: 'Sci-Fi',
    audienceScore: 95,
    releaseStatus: 'coming-soon',
    artKey: 'titan',
    accent: '#dfb74f',
    accentSoft: 'rgba(223, 183, 79, 0.16)',
    glow: '#dfb74f',
    kicker: 'Advance Tickets · Opens Next Week',
    description:
      'An orbital cartographer charts an uncharted solar flare corridor with an atmospheric pilot on a 72-hour rescue window.',
    releaseDateLabel: 'Advance Pre-Sale',
  },
  {
    id: 'movie-solstice',
    title: 'Winter Solstice',
    rating: 'G',
    durationMinutes: 104,
    genre: 'Family',
    audienceScore: 90,
    releaseStatus: 'coming-soon',
    artKey: 'afterglow',
    accent: '#f4c566',
    accentSoft: 'rgba(244, 197, 102, 0.16)',
    glow: '#f4c566',
    kicker: 'Holiday Matinee · Advance Seats Open',
    description:
      'Two siblings restore an abandoned mountain observatory in time for a once-in-a-century comet crossing.',
    releaseDateLabel: 'Advance Pre-Sale',
  },
]

const EXPERIENCE_PRICES: Record<string, number> = {
  IMAX: 2400,
  'Dolby Cinema': 2300,
  '4DX': 2500,
  RPX: 2100,
  Standard: 1700,
}

const PREBOOKED_BY_INDEX: string[][] = [
  ['B7', 'B8', 'E1', 'F7'],
  ['A1', 'B6', 'E8'],
  ['B1', 'B2', 'F2', 'F3'],
  ['E2', 'E7', 'F8'],
]

export function getShowtimeAccessibility(theaterId: string): {
  closedCaptioning: boolean
  audioDescription: boolean
} {
  if (theaterId === 'theater-indie-roxie') {
    return { closedCaptioning: false, audioDescription: false }
  }
  if (theaterId === 'theater-alamo-mission') {
    return { closedCaptioning: true, audioDescription: false }
  }
  return { closedCaptioning: true, audioDescription: true }
}

export function buildSeatsForShowtime(showtimeId: string, experience: string, seedIndex: number) {
  const basePrice = EXPERIENCE_PRICES[experience] ?? 1700
  const prebooked = new Set(PREBOOKED_BY_INDEX[seedIndex % PREBOOKED_BY_INDEX.length])
  const rows = ['A', 'B', 'C', 'D', 'E', 'F'] as const
  const seats = []

  for (const row of rows) {
    const zone =
      row === 'A' || row === 'B' ? 'front' : row === 'C' || row === 'D' ? 'middle' : 'back'
    for (let col = 1; col <= 8; col++) {
      const seatCode = `${row}${col}`
      let seatType: 'RECLINER' | 'STANDARD' | 'WHEELCHAIR' | 'COMPANION' = 'STANDARD'
      if (row === 'A' && (col === 4 || col === 5)) {
        seatType = 'WHEELCHAIR'
      } else if (row === 'A' && (col === 3 || col === 6)) {
        seatType = 'COMPANION'
      } else if (row === 'C' || row === 'D' || ((row === 'E' || row === 'F') && col >= 3 && col <= 6)) {
        seatType = 'RECLINER'
      }

      const reclinerSurcharge = seatType === 'RECLINER' ? 300 : 0
      seats.push({
        id: `${showtimeId}:${seatCode}`,
        showtimeId,
        seatCode,
        rowLabel: row,
        colNumber: col,
        zone,
        seatType,
        priceCents: basePrice + reclinerSurcharge,
        status: prebooked.has(seatCode) ? 'BOOKED' : 'AVAILABLE',
        version: 1,
      })
    }
  }
  return seats
}

export function buildSeedShowtimes() {
  const now = new Date()
  const baseDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 13, 30, 0, 0)

  const plan = [
    // Echoes of Titan
    { id: 'st-titan-imax-1', movieId: 'movie-titan', theaterId: 'theater-amc-metreon', dayOffset: 0, hourOffset: 3, experience: 'IMAX', auditorium: 'IMAX Laser Hall 1' },
    { id: 'st-titan-dolby-1', movieId: 'movie-titan', theaterId: 'theater-regal-meridian', dayOffset: 0, hourOffset: 6, experience: 'Dolby Cinema', auditorium: 'Dolby Theater 3' },
    { id: 'st-titan-alamo-1', movieId: 'movie-titan', theaterId: 'theater-alamo-mission', dayOffset: 0, hourOffset: 8, experience: 'Standard', auditorium: 'Mission Screen 2' },
    { id: 'st-titan-rpx-2', movieId: 'movie-titan', theaterId: 'theater-regal-meridian', dayOffset: 1, hourOffset: 5, experience: 'RPX', auditorium: 'RPX Hall 5' },
    { id: 'st-titan-4dx-2', movieId: 'movie-titan', theaterId: 'theater-amc-metreon', dayOffset: 1, hourOffset: 7, experience: '4DX', auditorium: '4DX Motion 4' },

    // Afterglow
    { id: 'st-afterglow-dolby-1', movieId: 'movie-afterglow', theaterId: 'theater-amc-metreon', dayOffset: 0, hourOffset: 2, experience: 'Dolby Cinema', auditorium: 'Dolby Theater 2' },
    { id: 'st-afterglow-alamo-1', movieId: 'movie-afterglow', theaterId: 'theater-alamo-mission', dayOffset: 0, hourOffset: 5, experience: 'Standard', auditorium: 'Mission Screen 1' },
    { id: 'st-afterglow-indie-2', movieId: 'movie-afterglow', theaterId: 'theater-indie-roxie', dayOffset: 1, hourOffset: 4, experience: 'Standard', auditorium: 'Grand Hall A' },

    // The Last Signal
    { id: 'st-signal-imax-1', movieId: 'movie-signal', theaterId: 'theater-amc-metreon', dayOffset: 0, hourOffset: 6, experience: 'IMAX', auditorium: 'IMAX Laser Hall 1' },
    { id: 'st-signal-rpx-1', movieId: 'movie-signal', theaterId: 'theater-regal-meridian', dayOffset: 0, hourOffset: 9, experience: 'RPX', auditorium: 'RPX Hall 4' },
    { id: 'st-signal-alamo-2', movieId: 'movie-signal', theaterId: 'theater-alamo-mission', dayOffset: 1, hourOffset: 8, experience: 'Standard', auditorium: 'Mission Screen 4' },

    // Reckoning
    { id: 'st-reckoning-4dx-1', movieId: 'movie-reckoning', theaterId: 'theater-regal-meridian', dayOffset: 0, hourOffset: 4, experience: '4DX', auditorium: '4DX Hall 2' },
    { id: 'st-reckoning-imax-1', movieId: 'movie-reckoning', theaterId: 'theater-amc-metreon', dayOffset: 0, hourOffset: 8, experience: 'IMAX', auditorium: 'IMAX Laser Hall 2' },
    { id: 'st-reckoning-indie-2', movieId: 'movie-reckoning', theaterId: 'theater-indie-roxie', dayOffset: 1, hourOffset: 6, experience: 'Standard', auditorium: 'Grand Hall B' },

    // Coming Soon — Horizon Meridian
    { id: 'st-horizon-imax-fut', movieId: 'movie-horizon', theaterId: 'theater-amc-metreon', dayOffset: 5, hourOffset: 5, experience: 'IMAX', auditorium: 'IMAX Laser Hall 1' },
    { id: 'st-horizon-dolby-fut', movieId: 'movie-horizon', theaterId: 'theater-regal-meridian', dayOffset: 5, hourOffset: 7, experience: 'Dolby Cinema', auditorium: 'Dolby Theater 1' },

    // Coming Soon — Winter Solstice
    { id: 'st-solstice-alamo-fut', movieId: 'movie-solstice', theaterId: 'theater-alamo-mission', dayOffset: 6, hourOffset: 2, experience: 'Standard', auditorium: 'Mission Screen 1' },
    { id: 'st-solstice-dolby-fut', movieId: 'movie-solstice', theaterId: 'theater-amc-metreon', dayOffset: 6, hourOffset: 4, experience: 'Dolby Cinema', auditorium: 'Dolby Theater 2' },
  ]

  return plan.map((item) => {
    const startsAt = new Date(
      baseDay.getTime() + item.dayOffset * 24 * 3600 * 1000 + item.hourOffset * 3600 * 1000,
    )
    if (startsAt.getTime() < Date.now() + 20 * 60 * 1000) {
      startsAt.setTime(Date.now() + (2 + item.hourOffset) * 3600 * 1000)
    }
    return {
      id: item.id,
      movieId: item.movieId,
      theaterId: item.theaterId,
      startsAt,
      experience: item.experience,
      auditorium: item.auditorium,
    }
  })
}

export async function ensureDatabaseSeeded(): Promise<boolean> {
  if (seededOnce) return true
  if (!isDatabaseReachable()) return false
  if (seedInFlight) return seedInFlight

  seedInFlight = (async () => {
    try {
      const [{ value: movieCount }] = await db.select({ value: count() }).from(movies)
      if (Number(movieCount) > 0) {
        seededOnce = true
        return true
      }

      await db.insert(theaters).values(SEED_THEATERS).onConflictDoNothing()
      await db.insert(movies).values(SEED_MOVIES).onConflictDoNothing()

      const showtimeRows = buildSeedShowtimes()
      await db.insert(showtimes).values(showtimeRows).onConflictDoNothing()

      for (let i = 0; i < showtimeRows.length; i++) {
        const st = showtimeRows[i]
        const seatRows = buildSeatsForShowtime(st.id, st.experience, i)
        await db.insert(showtimeSeats).values(seatRows).onConflictDoNothing()
      }

      seededOnce = true
      return true
    } catch (error) {
      markDatabaseUnavailable('ensureDatabaseSeeded', error)
      return false
    } finally {
      seedInFlight = null
    }
  })()

  return seedInFlight
}
