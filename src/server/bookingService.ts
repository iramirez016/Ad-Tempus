import crypto from 'node:crypto'
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { db, markDatabaseUnavailable } from '../db/index.ts'
import { movies, showtimes, showtimeSeats, theaters, bookings } from '../db/schema.ts'
import { ensureDatabaseSeeded, getShowtimeAccessibility } from '../db/seed.ts'
import { rankRecommendedSeatGroups } from '../shared/scorer.ts'
import type {
  BookingConfirmationDTO,
  ExperienceType,
  SeatAlignment,
  SeatPreference,
  SeatStatus,
  SeatType,
  SeatZone,
  ShowtimeSeatDTO,
  ShowtimeSnapshotDTO,
  ShowtimeSummaryDTO,
  TheaterProvider,
} from '../shared/types.ts'
import { fallbackStore } from './fallbackCatalog.ts'
import { holdStore } from './holdStore.ts'
import { sseHub } from './sseHub.ts'
import { simulator } from './simulator.ts'

export async function listMovies() {
  if (!(await ensureDatabaseSeeded())) {
    return fallbackStore.getMovies()
  }
  try {
    return await db.select().from(movies).orderBy(asc(movies.title))
  } catch (error) {
    markDatabaseUnavailable('listMovies', error)
    return fallbackStore.getMovies()
  }
}

export async function listShowtimeSummaries(filters?: {
  movieId?: string
  city?: string
  experience?: string
  seatPreference?: SeatPreference
  seatAlignment?: SeatAlignment
  preferredExperiences?: ExperienceType[]
  requireWheelchairCompanion?: boolean
  avoidMotion4DX?: boolean
  maxTicketPriceCents?: number | null
}): Promise<ShowtimeSummaryDTO[]> {
  let rows: {
    showtime: {
      id: string
      movieId: string
      theaterId: string
      startsAt: Date
      experience: string
      auditorium: string
    }
    movie: { title: string }
    theater: {
      name: string
      provider: string
      city: string
      region: string
      distanceMiles: number
      address: string
      bookingFeeCents: number
    }
  }[] = []
  const seatsByShowtime = new Map<
    string,
    {
      id: string
      showtimeId: string
      seatCode: string
      rowLabel: string
      colNumber: number
      zone: string
      seatType: string
      priceCents: number
      status: string
    }[]
  >()

  const dbReady = await ensureDatabaseSeeded()
  let usedFallback = !dbReady
  if (dbReady) {
    try {
      rows = await db
        .select({
          showtime: showtimes,
          movie: movies,
          theater: theaters,
        })
        .from(showtimes)
        .innerJoin(movies, eq(showtimes.movieId, movies.id))
        .innerJoin(theaters, eq(showtimes.theaterId, theaters.id))
        .orderBy(asc(showtimes.startsAt))
    } catch (error) {
      usedFallback = true
      markDatabaseUnavailable('listShowtimeSummaries', error)
      rows = fallbackStore.getShowtimeJoinedRows()
    }
  } else {
    rows = fallbackStore.getShowtimeJoinedRows()
  }

  const filtered = rows.filter((r) => {
    if (filters?.movieId && r.showtime.movieId !== filters.movieId) return false
    if (filters?.city && filters.city !== 'All Locations' && r.theater.city !== filters.city) {
      return false
    }
    if (
      filters?.experience &&
      filters.experience !== 'All Formats' &&
      r.showtime.experience !== filters.experience
    ) {
      return false
    }
    return true
  })

  if (filtered.length === 0) return []

  const showtimeIds = filtered.map((f) => f.showtime.id)
  if (!usedFallback) {
    try {
      const allSeats = await db
        .select()
        .from(showtimeSeats)
        .where(inArray(showtimeSeats.showtimeId, showtimeIds))

      for (const s of allSeats) {
        const list = seatsByShowtime.get(s.showtimeId) ?? []
        list.push(s)
        seatsByShowtime.set(s.showtimeId, list)
      }
    } catch (error) {
      markDatabaseUnavailable('listShowtimeSummaries:seats', error)
      for (const id of showtimeIds) {
        seatsByShowtime.set(id, fallbackStore.getSeats(id))
      }
    }
  } else {
    for (const id of showtimeIds) {
      seatsByShowtime.set(id, fallbackStore.getSeats(id))
    }
  }

  const pref = filters?.seatPreference ?? 'middle'
  const scorerOptions = {
    seatAlignment: filters?.seatAlignment ?? 'center',
    preferredExperiences: filters?.preferredExperiences,
    hardFilters: {
      requireWheelchairCompanion: Boolean(filters?.requireWheelchairCompanion),
      avoidMotion4DX: Boolean(filters?.avoidMotion4DX),
    },
    maxTicketPriceCents: filters?.maxTicketPriceCents ?? null,
  }

  return filtered.map(({ showtime, movie, theater }) => {
    const stSeats = seatsByShowtime.get(showtime.id) ?? []
    const activeHolds = holdStore.getShowtimeHolds(showtime.id)

    const zoneAvailability = { front: 0, middle: 0, back: 0 }
    let minSeatPriceCents = Number.POSITIVE_INFINITY
    let hasAccessibleOpen = false
    const scorable = stSeats.map((s) => {
      const isAvailable = s.status === 'AVAILABLE' && !activeHolds.has(s.id)
      if (isAvailable) {
        if (s.zone === 'front') zoneAvailability.front += 1
        else if (s.zone === 'middle') zoneAvailability.middle += 1
        else if (s.zone === 'back') zoneAvailability.back += 1
        if (s.priceCents < minSeatPriceCents) minSeatPriceCents = s.priceCents
        if (s.seatType === 'WHEELCHAIR' || s.seatType === 'COMPANION') {
          hasAccessibleOpen = true
        }
      }
      return {
        id: s.id,
        seatCode: s.seatCode,
        rowLabel: s.rowLabel,
        colNumber: s.colNumber,
        zone: s.zone as SeatZone,
        seatType: s.seatType as SeatType,
        priceCents: s.priceCents,
        isAvailable,
      }
    })

    const top = rankRecommendedSeatGroups(scorable, showtime.experience, 2, pref, 1, scorerOptions)[0]
    const totalAvailable =
      zoneAvailability.front + zoneAvailability.middle + zoneAvailability.back
    const access = getShowtimeAccessibility(showtime.theaterId)

    return {
      id: showtime.id,
      movieId: showtime.movieId,
      movieTitle: movie.title,
      theaterId: showtime.theaterId,
      theaterName: theater.name,
      provider: theater.provider as TheaterProvider,
      city: theater.city,
      region: theater.region,
      distanceMiles: theater.distanceMiles,
      address: theater.address,
      bookingFeeCents: theater.bookingFeeCents,
      startsAt: showtime.startsAt.toISOString(),
      experience: showtime.experience as ExperienceType,
      auditorium: showtime.auditorium,
      closedCaptioning: access.closedCaptioning,
      audioDescription: access.audioDescription,
      minSeatPriceCents: Number.isFinite(minSeatPriceCents) ? minSeatPriceCents : 1700,
      hasAccessibleOpen,
      totalAvailable,
      zoneAvailability,
      bestSeatScore: top?.score ?? 0,
      bestSeatLabel: top?.label ?? 'No matching seats available',
    }
  })
}

export async function getShowtimeSnapshot(
  showtimeId: string,
  sessionToken: string,
  seatPreference: SeatPreference = 'middle',
  seatAlignment: SeatAlignment = 'center',
  preferredExperiences?: ExperienceType[],
  options?: {
    requireWheelchairCompanion?: boolean
    avoidMotion4DX?: boolean
    maxTicketPriceCents?: number | null
  },
): Promise<ShowtimeSnapshotDTO | null> {
  let row:
    | {
        showtime: {
          id: string
          movieId: string
          theaterId: string
          startsAt: Date
          experience: string
          auditorium: string
        }
        movie: { title: string }
        theater: {
          name: string
          provider: string
          city: string
          region: string
          distanceMiles: number
          address: string
          bookingFeeCents: number
        }
      }
    | undefined
  let seatRows: {
    id: string
    showtimeId: string
    seatCode: string
    rowLabel: string
    colNumber: number
    zone: string
    seatType: string
    priceCents: number
    status: string
    version: number
  }[] = []

  const dbReady = await ensureDatabaseSeeded()
  if (dbReady) {
    try {
      const [found] = await db
        .select({
          showtime: showtimes,
          movie: movies,
          theater: theaters,
        })
        .from(showtimes)
        .innerJoin(movies, eq(showtimes.movieId, movies.id))
        .innerJoin(theaters, eq(showtimes.theaterId, theaters.id))
        .where(eq(showtimes.id, showtimeId))

      if (!found) return null
      row = found

      seatRows = await db
        .select()
        .from(showtimeSeats)
        .where(eq(showtimeSeats.showtimeId, showtimeId))
        .orderBy(asc(showtimeSeats.rowLabel), asc(showtimeSeats.colNumber))
    } catch (error) {
      markDatabaseUnavailable('getShowtimeSnapshot', error)
      row = fallbackStore.getShowtimeJoinedRows().find((r) => r.showtime.id === showtimeId)
      if (!row) return null
      seatRows = [...fallbackStore.getSeats(showtimeId)].sort(
        (a, b) => a.rowLabel.localeCompare(b.rowLabel) || a.colNumber - b.colNumber,
      )
    }
  } else {
    row = fallbackStore.getShowtimeJoinedRows().find((r) => r.showtime.id === showtimeId)
    if (!row) return null
    seatRows = [...fallbackStore.getSeats(showtimeId)].sort(
      (a, b) => a.rowLabel.localeCompare(b.rowLabel) || a.colNumber - b.colNumber,
    )
  }

  const activeHolds = holdStore.getShowtimeHolds(showtimeId)
  const myHoldState = holdStore.getSessionHold(showtimeId, sessionToken)
  const zoneAvailability = { front: 0, middle: 0, back: 0 }

  const seats: ShowtimeSeatDTO[] = seatRows.map((s) => {
    const hold = activeHolds.get(s.id)
    const heldBy: 'me' | 'other' | null =
      hold && s.status === 'AVAILABLE'
        ? hold.sessionToken === sessionToken
          ? 'me'
          : 'other'
        : null

    if (s.status === 'AVAILABLE' && !hold) {
      if (s.zone === 'front') zoneAvailability.front += 1
      else if (s.zone === 'middle') zoneAvailability.middle += 1
      else if (s.zone === 'back') zoneAvailability.back += 1
    }

    return {
      id: s.id,
      showtimeId: s.showtimeId,
      seatCode: s.seatCode,
      rowLabel: s.rowLabel,
      colNumber: s.colNumber,
      zone: s.zone as SeatZone,
      seatType: s.seatType as SeatType,
      priceCents: s.priceCents,
      status: s.status as SeatStatus,
      version: s.version,
      heldBy,
      heldByBot: Boolean(hold?.isBot),
      holdExpiresAt: hold ? new Date(hold.expiresAt).toISOString() : null,
    }
  })

  const scorable = seats.map((s) => ({
    id: s.id,
    seatCode: s.seatCode,
    rowLabel: s.rowLabel,
    colNumber: s.colNumber,
    zone: s.zone,
    seatType: s.seatType,
    priceCents: s.priceCents,
    isAvailable: s.status === 'AVAILABLE' && s.heldBy !== 'other',
  }))

  const minSeatPriceCents = scorable
    .filter((s) => s.isAvailable)
    .reduce((min, s) => Math.min(min, s.priceCents), Number.POSITIVE_INFINITY)
  const hasAccessibleOpen = scorable.some(
    (s) => s.isAvailable && (s.seatType === 'WHEELCHAIR' || s.seatType === 'COMPANION'),
  )
  const access = getShowtimeAccessibility(row.showtime.theaterId)

  const top = rankRecommendedSeatGroups(scorable, row.showtime.experience, 2, seatPreference, 1, {
    seatAlignment,
    preferredExperiences,
    hardFilters: {
      requireWheelchairCompanion: Boolean(options?.requireWheelchairCompanion),
      avoidMotion4DX: Boolean(options?.avoidMotion4DX),
    },
    maxTicketPriceCents: options?.maxTicketPriceCents ?? null,
  })[0]
  const totalAvailable =
    zoneAvailability.front + zoneAvailability.middle + zoneAvailability.back

  const mySeatCodes = seats
    .filter((s) => myHoldState.seatIds.includes(s.id))
    .map((s) => s.seatCode)

  const telemetry = simulator.getTelemetry(showtimeId)

  return {
    showtime: {
      id: row.showtime.id,
      movieId: row.showtime.movieId,
      movieTitle: row.movie.title,
      theaterId: row.showtime.theaterId,
      theaterName: row.theater.name,
      provider: row.theater.provider as TheaterProvider,
      city: row.theater.city,
      region: row.theater.region,
      distanceMiles: row.theater.distanceMiles,
      address: row.theater.address,
      bookingFeeCents: row.theater.bookingFeeCents,
      startsAt: row.showtime.startsAt.toISOString(),
      experience: row.showtime.experience as ExperienceType,
      auditorium: row.showtime.auditorium,
      closedCaptioning: access.closedCaptioning,
      audioDescription: access.audioDescription,
      minSeatPriceCents: Number.isFinite(minSeatPriceCents) ? minSeatPriceCents : 1700,
      hasAccessibleOpen,
      totalAvailable,
      zoneAvailability,
      bestSeatScore: top?.score ?? 0,
      bestSeatLabel: top?.label ?? 'Limited seats',
    },
    seats,
    myHold: {
      showtimeId,
      seatIds: myHoldState.seatIds,
      seatCodes: mySeatCodes,
      expiresAt: myHoldState.expiresAt,
    },
    viewerCount: Math.max(1, sseHub.getSubscriberCount(showtimeId) + telemetry.activeBots),
    telemetry,
  }
}

export async function getSeatAndRowForHold(showtimeId: string, seatId: string) {
  if (await ensureDatabaseSeeded()) {
    try {
      const [seat] = await db
        .select()
        .from(showtimeSeats)
        .where(and(eq(showtimeSeats.showtimeId, showtimeId), eq(showtimeSeats.id, seatId)))
      if (!seat) return null
      const sameRowSeats = await db
        .select()
        .from(showtimeSeats)
        .where(
          and(eq(showtimeSeats.showtimeId, showtimeId), eq(showtimeSeats.rowLabel, seat.rowLabel)),
        )
        .orderBy(asc(showtimeSeats.colNumber))
      return { seat, sameRowSeats }
    } catch (error) {
      markDatabaseUnavailable('getSeatAndRowForHold', error)
    }
  }

  const seats = fallbackStore.getSeats(showtimeId)
  const seat = seats.find((s) => s.id === seatId)
  if (!seat) return null
  const sameRowSeats = seats
    .filter((s) => s.rowLabel === seat.rowLabel)
    .sort((a, b) => a.colNumber - b.colNumber)
  return { seat, sameRowSeats }
}

export async function bookSeatsWithOCC(params: {
  showtimeId: string
  seatIds: string[]
  versions: Record<string, number>
  sessionToken: string
  userId?: number | null
  guestName: string
  guestEmail: string
  skipHoldCheck?: boolean
}): Promise<
  | { ok: true; booking: BookingConfirmationDTO }
  | { ok: false; status: number; error: string }
> {
  const {
    showtimeId,
    seatIds,
    versions,
    sessionToken,
    userId = null,
    guestName,
    guestEmail,
    skipHoldCheck = false,
  } = params

  if (!seatIds.length) {
    return { ok: false, status: 400, error: 'Select at least one seat to book.' }
  }

  if (!skipHoldCheck) {
    const holdCheck = holdStore.verifyOwnershipForBooking(showtimeId, seatIds, sessionToken)
    if (!holdCheck.ok) {
      holdStore.incrementConflict(showtimeId)
      return { ok: false, status: 409, error: holdCheck.error }
    }
  }

  const completeFallbackBooking = () => {
    const fb = fallbackStore.bookWithOCC({
      showtimeId,
      seatIds,
      versions,
      guestName,
      guestEmail,
    })
    if (!fb.ok) {
      if (fb.status === 409) holdStore.incrementConflict(showtimeId)
      return fb
    }
    holdStore.clearHoldsAfterBooking(showtimeId, seatIds, sessionToken)
    sseHub.publish(showtimeId, {
      type: 'SEAT_BOOKED',
      showtimeId,
      seatIds,
      sessionToken,
    })
    return fb
  }

  if (!(await ensureDatabaseSeeded())) {
    return completeFallbackBooking()
  }

  try {
    const [showtimeMeta] = await db
      .select({
        showtime: showtimes,
        movie: movies,
        theater: theaters,
      })
      .from(showtimes)
      .innerJoin(movies, eq(showtimes.movieId, movies.id))
      .innerJoin(theaters, eq(showtimes.theaterId, theaters.id))
      .where(eq(showtimes.id, showtimeId))

    if (!showtimeMeta) {
      return { ok: false, status: 404, error: 'Showtime not found.' }
    }

    const txResult = await db.transaction(async (tx) => {
      const updatedSeats: { id: string; seatCode: string; priceCents: number }[] = []

      for (const seatId of seatIds) {
        const expectedVersion = versions[seatId] ?? 1
        const updated = await tx
          .update(showtimeSeats)
          .set({
            status: 'BOOKED',
            version: sql`${showtimeSeats.version} + 1`,
          })
          .where(
            and(
              eq(showtimeSeats.showtimeId, showtimeId),
              eq(showtimeSeats.id, seatId),
              eq(showtimeSeats.status, 'AVAILABLE'),
              eq(showtimeSeats.version, expectedVersion),
            ),
          )
          .returning({
            id: showtimeSeats.id,
            seatCode: showtimeSeats.seatCode,
            priceCents: showtimeSeats.priceCents,
          })

        if (updated.length !== 1) {
          throw new Error('OCC_CONFLICT')
        }
        updatedSeats.push(updated[0])
      }

      const subtotalCents = updatedSeats.reduce((sum, s) => sum + s.priceCents, 0)
      const bookingFeeCents = showtimeMeta.theater.bookingFeeCents
      const totalCents = subtotalCents + bookingFeeCents
      const bookingId = `ADT-${crypto.randomInt(100000, 999999)}`

      const [inserted] = await tx
        .insert(bookings)
        .values({
          id: bookingId,
          showtimeId,
          userId,
          sessionToken,
          seatIds: updatedSeats.map((s) => s.id),
          seatLabels: updatedSeats.map((s) => s.seatCode),
          subtotalCents,
          bookingFeeCents,
          totalCents,
          guestName,
          guestEmail,
        })
        .returning()

      return {
        inserted,
        updatedSeats,
      }
    })

    holdStore.clearHoldsAfterBooking(showtimeId, seatIds, sessionToken)

    sseHub.publish(showtimeId, {
      type: 'SEAT_BOOKED',
      showtimeId,
      seatIds,
      sessionToken,
    })

    return {
      ok: true,
      booking: {
        id: txResult.inserted.id,
        showtimeId,
        movieTitle: showtimeMeta.movie.title,
        theaterName: showtimeMeta.theater.name,
        provider: showtimeMeta.theater.provider,
        experience: showtimeMeta.showtime.experience,
        startsAt: showtimeMeta.showtime.startsAt.toISOString(),
        seatIds: txResult.inserted.seatIds,
        seatLabels: txResult.inserted.seatLabels,
        subtotalCents: txResult.inserted.subtotalCents,
        bookingFeeCents: txResult.inserted.bookingFeeCents,
        totalCents: txResult.inserted.totalCents,
        guestName: txResult.inserted.guestName,
        guestEmail: txResult.inserted.guestEmail,
        createdAt: txResult.inserted.createdAt.toISOString(),
      },
    }
  } catch (error) {
    if (error instanceof Error && error.message === 'OCC_CONFLICT') {
      holdStore.incrementConflict(showtimeId)
      return {
        ok: false,
        status: 409,
        error: 'Those seats were just taken by another guest. Please select new seats.',
      }
    }

    markDatabaseUnavailable('bookSeatsWithOCC', error)
    return completeFallbackBooking()
  }
}
