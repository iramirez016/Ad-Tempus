import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Accessibility, Armchair, Users } from 'lucide-react'
import { calculateAdTempusGuideScore, rankRecommendedSeatGroups } from '../shared/scorer'
import type {
  GuidePreferencesDTO,
  ImplicitSignalsDTO,
  MovieDTO,
  RecommendedSeatGroupDTO,
  ShowtimeSeatDTO,
  ShowtimeSnapshotDTO,
  ShowtimeSummaryDTO,
  SseEventPayload,
} from '../shared/types'
import { getMovieArtworkSrc } from './MoviePreview'

interface SeatMapViewProps {
  movie: MovieDTO
  showtime: ShowtimeSummaryDTO
  sessionToken: string
  preferences: GuidePreferencesDTO
  implicitSignals?: ImplicitSignalsDTO
  highlightTrigger: number
  onBack: () => void
  onProceedToCheckout: (payload: {
    seats: ShowtimeSeatDTO[]
    holdExpiresAt: string | null
    showtime: ShowtimeSummaryDTO
  }) => void
}

const SEAT_ROWS = ['A', 'B', 'C', 'D', 'E', 'F'] as const

function formatCountdown(expiresAtIso: string | null, nowMs: number): string {
  if (!expiresAtIso) return '10:00'
  const diffSec = Math.max(0, Math.floor((new Date(expiresAtIso).getTime() - nowMs) / 1000))
  const m = Math.floor(diffSec / 60)
  const s = diffSec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export default function SeatMapView({
  movie,
  showtime: initialShowtime,
  sessionToken,
  preferences,
  implicitSignals,
  highlightTrigger,
  onBack,
  onProceedToCheckout,
}: SeatMapViewProps) {
  const [showtime, setShowtime] = useState<ShowtimeSummaryDTO>(initialShowtime)
  const [seats, setSeats] = useState<ShowtimeSeatDTO[]>([])
  // Initialized strictly as empty Set() — seats are only marked selected after API 200/201
  const [selectedSeats, setSelectedSeats] = useState<Set<string>>(() => new Set())
  const [holdExpiresAt, setHoldExpiresAt] = useState<string | null>(null)
  const [viewerCount, setViewerCount] = useState<number>(1)
  const [partySize, setPartySize] = useState<number>(2)
  const [toast, setToast] = useState<{ kind: 'error' | 'info'; message: string } | null>(null)
  const [busySeatIds, setBusySeatIds] = useState<Set<string>>(() => new Set())
  const [highlightedIds, setHighlightedIds] = useState<Set<string>>(() => new Set())
  const [nowMs, setNowMs] = useState(() => Date.now())

  // 1-second countdown clock
  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(t)
  }, [])

  const prefExpParam = preferences.preferredExperiences.join(',')
  const reqWheelchair = preferences.hardFilters.requireWheelchairCompanion
  const avoid4DX = preferences.hardFilters.avoidMotion4DX
  const maxPrice = preferences.context.maxTicketPriceCents ?? 0

  // Subscribe to SSE stream for live SNAPSHOT + real-time mutations
  useEffect(() => {
    const params = new URLSearchParams({
      seatPreference: preferences.seatPreference,
      seatAlignment: preferences.seatAlignment,
      preferredExperiences: prefExpParam,
      requireWheelchairCompanion: String(reqWheelchair),
      avoidMotion4DX: String(avoid4DX),
      maxTicketPriceCents: String(maxPrice),
      sessionToken,
    })
    const url = `/api/showtimes/${encodeURIComponent(initialShowtime.id)}/events?${params.toString()}`
    const source = new EventSource(url)

    const applySnapshot = (snap: ShowtimeSnapshotDTO) => {
      setShowtime(snap.showtime)
      setSeats(snap.seats)
      setSelectedSeats(new Set(snap.myHold.seatIds))
      setHoldExpiresAt(snap.myHold.expiresAt)
      setViewerCount(snap.viewerCount)
    }

    source.addEventListener('SNAPSHOT', (ev) => {
      const payload = JSON.parse((ev as MessageEvent).data) as SseEventPayload
      if (payload.snapshot) applySnapshot(payload.snapshot)
    })

    source.addEventListener('SEAT_HELD', (ev) => {
      const payload = JSON.parse((ev as MessageEvent).data) as SseEventPayload
      if (!payload.seatId) return
      const isMe = payload.sessionToken === sessionToken

      setSeats((prev) =>
        prev.map((s) =>
          s.id === payload.seatId
            ? {
                ...s,
                heldBy: isMe ? 'me' : 'other',
                heldByBot: Boolean(payload.isBot),
                holdExpiresAt: payload.expiresAt ?? null,
              }
            : s,
        ),
      )

      if (isMe) {
        setSelectedSeats((prev) => new Set(prev).add(payload.seatId!))
        if (payload.expiresAt) setHoldExpiresAt((prevExp) => prevExp ?? payload.expiresAt ?? null)
      }
    })

    source.addEventListener('SEAT_RELEASED', (ev) => {
      const payload = JSON.parse((ev as MessageEvent).data) as SseEventPayload
      if (!payload.seatId) return
      const isMe = payload.sessionToken === sessionToken

      setSeats((prev) =>
        prev.map((s) =>
          s.id === payload.seatId ? { ...s, heldBy: null, heldByBot: false, holdExpiresAt: null } : s,
        ),
      )
      if (isMe) {
        setSelectedSeats((prev) => {
          const next = new Set(prev)
          next.delete(payload.seatId!)
          if (next.size === 0) setHoldExpiresAt(null)
          return next
        })
      }
    })

    source.addEventListener('SEAT_EXPIRED', (ev) => {
      const payload = JSON.parse((ev as MessageEvent).data) as SseEventPayload
      if (!payload.seatId) return
      const isMe = payload.sessionToken === sessionToken

      setSeats((prev) =>
        prev.map((s) =>
          s.id === payload.seatId ? { ...s, heldBy: null, heldByBot: false, holdExpiresAt: null } : s,
        ),
      )
      if (isMe) {
        setSelectedSeats((prev) => {
          const next = new Set(prev)
          next.delete(payload.seatId!)
          if (next.size === 0) setHoldExpiresAt(null)
          return next
        })
        setToast({
          kind: 'error',
          message: `Hold on seat ${payload.seatCode ?? ''} expired after 10 minutes.`,
        })
      }
    })

    source.addEventListener('SEAT_BOOKED', (ev) => {
      const payload = JSON.parse((ev as MessageEvent).data) as SseEventPayload
      const bookedIds = new Set(payload.seatIds ?? [])
      setSeats((prev) =>
        prev.map((s) =>
          bookedIds.has(s.id)
            ? {
                ...s,
                status: 'BOOKED',
                version: s.version + 1,
                heldBy: null,
                heldByBot: false,
                holdExpiresAt: null,
              }
            : s,
        ),
      )
      setSelectedSeats((prev) => {
        const next = new Set(prev)
        for (const id of bookedIds) next.delete(id)
        if (next.size === 0) setHoldExpiresAt(null)
        return next
      })
    })

    source.addEventListener('VIEWER_COUNT', (ev) => {
      const payload = JSON.parse((ev as MessageEvent).data) as SseEventPayload
      if (typeof payload.viewerCount === 'number') {
        setViewerCount(payload.viewerCount)
      }
    })

    source.addEventListener('TELEMETRY', (ev) => {
      const payload = JSON.parse((ev as MessageEvent).data) as SseEventPayload
      if (typeof payload.viewerCount === 'number') {
        setViewerCount(payload.viewerCount)
      }
    })

    return () => {
      source.close()
    }
  }, [
    initialShowtime.id,
    preferences.seatPreference,
    preferences.seatAlignment,
    prefExpParam,
    reqWheelchair,
    avoid4DX,
    maxPrice,
    sessionToken,
  ])

  // Dynamic Best-Seat Scorer re-ranked on every seat state / SSE update
  const scorableSeats = useMemo(
    () =>
      seats.map((s) => ({
        id: s.id,
        seatCode: s.seatCode,
        rowLabel: s.rowLabel,
        colNumber: s.colNumber,
        zone: s.zone,
        seatType: s.seatType,
        priceCents: s.priceCents,
        isAvailable: s.status === 'AVAILABLE' && s.heldBy !== 'other',
      })),
    [seats],
  )

  const recommendations = useMemo<RecommendedSeatGroupDTO[]>(() => {
    if (scorableSeats.length === 0) return []
    return rankRecommendedSeatGroups(
      scorableSeats,
      showtime.experience,
      partySize,
      preferences.seatPreference,
      4,
      {
        seatAlignment: preferences.seatAlignment,
        preferredExperiences: preferences.preferredExperiences,
        hardFilters: preferences.hardFilters,
        maxTicketPriceCents: preferences.context.maxTicketPriceCents,
      },
    )
  }, [
    scorableSeats,
    showtime.experience,
    partySize,
    preferences.seatPreference,
    preferences.seatAlignment,
    preferences.preferredExperiences,
    preferences.hardFilters,
    preferences.context.maxTicketPriceCents,
  ])

  const guideScore = useMemo(
    () =>
      calculateAdTempusGuideScore({
        movie,
        preferences,
        experience: showtime.experience,
        availableSeats: scorableSeats,
        showtimeMeta: {
          startsAt: showtime.startsAt,
          distanceMiles: showtime.distanceMiles,
          city: showtime.city,
          bookingFeeCents: showtime.bookingFeeCents,
          minSeatPriceCents: showtime.minSeatPriceCents,
          closedCaptioning: showtime.closedCaptioning,
          audioDescription: showtime.audioDescription,
          hasAccessibleOpen: showtime.hasAccessibleOpen,
        },
        implicitSignals,
      }),
    [movie, preferences, showtime, scorableSeats, implicitSignals],
  )

  // Respond to Ad Tempus Guide "Explore recommended seats" trigger
  useEffect(() => {
    if (highlightTrigger === 0 || recommendations.length === 0) return
    const top = recommendations[0]
    setHighlightedIds(new Set(top.seatIds))
    setToast({
      kind: 'info',
      message: `Top recommendation highlighted: ${top.label} (Score ${top.score})`,
    })
  }, [highlightTrigger, recommendations])

  const handleSeatClick = useCallback(
    async (seat: ShowtimeSeatDTO) => {
      if (seat.status === 'BOOKED' || seat.heldBy === 'other' || busySeatIds.has(seat.id)) {
        return
      }

      setToast(null)
      setBusySeatIds((prev) => new Set(prev).add(seat.id))

      const isCurrentlySelected = selectedSeats.has(seat.id)

      try {
        if (isCurrentlySelected) {
          const res = await fetch(
            `/api/showtimes/${encodeURIComponent(showtime.id)}/holds/${encodeURIComponent(seat.id)}`,
            {
              method: 'DELETE',
              headers: { 'X-Session-Token': sessionToken },
              credentials: 'include',
            },
          )
          const data = (await res.json()) as { hold?: { seatIds: string[]; expiresAt: string | null } }
          if (res.ok && data.hold) {
            setSelectedSeats(new Set(data.hold.seatIds))
            setHoldExpiresAt(data.hold.expiresAt)
          }
        } else {
          const res = await fetch(`/api/showtimes/${encodeURIComponent(showtime.id)}/holds`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Session-Token': sessionToken,
            },
            credentials: 'include',
            body: JSON.stringify({ seatId: seat.id }),
          })
          const data = (await res.json()) as {
            error?: string
            expiresAt?: string
            hold?: { seatIds: string[]; expiresAt: string | null }
          }

          if (!res.ok) {
            setToast({
              kind: 'error',
              message: data.error ?? 'Could not hold seat due to a conflict.',
            })
            return
          }

          if (data.hold) {
            setSelectedSeats(new Set(data.hold.seatIds))
            setHoldExpiresAt(data.hold.expiresAt)
          }
        }
      } catch {
        setToast({
          kind: 'error',
          message: 'Unable to update your seat selection. Please try again.',
        })
      } finally {
        setBusySeatIds((prev) => {
          const next = new Set(prev)
          next.delete(seat.id)
          return next
        })
      }
    },
    [busySeatIds, selectedSeats, sessionToken, showtime.id],
  )

  const handleApplyRecommendation = async (group: RecommendedSeatGroupDTO) => {
    setToast(null)
    setHighlightedIds(new Set(group.seatIds))

    // Release any existing holds not in the target group so picking is clean
    for (const currentId of selectedSeats) {
      if (!group.seatIds.includes(currentId)) {
        await fetch(
          `/api/showtimes/${encodeURIComponent(showtime.id)}/holds/${encodeURIComponent(currentId)}`,
          {
            method: 'DELETE',
            headers: { 'X-Session-Token': sessionToken },
            credentials: 'include',
          },
        )
      }
    }

    for (const targetId of group.seatIds) {
      if (selectedSeats.has(targetId)) continue
      const res = await fetch(`/api/showtimes/${encodeURIComponent(showtime.id)}/holds`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Session-Token': sessionToken,
        },
        credentials: 'include',
        body: JSON.stringify({ seatId: targetId }),
      })
      const data = (await res.json()) as {
        error?: string
        hold?: { seatIds: string[]; expiresAt: string | null }
      }
      if (!res.ok) {
        setToast({ kind: 'error', message: data.error ?? 'Seat conflict while applying recommendation.' })
        return
      }
      if (data.hold) {
        setSelectedSeats(new Set(data.hold.seatIds))
        setHoldExpiresAt(data.hold.expiresAt)
      }
    }
  }

  const selectedSeatObjects = useMemo(
    () => seats.filter((s) => selectedSeats.has(s.id)),
    [seats, selectedSeats],
  )

  const subtotalCents = useMemo(
    () => selectedSeatObjects.reduce((sum, s) => sum + s.priceCents, 0),
    [selectedSeatObjects],
  )

  const feeCents = selectedSeatObjects.length > 0 ? showtime.bookingFeeCents : 0
  const totalCents = subtotalCents + feeCents

  const seatsByRow = useMemo(() => {
    const map = new Map<string, ShowtimeSeatDTO[]>()
    for (const s of seats) {
      const list = map.get(s.rowLabel) ?? []
      list.push(s)
      map.set(s.rowLabel, list)
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.colNumber - b.colNumber)
    }
    return map
  }, [seats])

  const formattedTime = new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(showtime.startsAt))

  return (
    <section className="seat-page">
      <div className="booking-progress">
        <button type="button" className="back-link" onClick={onBack}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path d="M13 8H3M7 4 3 8l4 4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Showtimes
        </button>
        <div>
          <span className="done">1</span>
          <i />
          <span className="current">2</span>
          <i />
          <span>3</span>
        </div>
        <p>
          {movie.title} · {showtime.experience}
        </p>
      </div>

      <div className="seat-layout">
        <div className="seat-picker">
          <div className="seat-heading">
            <p className="section-kicker">
              {showtime.provider.toUpperCase()} · {showtime.auditorium.toUpperCase()}
            </p>
            <h1>Select Your Seats</h1>
            <p>
              {showtime.theaterName} · {formattedTime}
            </p>
          </div>

          <div className="live-bar-row">
            <div className="live-demand tabular-nums">
              <span className="live-dot" aria-hidden="true" />
              <span>
                <strong>{viewerCount}</strong> {viewerCount === 1 ? 'person' : 'people'} viewing now
              </span>
            </div>

            {selectedSeatObjects.length > 0 && holdExpiresAt && (
              <div className="hold-timer-badge mono-num" aria-live="polite">
                Hold expires in {formatCountdown(holdExpiresAt, nowMs)}
              </div>
            )}
          </div>

          {toast && (
            <div className={`toast-banner ${toast.kind === 'info' ? 'info' : ''}`} role="status">
              <span>{toast.message}</span>
              <button type="button" onClick={() => setToast(null)} aria-label="Dismiss notification">
                ✕
              </button>
            </div>
          )}

          <div className="screen">SCREEN · {showtime.experience.toUpperCase()}</div>

          <div className="seat-map" role="group" aria-label="Auditorium seat map">
            {SEAT_ROWS.map((row) => {
              const rowSeats = seatsByRow.get(row) ?? []
              return (
                <div key={row} className="seat-row">
                  <em>{row}</em>
                  {rowSeats.map((seat) => {
                    const isBooked = seat.status === 'BOOKED'
                    const isHeldOther = seat.heldBy === 'other'
                    const isSelected = selectedSeats.has(seat.id)
                    const isRecommended = highlightedIds.has(seat.id) && !isBooked && !isHeldOther
                    const isAccessible =
                      seat.seatType === 'WHEELCHAIR' || seat.seatType === 'COMPANION'

                    const typeTitle =
                      seat.seatType === 'WHEELCHAIR'
                        ? 'Accessible wheelchair space (ground-level entry)'
                        : seat.seatType === 'COMPANION'
                          ? 'Companion seat adjacent to wheelchair space'
                          : seat.seatType === 'RECLINER'
                            ? 'Luxury power recliner'
                            : 'Standard auditorium seat'

                    const stateClass = isBooked
                      ? 'booked'
                      : isHeldOther
                        ? 'held-other'
                        : isSelected
                          ? 'selected'
                          : seat.seatType === 'RECLINER'
                            ? 'recliner'
                            : seat.seatType === 'WHEELCHAIR'
                              ? 'wheelchair'
                              : seat.seatType === 'COMPANION'
                                ? 'companion'
                                : ''

                    return (
                      <button
                        key={seat.id}
                        type="button"
                        disabled={isBooked || isHeldOther || busySeatIds.has(seat.id)}
                        className={`seat-btn ${stateClass} ${isRecommended ? 'recommended' : ''}`}
                        onClick={() => handleSeatClick(seat)}
                        title={`${seat.seatCode} · ${typeTitle} · $${(seat.priceCents / 100).toFixed(2)}`}
                        aria-label={`Seat ${seat.seatCode}, ${seat.seatType.toLowerCase()}, ${
                          isBooked
                            ? 'booked'
                            : isHeldOther
                              ? 'held by another viewer'
                              : isSelected
                                ? 'selected by you'
                                : 'available'
                        }, $${(seat.priceCents / 100).toFixed(2)}. ${isAccessible ? typeTitle : ''}`}
                      >
                        <span className="seat-code-mini">{seat.seatCode}</span>
                        <span className="seat-type-tag" aria-hidden="true">
                          {seat.seatType === 'WHEELCHAIR' ? (
                            <Accessibility size={10} />
                          ) : seat.seatType === 'COMPANION' ? (
                            <Users size={10} />
                          ) : seat.seatType === 'RECLINER' ? (
                            <Armchair size={10} />
                          ) : (
                            'STD'
                          )}
                        </span>
                      </button>
                    )
                  })}
                  <em>{row}</em>
                </div>
              )
            })}
          </div>

          <div className="seat-legend">
            <span>
              <i className="recliner-box" /> Recliner
            </span>
            <span>
              <i /> Standard
            </span>
            <span>
              <i className="access-box" /> Wheelchair / Companion
            </span>
            <span>
              <i className="chosen" /> Your Hold
            </span>
            <span>
              <i className="held-box" /> Held by Another Guest
            </span>
            <span>
              <i className="taken" /> Booked
            </span>
          </div>

          <div className="zone-guide">
            <span>FRONT: A–B (ACCESSIBLE ROW A)</span>
            <span>SWEET SPOT: C–D (RECLINERS)</span>
            <span>BACK: E–F</span>
          </div>
        </div>

        <aside className="booking-summary">
          <div className="summary-art">
            <img src={getMovieArtworkSrc(movie.artKey)} alt={movie.title} />
          </div>

          <div>
            <p className="section-kicker">
              GUIDE SCORE · {guideScore.score}/100 ({guideScore.tierLabel.toUpperCase()})
            </p>
            <h2>{movie.title}</h2>
            {!guideScore.isDefault && (
              <p className="prefs-tier-note tabular-nums">
                Film Match {guideScore.filmMatchScore}% · Seat &amp; Hall Fit {guideScore.seatAuditoriumScore}%
              </p>
            )}
          </div>

          <div className="scorer-panel">
            <div className="scorer-header">
              <span className="section-kicker">BEST-SEAT SCORER</span>
              <select
                aria-label="Party size"
                value={partySize}
                onChange={(e) => setPartySize(Number(e.target.value))}
              >
                {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? 'seat' : 'seats'}
                  </option>
                ))}
              </select>
            </div>
            {recommendations.length === 0 ? (
              <p className="hold-note">
                {reqWheelchair
                  ? `No accessible wheelchair/companion run of ${partySize} seats available.`
                  : avoid4DX && showtime.experience === '4DX'
                    ? '4DX screening blocked by your hard Avoid 4DX filter.'
                    : `No contiguous run of ${partySize} seats available.`}
              </p>
            ) : (
              recommendations.map((rec) => (
                <button
                  key={rec.seatIds.join(',')}
                  type="button"
                  className="scorer-pick"
                  onClick={() => handleApplyRecommendation(rec)}
                >
                  <span>{rec.label}</span>
                  <small className="mono-num">Score {rec.score}</small>
                </button>
              ))
            )}
          </div>

          <dl className="tabular-nums">
            <div>
              <dt>Theater</dt>
              <dd>{showtime.theaterName}</dd>
            </div>
            <div>
              <dt>Experience</dt>
              <dd>{showtime.experience}</dd>
            </div>
            <div>
              <dt>Selected ({selectedSeatObjects.length}/8)</dt>
              <dd>
                {selectedSeatObjects.length > 0
                  ? selectedSeatObjects.map((s) => s.seatCode).join(', ')
                  : 'Click a seat to hold'}
              </dd>
            </div>
            <div>
              <dt>Tickets Subtotal</dt>
              <dd>${(subtotalCents / 100).toFixed(2)}</dd>
            </div>
            <div>
              <dt>{showtime.provider} Booking Fee</dt>
              <dd>${(feeCents / 100).toFixed(2)}</dd>
            </div>
          </dl>

          <div className="total tabular-nums">
            <span>Total</span>
            <strong>${(totalCents / 100).toFixed(2)}</strong>
          </div>

          <button
            type="button"
            className="primary-button full"
            disabled={selectedSeatObjects.length === 0}
            onClick={() =>
              onProceedToCheckout({
                seats: selectedSeatObjects,
                holdExpiresAt,
                showtime,
              })
            }
          >
            Continue to checkout
          </button>
          <p className="hold-note">
            Seats are held for 10 minutes while you complete your booking.
          </p>
        </aside>
      </div>
    </section>
  )
}
