import config from '@payload-config'
import { getPayload } from 'payload'
import LumenApp, { type MovieView, type TheaterView, type UserView } from '@/components/LumenApp'
import { appAuth } from '@/lib/app-auth'

export default async function HomePage() {
  const payload = await getPayload({ config })
  const [movieResult, theaterResult, showtimeResult, currentUser] = await Promise.all([
    payload.find({ collection: 'movies', overrideAccess: false, limit: 20, sort: 'title' }),
    payload.find({ collection: 'theaters', overrideAccess: false, limit: 20, sort: 'distanceMiles' }),
    payload.find({ collection: 'showtimes', overrideAccess: false, limit: 100, depth: 1, sort: 'startsAt' }),
    appAuth.currentUser(),
  ])

  const movies: MovieView[] = movieResult.docs.map((movie) => ({
    id: String(movie.id),
    title: movie.title,
    meta: `${movie.rating} · ${Math.floor(movie.durationMinutes / 60)}h ${String(movie.durationMinutes % 60).padStart(2, '0')}m`,
    genre: movie.genre,
    score: `${movie.audienceScore ?? 0}%`,
    art: movie.artKey,
    accent: movie.theme.accent,
    accentSoft: movie.theme.accentSoft,
    glow: movie.theme.glow,
  }))

  const showtimesByTheater = new Map<string, typeof showtimeResult.docs>()
  for (const showtime of showtimeResult.docs) {
    const theaterId = typeof showtime.theater === 'object' ? showtime.theater.id : showtime.theater
    const key = String(theaterId)
    showtimesByTheater.set(key, [...(showtimesByTheater.get(key) ?? []), showtime])
  }

  const showtimes: TheaterView[] = theaterResult.docs.map((theater) => ({
    id: String(theater.id),
    theater: theater.name,
    distance: `${theater.distanceMiles ?? '—'} mi`,
    address: theater.address,
    formats: theater.experiences ?? [],
    feedStatus: theater.feedStatus === 'connected' ? 'LIVE FEED' : theater.feedStatus.toUpperCase(),
    synced: theater.lastSyncedAt ? new Intl.RelativeTimeFormat('en', { numeric: 'auto' }).format(-Math.max(1, Math.round((Date.now() - new Date(theater.lastSyncedAt).getTime()) / 60000)), 'minute') : 'recently',
    times: (showtimesByTheater.get(String(theater.id)) ?? []).map((slot) => ({
      time: new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' }).format(new Date(slot.startsAt)),
      status: slot.availabilityStatus === 'filling-fast' ? 'Filling fast' : slot.availabilityStatus === 'good' ? 'Good seats' : slot.availabilityStatus.replace('-', ' '),
      viewers: slot.activeViewers,
    })),
  }))

  const user: UserView = currentUser ? {
    email: currentUser.email,
    displayName: currentUser.displayName,
    location: currentUser.location,
    seatPreference: currentUser.seatPreference,
    themePreference: currentUser.themePreference,
  } : null

  return <LumenApp movies={movies} showtimes={showtimes} user={user} />
}
