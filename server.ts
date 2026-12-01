import 'dotenv/config'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import express from 'express'
import cookieParser from 'cookie-parser'
import { eq } from 'drizzle-orm'
import { db, isDatabaseReachable, markDatabaseUnavailable } from './src/db/index.ts'
import { users } from './src/db/schema.ts'
import { optionalAuth, requireAuth, type AuthRequest } from './src/middleware/auth.ts'
import {
  bookSeatsWithOCC,
  getSeatAndRowForHold,
  getShowtimeSnapshot,
  listMovies,
  listShowtimeSummaries,
} from './src/server/bookingService.ts'
import { fallbackStore } from './src/server/fallbackCatalog.ts'
import { holdStore } from './src/server/holdStore.ts'
import { simulator } from './src/server/simulator.ts'
import { sseHub } from './src/server/sseHub.ts'
import { NO_HMR_VITE_CLIENT_SCRIPT } from './src/server/viteClientShim.ts'
import { normalizeImplicitSignals } from './src/shared/implicitSignals.ts'
import { normalizeGuidePreferences } from './src/shared/profileSync.ts'
import type {
  ExperienceType,
  GuidePreferencesStatus,
  SeatAlignment,
  SeatPreference,
  ThemePreference,
  UserProfileDTO,
} from './src/shared/types.ts'

const PORT = Number(process.env.PORT || 3000)
const SESSION_COOKIE = 'ad_tempus_session'

function resolveSessionToken(req: express.Request, res: express.Response): string {
  const headerToken = req.header('x-session-token')?.trim()
  const queryToken = typeof req.query.sessionToken === 'string' ? req.query.sessionToken.trim() : ''
  const cookieToken = typeof req.cookies?.[SESSION_COOKIE] === 'string' ? req.cookies[SESSION_COOKIE].trim() : ''

  const token = headerToken || queryToken || cookieToken || crypto.randomUUID()
  if (cookieToken !== token) {
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: false,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 30 * 1000,
    })
  }
  return token
}

const VALID_EXPERIENCES: ExperienceType[] = ['IMAX', 'Dolby Cinema', '4DX', 'RPX', 'Standard']

function parseScoringQuery(query: express.Request['query']): {
  seatPreference: SeatPreference
  seatAlignment: SeatAlignment
  preferredExperiences: ExperienceType[]
  requireWheelchairCompanion: boolean
  avoidMotion4DX: boolean
  maxTicketPriceCents: number | null
} {
  const seatPreference: SeatPreference =
    query.seatPreference === 'front' ||
    query.seatPreference === 'middle' ||
    query.seatPreference === 'back'
      ? query.seatPreference
      : 'middle'

  const seatAlignment: SeatAlignment =
    query.seatAlignment === 'center' ||
    query.seatAlignment === 'aisle' ||
    query.seatAlignment === 'accessible'
      ? query.seatAlignment
      : 'center'

  const rawExp = typeof query.preferredExperiences === 'string' ? query.preferredExperiences : ''
  const preferredExperiences = rawExp
    .split(',')
    .map((s) => s.trim())
    .filter((s): s is ExperienceType => VALID_EXPERIENCES.includes(s as ExperienceType))

  const requireWheelchairCompanion = query.requireWheelchairCompanion === 'true'
  const avoidMotion4DX = query.avoidMotion4DX === 'true'
  const rawMaxPrice = Number(query.maxTicketPriceCents)
  const maxTicketPriceCents =
    Number.isFinite(rawMaxPrice) && rawMaxPrice > 0 ? Math.round(rawMaxPrice) : null

  return {
    seatPreference,
    seatAlignment,
    preferredExperiences,
    requireWheelchairCompanion,
    avoidMotion4DX,
    maxTicketPriceCents,
  }
}

function toUserProfileDTO(row: typeof users.$inferSelect): UserProfileDTO {
  const basePrefs = normalizeGuidePreferences({
    ...(row.guidePreferences && typeof row.guidePreferences === 'object' ? row.guidePreferences : {}),
    seatPreference: (row.seatPreference as SeatPreference) || 'middle',
    seatAlignment: (row.seatAlignment as SeatAlignment) || 'center',
    favoriteGenres: Array.isArray(row.favoriteGenres) ? row.favoriteGenres : [],
    preferredExperiences: Array.isArray(row.preferredExperiences)
      ? (row.preferredExperiences.filter((e) =>
          VALID_EXPERIENCES.includes(e as ExperienceType),
        ) as ExperienceType[])
      : [],
    status:
      row.preferencesStatus === 'completed' || row.preferencesStatus === 'skipped'
        ? row.preferencesStatus
        : 'unconfigured',
  })

  return {
    uid: row.uid,
    email: row.email,
    displayName: row.displayName,
    location: {
      city: row.locationCity,
      region: row.locationRegion,
      postalCode: row.locationPostalCode,
      searchRadius: row.searchRadius,
    },
    seatPreference: basePrefs.seatPreference,
    seatAlignment: basePrefs.seatAlignment,
    favoriteGenres: basePrefs.favoriteGenres,
    preferredExperiences: basePrefs.preferredExperiences,
    preferencesStatus: basePrefs.status,
    guidePreferences: basePrefs,
    implicitSignals: normalizeImplicitSignals(row.implicitSignals as Record<string, unknown> | null),
    themePreference: (row.themePreference as ThemePreference) || 'automatic',
  }
}

async function startServer() {
  const app = express()
  app.use(express.json())
  app.use(cookieParser())

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true })
  })

  app.get('/api/session', (req, res) => {
    const sessionToken = resolveSessionToken(req, res)
    res.json({ sessionToken })
  })

  app.get('/api/movies', async (_req, res) => {
    try {
      const rows = await listMovies()
      res.json({ movies: rows })
    } catch {
      res.status(500).json({ error: 'Unable to load movies right now.' })
    }
  })

  app.get('/api/showtimes', async (req, res) => {
    try {
      const movieId = typeof req.query.movieId === 'string' ? req.query.movieId : undefined
      const city = typeof req.query.city === 'string' ? req.query.city : undefined
      const experience = typeof req.query.experience === 'string' ? req.query.experience : undefined
      const {
        seatPreference,
        seatAlignment,
        preferredExperiences,
        requireWheelchairCompanion,
        avoidMotion4DX,
        maxTicketPriceCents,
      } = parseScoringQuery(req.query)

      const showtimes = await listShowtimeSummaries({
        movieId,
        city,
        experience,
        seatPreference,
        seatAlignment,
        preferredExperiences,
        requireWheelchairCompanion,
        avoidMotion4DX,
        maxTicketPriceCents,
      })
      res.json({ showtimes })
    } catch {
      res.status(500).json({ error: 'Unable to load showtimes right now.' })
    }
  })

  app.get('/api/showtimes/:id', async (req, res) => {
    try {
      const sessionToken = resolveSessionToken(req, res)
      const {
        seatPreference,
        seatAlignment,
        preferredExperiences,
        requireWheelchairCompanion,
        avoidMotion4DX,
        maxTicketPriceCents,
      } = parseScoringQuery(req.query)
      const snapshot = await getShowtimeSnapshot(
        String(req.params.id),
        sessionToken,
        seatPreference,
        seatAlignment,
        preferredExperiences,
        { requireWheelchairCompanion, avoidMotion4DX, maxTicketPriceCents },
      )
      if (!snapshot) {
        return res.status(404).json({ error: 'Showtime not found' })
      }
      res.json(snapshot)
    } catch {
      res.status(500).json({ error: 'Unable to load showtime details right now.' })
    }
  })

  app.get('/api/showtimes/:id/events', async (req, res) => {
    const showtimeId = String(req.params.id)
    const sessionToken = resolveSessionToken(req, res)
    const {
      seatPreference,
      seatAlignment,
      preferredExperiences,
      requireWheelchairCompanion,
      avoidMotion4DX,
      maxTicketPriceCents,
    } = parseScoringQuery(req.query)

    res.setHeader('Content-Type', 'text/event-stream')
    res.setHeader('Cache-Control', 'no-cache, no-transform')
    res.setHeader('Connection', 'keep-alive')
    res.flushHeaders?.()

    const subId = crypto.randomUUID()
    const unsubscribe = sseHub.subscribe(showtimeId, { id: subId, sessionToken, res })

    try {
      const snapshot = await getShowtimeSnapshot(
        showtimeId,
        sessionToken,
        seatPreference,
        seatAlignment,
        preferredExperiences,
        { requireWheelchairCompanion, avoidMotion4DX, maxTicketPriceCents },
      )
      if (snapshot) {
        sseHub.sendTo(res, {
          type: 'SNAPSHOT',
          showtimeId,
          snapshot,
        })
      }

      const telemetry = simulator.getTelemetry(showtimeId)
      sseHub.publish(showtimeId, {
        type: 'VIEWER_COUNT',
        showtimeId,
        viewerCount: Math.max(1, sseHub.getSubscriberCount(showtimeId) + telemetry.activeBots),
      })
    } catch {
      // Initial SSE snapshot failed silently; client falls back cleanly
    }

    const heartbeat = setInterval(() => {
      try {
        res.write(': heartbeat\n\n')
      } catch {
        // Closed
      }
    }, 20000)

    req.on('close', () => {
      clearInterval(heartbeat)
      unsubscribe()
      const telemetry = simulator.getTelemetry(showtimeId)
      sseHub.publish(showtimeId, {
        type: 'VIEWER_COUNT',
        showtimeId,
        viewerCount: Math.max(1, sseHub.getSubscriberCount(showtimeId) + telemetry.activeBots),
      })
    })
  })

  app.post('/api/showtimes/:id/holds', async (req, res) => {
    try {
      const showtimeId = String(req.params.id)
      const sessionToken = resolveSessionToken(req, res)
      const seatId = typeof req.body?.seatId === 'string' ? req.body.seatId.trim() : ''

      if (!seatId) {
        return res.status(400).json({ error: 'seatId is required' })
      }

      const found = await getSeatAndRowForHold(showtimeId, seatId)
      if (!found) {
        return res.status(404).json({ error: 'Seat not found for this showtime' })
      }
      const { seat, sameRowSeats } = found

      const result = holdStore.acquireHold({
        showtimeId,
        seatId: seat.id,
        seatCode: seat.seatCode,
        rowLabel: seat.rowLabel,
        colNumber: seat.colNumber,
        sessionToken,
        dbStatus: seat.status,
        rowSeats: sameRowSeats.map((s) => ({
          seatId: s.id,
          colNumber: s.colNumber,
          dbStatus: s.status,
        })),
      })

      if (!result.ok) {
        const telemetry = simulator.getTelemetry(showtimeId)
        sseHub.publish(showtimeId, {
          type: 'TELEMETRY',
          showtimeId,
          telemetry,
          viewerCount: Math.max(1, sseHub.getSubscriberCount(showtimeId) + telemetry.activeBots),
        })
        return res.status(result.status).json({ error: result.error })
      }

      if (!result.alreadyHeld) {
        sseHub.publish(showtimeId, {
          type: 'SEAT_HELD',
          showtimeId,
          seatId: seat.id,
          seatCode: seat.seatCode,
          sessionToken,
          isBot: false,
          expiresAt: result.expiresAt,
        })
      }

      const hold = holdStore.getSessionHold(showtimeId, sessionToken)
      res.status(result.alreadyHeld ? 200 : 201).json({
        seatId: seat.id,
        seatCode: seat.seatCode,
        expiresAt: result.expiresAt,
        hold,
      })
    } catch {
      res.status(500).json({ error: 'Unable to hold seat right now.' })
    }
  })

  app.delete('/api/showtimes/:id/holds/:seatId', (req, res) => {
    const showtimeId = String(req.params.id)
    const seatId = decodeURIComponent(String(req.params.seatId))
    const sessionToken = resolveSessionToken(req, res)

    const released = holdStore.releaseHold(showtimeId, seatId, sessionToken)
    if (released) {
      sseHub.publish(showtimeId, {
        type: 'SEAT_RELEASED',
        showtimeId,
        seatId: released.seatId,
        seatCode: released.seatCode,
        sessionToken,
      })
    }

    const hold = holdStore.getSessionHold(showtimeId, sessionToken)
    res.json({ released: Boolean(released), hold })
  })

  app.post('/api/showtimes/:id/bookings', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const showtimeId = String(req.params.id)
      const sessionToken = resolveSessionToken(req, res)

      const seatIds = Array.isArray(req.body?.seatIds)
        ? req.body.seatIds.filter((s: unknown): s is string => typeof s === 'string')
        : []
      const versions =
        req.body?.versions && typeof req.body.versions === 'object' ? req.body.versions : {}
      const guestName =
        typeof req.body?.guestName === 'string' ? req.body.guestName.trim().slice(0, 100) : ''
      const guestEmail =
        typeof req.body?.guestEmail === 'string' ? req.body.guestEmail.trim().slice(0, 160) : ''

      if (!guestName || !guestEmail.includes('@')) {
        return res.status(400).json({ error: 'Valid guest name and email are required.' })
      }

      let dbUserId: number | null = null
      if (req.user?.uid && isDatabaseReachable()) {
        try {
          const [u] = await db.select().from(users).where(eq(users.uid, req.user.uid))
          if (u) dbUserId = u.id
        } catch (error) {
          markDatabaseUnavailable('bookings:userLookup', error)
        }
      }

      const result = await bookSeatsWithOCC({
        showtimeId,
        seatIds,
        versions,
        sessionToken,
        userId: dbUserId,
        guestName,
        guestEmail,
      })

      if (!result.ok) {
        const telemetry = simulator.getTelemetry(showtimeId)
        sseHub.publish(showtimeId, {
          type: 'TELEMETRY',
          showtimeId,
          telemetry,
          viewerCount: Math.max(1, sseHub.getSubscriberCount(showtimeId) + telemetry.activeBots),
        })
        return res.status(result.status).json({ error: result.error })
      }

      res.status(201).json({ booking: result.booking })
    } catch {
      res.status(500).json({ error: 'Booking failed. Please retry.' })
    }
  })

  app.post('/api/showtimes/:id/simulate', async (req, res) => {
    try {
      const botCount = Number(req.body?.botCount ?? 6)
      const telemetry = await simulator.launch(String(req.params.id), botCount)
      res.json({ telemetry })
    } catch {
      res.status(500).json({ error: 'Unable to start concurrent simulator.' })
    }
  })

  app.get('/api/profile', requireAuth, async (req: AuthRequest, res) => {
    const uid = req.user!.uid
    const email = req.user!.email ?? 'guest@adtempus.app'
    const displayName = req.user!.name ?? email.split('@')[0]

    if (isDatabaseReachable()) {
      try {
        const [row] = await db
          .insert(users)
          .values({
            uid,
            email,
            displayName,
          })
          .onConflictDoUpdate({
            target: users.uid,
            set: { email },
          })
          .returning()

        return res.json({ profile: toUserProfileDTO(row) })
      } catch (error) {
        markDatabaseUnavailable('GET /api/profile', error)
      }
    }

    const existing = fallbackStore.profiles.get(uid) ?? {
      uid,
      email,
      displayName,
      location: {
        city: 'San Francisco',
        region: 'CA',
        postalCode: '94103',
        searchRadius: 15,
      },
      seatPreference: 'middle',
      seatAlignment: 'center',
      favoriteGenres: [],
      preferredExperiences: [],
      preferencesStatus: 'unconfigured',
      guidePreferences: normalizeGuidePreferences(null),
      implicitSignals: normalizeImplicitSignals(null),
      themePreference: 'automatic',
    }
    fallbackStore.profiles.set(uid, existing)
    res.json({ profile: existing })
  })

  app.put('/api/profile', requireAuth, async (req: AuthRequest, res) => {
    const uid = req.user!.uid
    const email = req.user!.email ?? 'guest@adtempus.app'
    const displayName =
      typeof req.body?.displayName === 'string' && req.body.displayName.trim()
        ? req.body.displayName.trim().slice(0, 80)
        : req.user!.name ?? email.split('@')[0]

    const city =
      typeof req.body?.location?.city === 'string' && req.body.location.city.trim()
        ? req.body.location.city.trim().slice(0, 80)
        : 'San Francisco'
    const region =
      typeof req.body?.location?.region === 'string' && req.body.location.region.trim()
        ? req.body.location.region.trim().slice(0, 40)
        : 'CA'
    const postalCode =
      typeof req.body?.location?.postalCode === 'string'
        ? req.body.location.postalCode.trim().slice(0, 16)
        : '94103'
    const searchRadius = Number(req.body?.location?.searchRadius ?? 15)
    const seatPreference: SeatPreference = ['front', 'middle', 'back'].includes(
      req.body?.seatPreference,
    )
      ? req.body.seatPreference
      : 'middle'
    const seatAlignment: SeatAlignment = ['center', 'aisle', 'accessible'].includes(
      req.body?.seatAlignment,
    )
      ? req.body.seatAlignment
      : 'center'
    const favoriteGenres = Array.isArray(req.body?.favoriteGenres)
      ? req.body.favoriteGenres
          .filter((g: unknown): g is string => typeof g === 'string' && g.trim().length > 0)
          .slice(0, 12)
      : []
    const preferredExperiences = Array.isArray(req.body?.preferredExperiences)
      ? req.body.preferredExperiences.filter((e: unknown): e is ExperienceType =>
          VALID_EXPERIENCES.includes(e as ExperienceType),
        )
      : []
    const preferencesStatus: GuidePreferencesStatus =
      req.body?.preferencesStatus === 'completed' || req.body?.preferencesStatus === 'skipped'
        ? req.body.preferencesStatus
        : 'unconfigured'
    const normalizedGuidePrefs = normalizeGuidePreferences({
      ...(req.body?.guidePreferences && typeof req.body.guidePreferences === 'object'
        ? req.body.guidePreferences
        : {}),
      seatPreference,
      seatAlignment,
      favoriteGenres,
      preferredExperiences,
      status: preferencesStatus,
    })
    const normalizedSignals = normalizeImplicitSignals(req.body?.implicitSignals)
    const themePreference: ThemePreference = [
      'automatic',
      'titan',
      'signal',
      'afterglow',
      'midnight',
    ].includes(req.body?.themePreference)
      ? req.body.themePreference
      : 'automatic'

    if (!Number.isFinite(searchRadius) || searchRadius < 1 || searchRadius > 100) {
      return res.status(400).json({ error: 'Search radius must be between 1 and 100 miles.' })
    }

    if (isDatabaseReachable()) {
      try {
        const [updated] = await db
          .insert(users)
          .values({
            uid,
            email,
            displayName,
            locationCity: city,
            locationRegion: region,
            locationPostalCode: postalCode,
            searchRadius,
            seatPreference: normalizedGuidePrefs.seatPreference,
            seatAlignment: normalizedGuidePrefs.seatAlignment,
            favoriteGenres: normalizedGuidePrefs.favoriteGenres,
            preferredExperiences: normalizedGuidePrefs.preferredExperiences,
            preferencesStatus: normalizedGuidePrefs.status,
            guidePreferences: normalizedGuidePrefs as unknown as Record<string, unknown>,
            implicitSignals: normalizedSignals as unknown as Record<string, unknown>,
            themePreference,
          })
          .onConflictDoUpdate({
            target: users.uid,
            set: {
              email,
              displayName,
              locationCity: city,
              locationRegion: region,
              locationPostalCode: postalCode,
              searchRadius,
              seatPreference: normalizedGuidePrefs.seatPreference,
              seatAlignment: normalizedGuidePrefs.seatAlignment,
              favoriteGenres: normalizedGuidePrefs.favoriteGenres,
              preferredExperiences: normalizedGuidePrefs.preferredExperiences,
              preferencesStatus: normalizedGuidePrefs.status,
              guidePreferences: normalizedGuidePrefs as unknown as Record<string, unknown>,
              implicitSignals: normalizedSignals as unknown as Record<string, unknown>,
              themePreference,
            },
          })
          .returning()

        return res.json({ profile: toUserProfileDTO(updated) })
      } catch (error) {
        markDatabaseUnavailable('PUT /api/profile', error)
      }
    }

    const fallbackProfile: UserProfileDTO = {
      uid,
      email,
      displayName,
      location: { city, region, postalCode, searchRadius },
      seatPreference: normalizedGuidePrefs.seatPreference,
      seatAlignment: normalizedGuidePrefs.seatAlignment,
      favoriteGenres: normalizedGuidePrefs.favoriteGenres,
      preferredExperiences: normalizedGuidePrefs.preferredExperiences,
      preferencesStatus: normalizedGuidePrefs.status,
      guidePreferences: normalizedGuidePrefs,
      implicitSignals: normalizedSignals,
      themePreference,
    }
    fallbackStore.profiles.set(uid, fallbackProfile)
    res.json({ profile: fallbackProfile })
  })

  // Background hold-expiration sweeper (runs every 1.2s)
  const sweeper = setInterval(() => {
    const expired = holdStore.sweepExpired()
    if (expired.length === 0) return

    const touchedShowtimes = new Set<string>()
    for (const item of expired) {
      touchedShowtimes.add(item.showtimeId)
      sseHub.publish(item.showtimeId, {
        type: 'SEAT_EXPIRED',
        showtimeId: item.showtimeId,
        seatId: item.seatId,
        seatCode: item.seatCode,
        sessionToken: item.sessionToken,
      })
    }

    for (const showtimeId of touchedShowtimes) {
      const telemetry = simulator.getTelemetry(showtimeId)
      sseHub.publish(showtimeId, {
        type: 'TELEMETRY',
        showtimeId,
        telemetry,
        viewerCount: Math.max(1, sseHub.getSubscriberCount(showtimeId) + telemetry.activeBots),
      })
    }
  }, 1200)

  sweeper.unref?.()

  // Mount Vite dev middleware or serve static production build
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(import.meta.dirname, 'dist')
    app.use(express.static(distDir))
    app.get('/{*path}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'))
    })
  } else {
    const { createServer: createViteServer } = await import('vite')
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    })
    app.get('/@vite/client', (_req, res) => {
      res
        .status(200)
        .set({ 'Content-Type': 'application/javascript; charset=utf-8' })
        .send(NO_HMR_VITE_CLIENT_SCRIPT)
    })
    app.use(vite.middlewares)
    app.use('/{*path}', async (req, res, next) => {
      try {
        const url = req.originalUrl
        const rawHtml = fs.readFileSync(
          path.resolve(import.meta.dirname, 'index.html'),
          'utf-8',
        )
        const html = await vite.transformIndexHtml(url, rawHtml)
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html)
      } catch (err) {
        next(err)
      }
    })
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Ad Tempus server listening on http://0.0.0.0:${PORT}`)
  })
}

startServer().catch((err) => {
  console.error('Failed to start Ad Tempus server:', err)
  process.exit(1)
})
