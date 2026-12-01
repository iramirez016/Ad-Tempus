import test from 'node:test'
import assert from 'node:assert/strict'
import {
  calculateAdTempusGuideScore,
  DEFAULT_GUIDE_PREFERENCES,
  DEFAULT_GUIDE_SCORE,
  rankRecommendedSeatGroups,
  type ScorableSeat,
} from './scorer.ts'
import type { GuidePreferencesDTO } from './types.ts'

function makeAuditoriumSeats(bookedCodes: string[] = []): ScorableSeat[] {
  const rows = ['A', 'B', 'C', 'D', 'E', 'F']
  const seats: ScorableSeat[] = []
  for (const row of rows) {
    const zone = row === 'A' || row === 'B' ? 'front' : row === 'C' || row === 'D' ? 'middle' : 'back'
    for (let col = 1; col <= 8; col++) {
      const code = `${row}${col}`
      const seatType =
        row === 'A' && (col === 4 || col === 5)
          ? 'WHEELCHAIR'
          : row === 'A' && (col === 3 || col === 6)
            ? 'COMPANION'
            : row === 'C' || row === 'D'
              ? 'RECLINER'
              : 'STANDARD'
      seats.push({
        id: `s:${code}`,
        seatCode: code,
        rowLabel: row,
        colNumber: col,
        zone,
        seatType,
        priceCents: seatType === 'RECLINER' ? 2400 : 1900,
        isAvailable: !bookedCodes.includes(code),
      })
    }
  }
  return seats
}

function makeCompletedPrefs(overrides?: Partial<GuidePreferencesDTO>): GuidePreferencesDTO {
  return {
    ...DEFAULT_GUIDE_PREFERENCES,
    seatPreference: 'middle',
    seatAlignment: 'center',
    favoriteGenres: ['Sci-Fi', 'Action'],
    preferredExperiences: ['IMAX'],
    answeredSteps: { seats: true, genres: true, experience: true, context: true },
    status: 'completed',
    ...overrides,
  }
}

test('ranks center sweet-spot recliners highest for default middle preference', () => {
  const seats = makeAuditoriumSeats()
  const ranked = rankRecommendedSeatGroups(seats, 'IMAX', 2, 'middle')
  assert.ok(ranked.length > 0)
  assert.deepEqual(ranked[0].seatCodes, ['D4', 'D5'])
  assert.match(ranked[0].label, /Best: D4–D5/)
})

test('shifts top recommendation toward front rows when user prefers front', () => {
  const seats = makeAuditoriumSeats()
  const ranked = rankRecommendedSeatGroups(seats, 'Dolby Cinema', 2, 'front')
  assert.ok(['A', 'B'].includes(ranked[0].rowLabel))
})

test('dynamically re-ranks when top center seats become occupied', () => {
  const seats = makeAuditoriumSeats(['D4', 'D5'])
  const ranked = rankRecommendedSeatGroups(seats, 'IMAX', 2, 'middle')
  assert.notDeepEqual(ranked[0].seatCodes, ['D4', 'D5'])
  assert.deepEqual(ranked[0].seatCodes, ['C4', 'C5'])
})

test('ranks aisle seats highest when seatAlignment is aisle', () => {
  const seats = makeAuditoriumSeats()
  const ranked = rankRecommendedSeatGroups(seats, 'IMAX', 2, 'middle', 5, {
    seatAlignment: 'aisle',
  })
  assert.ok(ranked.length > 0)
  assert.ok(
    ranked[0].seatCodes.includes('D1') ||
      ranked[0].seatCodes.includes('D8') ||
      ranked[0].seatCodes.includes('C1') ||
      ranked[0].seatCodes.includes('C8'),
  )
})

test('hard filter requireWheelchairCompanion strictly filters seat groups to accessible Row A seats', () => {
  const seats = makeAuditoriumSeats()
  const ranked = rankRecommendedSeatGroups(seats, 'IMAX', 2, 'back', 5, {
    seatAlignment: 'center',
    hardFilters: { requireWheelchairCompanion: true },
  })
  assert.ok(ranked.length > 0)
  assert.ok(ranked.every((g) => g.hasAccessible))
  assert.equal(ranked[0].rowLabel, 'A')

  // If all accessible seats are booked, hard filter returns 0 groups rather than non-accessible fallback
  const noAccess = makeAuditoriumSeats(['A3', 'A4', 'A5', 'A6'])
  const emptyRanked = rankRecommendedSeatGroups(noAccess, 'IMAX', 2, 'back', 5, {
    hardFilters: { requireWheelchairCompanion: true },
  })
  assert.equal(emptyRanked.length, 0)
})

test('hard filter avoidMotion4DX excludes 4DX seat groups and sets Guide score to Excluded', () => {
  const seats = makeAuditoriumSeats()
  const ranked4dx = rankRecommendedSeatGroups(seats, '4DX', 2, 'middle', 5, {
    hardFilters: { avoidMotion4DX: true },
  })
  assert.equal(ranked4dx.length, 0)

  const guide = calculateAdTempusGuideScore({
    movie: { title: 'Reckoning', genre: 'Action', audienceScore: 92 },
    experience: '4DX',
    availableSeats: seats,
    preferences: makeCompletedPrefs({
      hardFilters: {
        requireWheelchairCompanion: false,
        requireClosedCaptioning: false,
        requireAudioDescription: false,
        avoidMotion4DX: true,
      },
    }),
  })
  assert.equal(guide.excluded, true)
  assert.equal(guide.score, 0)
  assert.equal(guide.tierLabel, 'Excluded')
  assert.match(guide.excludedReasons[0], /4DX/)
})

test('hard filters requireClosedCaptioning and requireAudioDescription exclude incompatible showtimes', () => {
  const seats = makeAuditoriumSeats()
  const guide = calculateAdTempusGuideScore({
    movie: { title: 'Afterglow', genre: 'Drama', audienceScore: 91 },
    experience: 'Standard',
    availableSeats: seats,
    showtimeMeta: {
      closedCaptioning: true,
      audioDescription: false,
    },
    preferences: makeCompletedPrefs({
      hardFilters: {
        requireWheelchairCompanion: false,
        requireClosedCaptioning: true,
        requireAudioDescription: true,
        avoidMotion4DX: false,
      },
    }),
  })
  assert.equal(guide.excluded, true)
  assert.equal(guide.score, 0)
  assert.match(guide.excludedReasons[0], /Audio description/)
})

test('returns default score when preferences are skipped or unconfigured', () => {
  const seats = makeAuditoriumSeats()
  const movie = { title: 'Echoes of Titan', genre: 'Sci-Fi', audienceScore: 94 }

  const skipped = calculateAdTempusGuideScore({
    movie,
    experience: 'IMAX',
    availableSeats: seats,
    preferences: {
      ...DEFAULT_GUIDE_PREFERENCES,
      status: 'skipped',
    },
  })
  assert.equal(skipped.score, DEFAULT_GUIDE_SCORE)
  assert.equal(skipped.isDefault, true)
  assert.equal(skipped.tierLabel, 'Default Score')

  const unconfigured = calculateAdTempusGuideScore({
    movie,
    experience: 'IMAX',
    availableSeats: seats,
    preferences: { ...DEFAULT_GUIDE_PREFERENCES },
  })
  assert.equal(unconfigured.score, DEFAULT_GUIDE_SCORE)
  assert.equal(unconfigured.isDefault, true)
})

test('calculates high personalized Guide score with separate Film Match and Seat & Auditorium sub-scores', () => {
  const seats = makeAuditoriumSeats()
  const result = calculateAdTempusGuideScore({
    movie: { title: 'Echoes of Titan', genre: 'Sci-Fi', audienceScore: 94 },
    experience: 'IMAX',
    availableSeats: seats,
    showtimeMeta: {
      startsAt: '2026-12-01T15:30:00',
      distanceMiles: 2.1,
      city: 'San Francisco',
      bookingFeeCents: 249,
      minSeatPriceCents: 2400,
      closedCaptioning: true,
      audioDescription: true,
    },
    preferences: makeCompletedPrefs({
      context: {
        maxTicketPriceCents: 2800,
        feeSensitivity: 'low',
        preferredCity: 'San Francisco',
        maxDistanceMiles: 5,
        showtimeWindow: 'matinee',
      },
    }),
  })

  assert.equal(result.isDefault, false)
  assert.ok(result.score >= 95)
  assert.equal(result.tierLabel, 'Prime Match')
  assert.ok(result.filmMatchScore >= 90)
  assert.ok(result.seatAuditoriumScore >= 95)
})

test('mustHaveCategory amplifies weight and caps overall score when must-have fails', () => {
  const seats = makeAuditoriumSeats()
  const result = calculateAdTempusGuideScore({
    movie: { title: 'Echoes of Titan', genre: 'Sci-Fi', audienceScore: 94 },
    experience: 'Standard',
    availableSeats: seats,
    preferences: makeCompletedPrefs({
      mustHaveCategory: 'experience',
      preferredExperiences: ['IMAX'],
    }),
  })

  assert.equal(result.breakdown.experienceMax, 50)
  assert.ok(result.score <= 58)
  assert.ok(result.filmMatchScore >= 90)
  assert.ok(result.seatAuditoriumScore < 75)
  assert.match(result.reasons[0], /Must-have Experience/)
})

test('partial scoring falls back to neutral defaults only for unanswered steps', () => {
  const seats = makeAuditoriumSeats()
  const partialOnlySeats = calculateAdTempusGuideScore({
    movie: { title: 'Afterglow', genre: 'Drama', audienceScore: 91 },
    experience: 'Standard',
    availableSeats: seats,
    preferences: makeCompletedPrefs({
      seatPreference: 'middle',
      favoriteGenres: [],
      preferredExperiences: [],
      answeredSteps: { seats: true, genres: false, experience: false, context: false },
    }),
  })

  assert.equal(partialOnlySeats.isPartial, true)
  assert.equal(partialOnlySeats.answeredCount, 1)
  assert.equal(partialOnlySeats.breakdown.seatPoints, 25)
  // Unanswered steps receive neutral 75% (19/25) instead of mismatch penalty
  assert.equal(partialOnlySeats.breakdown.genrePoints, 19)
  assert.equal(partialOnlySeats.breakdown.experiencePoints, 19)
  assert.equal(partialOnlySeats.breakdown.contextPoints, 19)
  assert.equal(partialOnlySeats.score, 82)
})

test('context logistics (price ceiling, fee sensitivity, distance, showtime window) adjust Guide score', () => {
  const seats = makeAuditoriumSeats()
  const prefs = makeCompletedPrefs({
    context: {
      maxTicketPriceCents: 2000,
      feeSensitivity: 'strict',
      preferredCity: 'Oakland',
      maxDistanceMiles: 8,
      showtimeWindow: 'matinee',
    },
  })

  const matchingSlot = calculateAdTempusGuideScore({
    movie: { title: 'Echoes of Titan', genre: 'Sci-Fi', audienceScore: 94 },
    experience: 'IMAX',
    availableSeats: seats,
    showtimeMeta: {
      startsAt: '2026-12-01T14:00:00',
      distanceMiles: 6.8,
      city: 'Oakland',
      bookingFeeCents: 125,
      minSeatPriceCents: 1700,
    },
    preferences: prefs,
  })

  const mismatchSlot = calculateAdTempusGuideScore({
    movie: { title: 'Echoes of Titan', genre: 'Sci-Fi', audienceScore: 94 },
    experience: 'IMAX',
    availableSeats: seats,
    showtimeMeta: {
      startsAt: '2026-12-01T21:30:00',
      distanceMiles: 14,
      city: 'San Francisco',
      bookingFeeCents: 249,
      minSeatPriceCents: 2700,
    },
    preferences: prefs,
  })

  assert.ok(matchingSlot.score > mismatchSlot.score + 10)
})
