import crypto from 'node:crypto'
import { buildSeatsForShowtime, buildSeedShowtimes, SEED_MOVIES, SEED_THEATERS } from '../db/seed.ts'
import type { BookingConfirmationDTO, UserProfileDTO } from '../shared/types.ts'

export interface FallbackSeatRow {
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
}

export interface FallbackShowtimeRow {
  id: string
  movieId: string
  theaterId: string
  startsAt: Date
  experience: string
  auditorium: string
}

class FallbackStore {
  private initialized = false
  public movies = [...SEED_MOVIES].sort((a, b) => a.title.localeCompare(b.title))
  public theaters = [...SEED_THEATERS]
  public showtimes: FallbackShowtimeRow[] = []
  public seatsByShowtime = new Map<string, FallbackSeatRow[]>()
  public bookings: BookingConfirmationDTO[] = []
  public profiles = new Map<string, UserProfileDTO>()

  private ensureInit() {
    if (this.initialized) return
    this.showtimes = buildSeedShowtimes().sort(
      (a, b) => a.startsAt.getTime() - b.startsAt.getTime(),
    )
    this.showtimes.forEach((st, idx) => {
      this.seatsByShowtime.set(st.id, buildSeatsForShowtime(st.id, st.experience, idx))
    })
    this.initialized = true
  }

  public getMovies() {
    this.ensureInit()
    return this.movies
  }

  public getShowtimeJoinedRows() {
    this.ensureInit()
    const movieMap = new Map(this.movies.map((m) => [m.id, m]))
    const theaterMap = new Map(this.theaters.map((t) => [t.id, t]))
    return this.showtimes
      .map((st) => {
        const movie = movieMap.get(st.movieId)
        const theater = theaterMap.get(st.theaterId)
        if (!movie || !theater) return null
        return { showtime: st, movie, theater }
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
  }

  public getSeats(showtimeId: string): FallbackSeatRow[] {
    this.ensureInit()
    return this.seatsByShowtime.get(showtimeId) ?? []
  }

  public bookWithOCC(params: {
    showtimeId: string
    seatIds: string[]
    versions: Record<string, number>
    guestName: string
    guestEmail: string
  }): { ok: true; booking: BookingConfirmationDTO } | { ok: false; status: number; error: string } {
    this.ensureInit()
    const st = this.showtimes.find((s) => s.id === params.showtimeId)
    if (!st) return { ok: false, status: 404, error: 'Showtime not found.' }
    const movie = this.movies.find((m) => m.id === st.movieId)
    const theater = this.theaters.find((t) => t.id === st.theaterId)
    if (!movie || !theater) return { ok: false, status: 404, error: 'Showtime metadata missing.' }

    const seats = this.seatsByShowtime.get(params.showtimeId) ?? []
    const matched: FallbackSeatRow[] = []

    for (const seatId of params.seatIds) {
      const seat = seats.find((s) => s.id === seatId)
      const expectedVersion = params.versions[seatId] ?? 1
      if (!seat || seat.status !== 'AVAILABLE' || seat.version !== expectedVersion) {
        return {
          ok: false,
          status: 409,
          error: 'Those seats were just taken by another guest. Please select new seats.',
        }
      }
      matched.push(seat)
    }

    for (const seat of matched) {
      seat.status = 'BOOKED'
      seat.version += 1
    }

    const subtotalCents = matched.reduce((sum, s) => sum + s.priceCents, 0)
    const bookingFeeCents = theater.bookingFeeCents
    const totalCents = subtotalCents + bookingFeeCents
    const booking: BookingConfirmationDTO = {
      id: `ADT-${crypto.randomInt(100000, 999999)}`,
      showtimeId: params.showtimeId,
      movieTitle: movie.title,
      theaterName: theater.name,
      provider: theater.provider,
      experience: st.experience,
      startsAt: st.startsAt.toISOString(),
      seatIds: matched.map((s) => s.id),
      seatLabels: matched.map((s) => s.seatCode),
      subtotalCents,
      bookingFeeCents,
      totalCents,
      guestName: params.guestName,
      guestEmail: params.guestEmail,
      createdAt: new Date().toISOString(),
    }
    this.bookings.push(booking)
    return { ok: true, booking }
  }
}

export const fallbackStore = new FallbackStore()
