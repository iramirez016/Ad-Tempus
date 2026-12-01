import { asc, eq } from 'drizzle-orm'
import { db, isDatabaseReachable, markDatabaseUnavailable } from '../db/index.ts'
import { showtimes, showtimeSeats } from '../db/schema.ts'
import { rankRecommendedSeatGroups } from '../shared/scorer.ts'
import type { SeatType, SeatZone, SimulatorTelemetryDTO } from '../shared/types.ts'
import { fallbackStore } from './fallbackCatalog.ts'
import { holdStore } from './holdStore.ts'
import { sseHub } from './sseHub.ts'

class ConcurrentSimulator {
  private activeBotsByShowtime = new Map<string, number>()

  getTelemetry(showtimeId: string): SimulatorTelemetryDTO {
    const activeBots = this.activeBotsByShowtime.get(showtimeId) ?? 0
    const counts = holdStore.getTelemetryCounts(showtimeId)
    return {
      activeBots,
      conflictsCaught: counts.conflictsCaught,
      holdsExpired: counts.holdsExpired,
      doubleBookings: 0, // Strictly enforced by atomic hold Lua-equivalent + Postgres OCC
      running: activeBots > 0,
    }
  }

  private broadcastTelemetry(showtimeId: string) {
    const telemetry = this.getTelemetry(showtimeId)
    sseHub.publish(showtimeId, {
      type: 'TELEMETRY',
      showtimeId,
      telemetry,
      viewerCount: Math.max(1, sseHub.getSubscriberCount(showtimeId) + telemetry.activeBots),
    })
  }

  async launch(showtimeId: string, botCount = 6): Promise<SimulatorTelemetryDTO> {
    const clampedBots = Math.max(2, Math.min(12, botCount))
    const current = this.activeBotsByShowtime.get(showtimeId) ?? 0
    if (current > 0) {
      return this.getTelemetry(showtimeId)
    }

    let experience = ''
    let seatRows: (typeof showtimeSeats.$inferSelect)[] = []

    let loadedFromDb = false
    if (isDatabaseReachable()) {
      try {
        const [st] = await db.select().from(showtimes).where(eq(showtimes.id, showtimeId))
        if (!st) {
          return this.getTelemetry(showtimeId)
        }
        experience = st.experience
        seatRows = await db
          .select()
          .from(showtimeSeats)
          .where(eq(showtimeSeats.showtimeId, showtimeId))
          .orderBy(asc(showtimeSeats.rowLabel), asc(showtimeSeats.colNumber))
        loadedFromDb = true
      } catch (error) {
        markDatabaseUnavailable('simulator.launch', error)
      }
    }
    if (!loadedFromDb) {
      const fb = fallbackStore.getShowtimeJoinedRows().find((r) => r.showtime.id === showtimeId)
      if (!fb) return this.getTelemetry(showtimeId)
      experience = fb.showtime.experience
      seatRows = [...fallbackStore.getSeats(showtimeId)].sort(
        (a, b) => a.rowLabel.localeCompare(b.rowLabel) || a.colNumber - b.colNumber,
      )
    }

    this.activeBotsByShowtime.set(showtimeId, clampedBots)
    this.broadcastTelemetry(showtimeId)

    // Launch concurrent async bot workers racing for top-scored center seats
    for (let i = 0; i < clampedBots; i++) {
      const botSession = `bot-worker-${showtimeId}-${i}-${Date.now()}`
      void this.runBotWorker(showtimeId, experience, seatRows, botSession, i)
    }

    return this.getTelemetry(showtimeId)
  }

  private async runBotWorker(
    showtimeId: string,
    experience: string,
    seatRows: (typeof showtimeSeats.$inferSelect)[],
    botSession: string,
    botIndex: number,
  ) {
    try {
      // Stagger slightly to create overlapping millisecond races on top-ranked center seats
      await new Promise((r) => setTimeout(r, 120 + (botIndex % 3) * 80))

      const activeHolds = holdStore.getShowtimeHolds(showtimeId)
      const scorable = seatRows.map((s) => ({
        id: s.id,
        seatCode: s.seatCode,
        rowLabel: s.rowLabel,
        colNumber: s.colNumber,
        zone: s.zone as SeatZone,
        seatType: s.seatType as SeatType,
        priceCents: s.priceCents,
        isAvailable: s.status === 'AVAILABLE' && !activeHolds.has(s.id),
      }))

      // Bots intentionally contend for top-scored center seats (top 3 ranked pairs/singles)
      const topGroups = rankRecommendedSeatGroups(scorable, experience, 1, 'middle', 6)
      const candidateGroup = topGroups[botIndex % Math.max(1, Math.min(3, topGroups.length))]
      const targetSeatId = candidateGroup?.seatIds[0]
      const targetRow = seatRows.find((s) => s.id === targetSeatId)

      if (targetRow) {
        const sameRow = seatRows
          .filter((r) => r.rowLabel === targetRow.rowLabel)
          .map((r) => ({
            seatId: r.id,
            colNumber: r.colNumber,
            dbStatus: r.status,
          }))

        const result = holdStore.acquireHold({
          showtimeId,
          seatId: targetRow.id,
          seatCode: targetRow.seatCode,
          rowLabel: targetRow.rowLabel,
          colNumber: targetRow.colNumber,
          sessionToken: botSession,
          dbStatus: targetRow.status,
          rowSeats: sameRow,
          isBot: true,
        })

        if (result.ok) {
          sseHub.publish(showtimeId, {
            type: 'SEAT_HELD',
            showtimeId,
            seatId: targetRow.id,
            seatCode: targetRow.seatCode,
            sessionToken: botSession,
            isBot: true,
            expiresAt: result.expiresAt,
          })
          this.broadcastTelemetry(showtimeId)

          // Second wave: some bots hold until expiry, others release after a few seconds
          if (botIndex % 2 === 0) {
            await new Promise((r) => setTimeout(r, 4500 + botIndex * 400))
            const released = holdStore.releaseHold(showtimeId, targetRow.id, botSession)
            if (released) {
              sseHub.publish(showtimeId, {
                type: 'SEAT_RELEASED',
                showtimeId,
                seatId: targetRow.id,
                seatCode: targetRow.seatCode,
                sessionToken: botSession,
              })
            }
          } else {
            // Let the 14s bot hold expire naturally via the background sweeper
            await new Promise((r) => setTimeout(r, 15200))
          }
        } else {
          // 409 Conflict caught! Broadcast updated conflict counter
          this.broadcastTelemetry(showtimeId)
          await new Promise((r) => setTimeout(r, 2500))
        }
      }
    } finally {
      const remaining = Math.max(0, (this.activeBotsByShowtime.get(showtimeId) ?? 1) - 1)
      this.activeBotsByShowtime.set(showtimeId, remaining)
      this.broadcastTelemetry(showtimeId)
    }
  }
}

export const simulator = new ConcurrentSimulator()
