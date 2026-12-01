import { validateNoOrphanGap } from '../shared/seatRules.ts'

export interface ActiveHoldEntry {
  showtimeId: string
  seatId: string
  seatCode: string
  colNumber: number
  rowLabel: string
  sessionToken: string
  expiresAt: number
  isBot: boolean
}

export interface SessionHoldInfo {
  showtimeId: string
  sessionToken: string
  seatIds: Set<string>
  expiresAt: number
}

export interface ExpiredHoldNotification {
  showtimeId: string
  seatId: string
  seatCode: string
  sessionToken: string
  isBot: boolean
}

const USER_HOLD_TTL_MS = 10 * 60 * 1000 // 10 minutes (600s)
const BOT_HOLD_TTL_MS = 14 * 1000 // Short TTL for simulator bots so holds visibly expire

class AtomicHoldStore {
  // Equivalent to Redis keys: hold:seat:{showtimeId}:{seatId}
  private seatHolds = new Map<string, ActiveHoldEntry>()
  // Equivalent to Redis keys: hold:session:{showtimeId}:{sessionToken}
  private sessionHolds = new Map<string, SessionHoldInfo>()
  // Equivalent to Redis Sorted Set: hold:expirations (sorted by expiresAt)
  private expirations: ActiveHoldEntry[] = []

  // Per-showtime telemetry counters
  private conflictsCaught = new Map<string, number>()
  private holdsExpired = new Map<string, number>()

  private seatKey(showtimeId: string, seatId: string) {
    return `hold:seat:${showtimeId}:${seatId}`
  }

  private sessionKey(showtimeId: string, sessionToken: string) {
    return `hold:session:${showtimeId}:${sessionToken}`
  }

  incrementConflict(showtimeId: string) {
    this.conflictsCaught.set(showtimeId, (this.conflictsCaught.get(showtimeId) ?? 0) + 1)
  }

  getTelemetryCounts(showtimeId: string) {
    return {
      conflictsCaught: this.conflictsCaught.get(showtimeId) ?? 0,
      holdsExpired: this.holdsExpired.get(showtimeId) ?? 0,
    }
  }

  getShowtimeHolds(showtimeId: string): Map<string, ActiveHoldEntry> {
    const now = Date.now()
    const result = new Map<string, ActiveHoldEntry>()
    for (const entry of this.seatHolds.values()) {
      if (entry.showtimeId === showtimeId && entry.expiresAt > now) {
        result.set(entry.seatId, entry)
      }
    }
    return result
  }

  getSessionHold(showtimeId: string, sessionToken: string): { seatIds: string[]; expiresAt: string | null } {
    const now = Date.now()
    const session = this.sessionHolds.get(this.sessionKey(showtimeId, sessionToken))
    if (!session || session.expiresAt <= now || session.seatIds.size === 0) {
      return { seatIds: [], expiresAt: null }
    }
    const validIds = Array.from(session.seatIds).filter((seatId) => {
      const entry = this.seatHolds.get(this.seatKey(showtimeId, seatId))
      return entry && entry.sessionToken === sessionToken && entry.expiresAt > now
    })
    if (validIds.length === 0) {
      return { seatIds: [], expiresAt: null }
    }
    return {
      seatIds: validIds,
      expiresAt: new Date(session.expiresAt).toISOString(),
    }
  }

  /**
   * Synchronous atomic hold acquisition mirroring the Redis Lua script:
   * - Verifies seat is AVAILABLE in Postgres (passed in)
   * - Checks caller holds < 8 seats for THIS showtime_id
   * - Checks hold:seat:{showtime_id}:{seat_id} does not exist
   * - Enforces no 1-seat gap (orphan-seat) rule
   * - Shares one 10-minute timer started on the first seat click (does NOT reset expires_at for seats 2-8)
   */
  acquireHold(params: {
    showtimeId: string
    seatId: string
    seatCode: string
    rowLabel: string
    colNumber: number
    sessionToken: string
    dbStatus: string
    rowSeats: { seatId: string; colNumber: number; dbStatus: string }[]
    isBot?: boolean
  }):
    | { ok: true; expiresAt: string; alreadyHeld: boolean }
    | { ok: false; status: number; error: string } {
    const {
      showtimeId,
      seatId,
      seatCode,
      rowLabel,
      colNumber,
      sessionToken,
      dbStatus,
      rowSeats,
      isBot = false,
    } = params

    const now = Date.now()
    if (dbStatus !== 'AVAILABLE') {
      this.incrementConflict(showtimeId)
      return { ok: false, status: 409, error: `Seat ${seatCode} has already been booked.` }
    }

    const sKey = this.seatKey(showtimeId, seatId)
    const existingSeatHold = this.seatHolds.get(sKey)
    if (existingSeatHold && existingSeatHold.expiresAt > now) {
      if (existingSeatHold.sessionToken === sessionToken) {
        return {
          ok: true,
          expiresAt: new Date(existingSeatHold.expiresAt).toISOString(),
          alreadyHeld: true,
        }
      }
      this.incrementConflict(showtimeId)
      return {
        ok: false,
        status: 409,
        error: `Seat ${seatCode} was just held by another viewer.`,
      }
    }

    const sessKey = this.sessionKey(showtimeId, sessionToken)
    let session = this.sessionHolds.get(sessKey)
    if (session && session.expiresAt <= now) {
      this.sessionHolds.delete(sessKey)
      session = undefined
    }

    if (session && session.seatIds.size >= 8) {
      return {
        ok: false,
        status: 400,
        error: 'You can hold up to 8 seats per showtime.',
      }
    }

    // Enforce no 1-seat gap rule across the row
    const rowOccupancy = rowSeats.map((rs) => {
      const hold = this.seatHolds.get(this.seatKey(showtimeId, rs.seatId))
      const isHeldActive = Boolean(hold && hold.expiresAt > now)
      return {
        colNumber: rs.colNumber,
        occupied: rs.dbStatus !== 'AVAILABLE' || isHeldActive,
      }
    })
    const orphanCheck = validateNoOrphanGap(rowOccupancy, colNumber)
    if (!orphanCheck.valid) {
      if (isBot) {
        this.incrementConflict(showtimeId)
      }
      return {
        ok: false,
        status: 409,
        error: orphanCheck.reason ?? 'Selection leaves an isolated 1-seat gap.',
      }
    }

    // Shared timer: only set expires_at on the first seat in this session+showtime
    const ttl = isBot ? BOT_HOLD_TTL_MS : USER_HOLD_TTL_MS
    const expiresAt =
      session && session.seatIds.size > 0 && session.expiresAt > now
        ? session.expiresAt
        : now + ttl

    const entry: ActiveHoldEntry = {
      showtimeId,
      seatId,
      seatCode,
      colNumber,
      rowLabel,
      sessionToken,
      expiresAt,
      isBot,
    }

    this.seatHolds.set(sKey, entry)

    if (!session) {
      session = {
        showtimeId,
        sessionToken,
        seatIds: new Set([seatId]),
        expiresAt,
      }
      this.sessionHolds.set(sessKey, session)
    } else {
      session.seatIds.add(seatId)
    }

    this.expirations.push(entry)
    this.expirations.sort((a, b) => a.expiresAt - b.expiresAt)

    return {
      ok: true,
      expiresAt: new Date(expiresAt).toISOString(),
      alreadyHeld: false,
    }
  }

  releaseHold(showtimeId: string, seatId: string, sessionToken: string): ActiveHoldEntry | null {
    const sKey = this.seatKey(showtimeId, seatId)
    const entry = this.seatHolds.get(sKey)
    if (!entry || entry.sessionToken !== sessionToken) {
      return null
    }
    this.seatHolds.delete(sKey)

    const sessKey = this.sessionKey(showtimeId, sessionToken)
    const session = this.sessionHolds.get(sessKey)
    if (session) {
      session.seatIds.delete(seatId)
      if (session.seatIds.size === 0) {
        this.sessionHolds.delete(sessKey)
      }
    }

    this.expirations = this.expirations.filter(
      (item) => !(item.showtimeId === showtimeId && item.seatId === seatId && item.sessionToken === sessionToken),
    )

    return entry
  }

  verifyOwnershipForBooking(
    showtimeId: string,
    seatIds: string[],
    sessionToken: string,
  ): { ok: true } | { ok: false; error: string } {
    const now = Date.now()
    for (const seatId of seatIds) {
      const entry = this.seatHolds.get(this.seatKey(showtimeId, seatId))
      if (!entry || entry.sessionToken !== sessionToken || entry.expiresAt <= now) {
        return {
          ok: false,
          error: 'One or more seat holds expired or belong to another viewer. Please reselect seats.',
        }
      }
    }
    return { ok: true }
  }

  clearHoldsAfterBooking(showtimeId: string, seatIds: string[], sessionToken: string) {
    for (const seatId of seatIds) {
      this.releaseHold(showtimeId, seatId, sessionToken)
    }
  }

  clearAllForShowtime(showtimeId: string) {
    for (const [key, entry] of this.seatHolds.entries()) {
      if (entry.showtimeId === showtimeId) {
        this.seatHolds.delete(key)
      }
    }
    for (const [key, sess] of this.sessionHolds.entries()) {
      if (sess.showtimeId === showtimeId) {
        this.sessionHolds.delete(key)
      }
    }
    this.expirations = this.expirations.filter((e) => e.showtimeId !== showtimeId)
    this.conflictsCaught.set(showtimeId, 0)
    this.holdsExpired.set(showtimeId, 0)
  }

  /**
   * Sweeps hold:expirations for expired entries and removes matching keys.
   */
  sweepExpired(): ExpiredHoldNotification[] {
    const now = Date.now()
    const expired: ExpiredHoldNotification[] = []

    while (this.expirations.length > 0 && this.expirations[0].expiresAt <= now) {
      const item = this.expirations.shift()!
      const sKey = this.seatKey(item.showtimeId, item.seatId)
      const current = this.seatHolds.get(sKey)

      if (current && current.sessionToken === item.sessionToken && current.expiresAt <= now) {
        this.seatHolds.delete(sKey)
        const sessKey = this.sessionKey(item.showtimeId, item.sessionToken)
        const session = this.sessionHolds.get(sessKey)
        if (session) {
          session.seatIds.delete(item.seatId)
          if (session.seatIds.size === 0) {
            this.sessionHolds.delete(sessKey)
          }
        }
        this.holdsExpired.set(
          item.showtimeId,
          (this.holdsExpired.get(item.showtimeId) ?? 0) + 1,
        )
        expired.push({
          showtimeId: item.showtimeId,
          seatId: item.seatId,
          seatCode: item.seatCode,
          sessionToken: item.sessionToken,
          isBot: item.isBot,
        })
      }
    }

    return expired
  }
}

export const holdStore = new AtomicHoldStore()
