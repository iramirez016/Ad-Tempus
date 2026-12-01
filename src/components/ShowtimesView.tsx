import React, { useEffect, useMemo, useState } from 'react'
import { calculateAdTempusGuideScore } from '../shared/scorer'
import type {
  GuidePreferencesDTO,
  ImplicitSignalsDTO,
  MovieDTO,
  ShowtimeSummaryDTO,
} from '../shared/types'
import { formatDuration } from './MoviePreview'

export interface FilterState {
  city: string
  experience: string
  seatZone: string
}

export const CITY_OPTIONS = ['All Locations', 'San Francisco', 'Oakland'] as const
export const EXPERIENCE_OPTIONS = [
  'All Formats',
  'IMAX',
  'Dolby Cinema',
  '4DX',
  'RPX',
  'Standard',
] as const

interface ShowtimesViewProps {
  movie: MovieDTO
  filters: FilterState
  preferences: GuidePreferencesDTO
  implicitSignals?: ImplicitSignalsDTO
  onChangeFilters: (next: FilterState) => void
  onSelectShowtime: (showtime: ShowtimeSummaryDTO) => void
  onBack: () => void
}

export default function ShowtimesView({
  movie,
  filters,
  preferences,
  implicitSignals,
  onChangeFilters,
  onSelectShowtime,
  onBack,
}: ShowtimesViewProps) {
  const [showtimes, setShowtimes] = useState<ShowtimeSummaryDTO[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [showExcluded, setShowExcluded] = useState(false)

  const prefExpParam = preferences.preferredExperiences.join(',')
  const reqWheelchair = preferences.hardFilters.requireWheelchairCompanion
  const avoid4DX = preferences.hardFilters.avoidMotion4DX
  const maxPrice = preferences.context.maxTicketPriceCents ?? 0

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)

    const params = new URLSearchParams({
      movieId: movie.id,
      city: filters.city,
      experience: filters.experience,
      seatPreference: preferences.seatPreference,
      seatAlignment: preferences.seatAlignment,
      preferredExperiences: prefExpParam,
      requireWheelchairCompanion: String(reqWheelchair),
      avoidMotion4DX: String(avoid4DX),
      maxTicketPriceCents: String(maxPrice),
    })

    fetch(`/api/showtimes?${params.toString()}`, { credentials: 'include' })
      .then(async (res) => {
        if (!res.ok) throw new Error('Unable to load live showtimes')
        return (await res.json()) as { showtimes: ShowtimeSummaryDTO[] }
      })
      .then((data) => {
        if (active) setShowtimes(data.showtimes)
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load showtimes')
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [
    movie.id,
    filters.city,
    filters.experience,
    preferences.seatPreference,
    preferences.seatAlignment,
    prefExpParam,
    reqWheelchair,
    avoid4DX,
    maxPrice,
  ])

  const evaluatedShowtimes = useMemo(() => {
    return showtimes.map((slot) => {
      const guide = calculateAdTempusGuideScore({
        movie,
        preferences,
        experience: slot.experience,
        showtimeMeta: {
          startsAt: slot.startsAt,
          distanceMiles: slot.distanceMiles,
          city: slot.city,
          bookingFeeCents: slot.bookingFeeCents,
          minSeatPriceCents: slot.minSeatPriceCents,
          closedCaptioning: slot.closedCaptioning,
          audioDescription: slot.audioDescription,
          hasAccessibleOpen: slot.hasAccessibleOpen,
        },
        implicitSignals,
      })
      return { slot, guide }
    })
  }, [showtimes, movie, preferences, implicitSignals])

  const excludedCount = useMemo(
    () => evaluatedShowtimes.filter((item) => item.guide.excluded).length,
    [evaluatedShowtimes],
  )

  const groupedByTheater = useMemo(() => {
    const visible = showExcluded
      ? evaluatedShowtimes
      : evaluatedShowtimes.filter((item) => !item.guide.excluded)

    const map = new Map<
      string,
      {
        theaterId: string
        theaterName: string
        provider: string
        address: string
        distanceMiles: number
        bookingFeeCents: number
        items: typeof evaluatedShowtimes
      }
    >()

    for (const item of visible) {
      const st = item.slot
      const existing = map.get(st.theaterId)
      if (!existing) {
        map.set(st.theaterId, {
          theaterId: st.theaterId,
          theaterName: st.theaterName,
          provider: st.provider,
          address: st.address,
          distanceMiles: st.distanceMiles,
          bookingFeeCents: st.bookingFeeCents,
          items: [item],
        })
      } else {
        existing.items.push(item)
      }
    }

    return Array.from(map.values()).sort((a, b) => a.distanceMiles - b.distanceMiles)
  }, [evaluatedShowtimes, showExcluded])

  return (
    <section className="page-shell">
      <button type="button" className="back-link" onClick={onBack}>
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <path d="M13 8H3M7 4 3 8l4 4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        Back to film preview
      </button>

      <div className="showtime-heading">
        <div className={`mini-poster ${movie.artKey}`} />
        <div>
          <p className="section-kicker">
            {movie.releaseStatus === 'coming-soon' ? 'ADVANCE PRE-SALE SCHEDULE' : 'LIVE SHOWTIME AVAILABILITY'}
          </p>
          <h1>{movie.title}</h1>
          <p>
            {movie.rating} · {formatDuration(movie.durationMinutes)} · {movie.genre} · {movie.audienceScore}% Audience
          </p>
        </div>
      </div>

      <div className="theater-toolbar">
        <div>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10z" />
            <circle cx="12" cy="11" r="2.2" />
          </svg>
          <span>
            {filters.city} · {filters.experience} · {showtimes.length - excludedCount} qualifying screenings
          </span>
        </div>

        <div>
          <select
            aria-label="Filter city"
            value={filters.city}
            onChange={(e) => onChangeFilters({ ...filters, city: e.target.value })}
            className="bg-transparent border border-[#30302b] px-3 py-1.5 text-xs"
          >
            {CITY_OPTIONS.map((city) => (
              <option key={city} value={city} className="bg-[#191916] text-[#f6f3ea]">
                {city}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter format"
            value={filters.experience}
            onChange={(e) => onChangeFilters({ ...filters, experience: e.target.value })}
            className="bg-transparent border border-[#30302b] px-3 py-1.5 text-xs"
          >
            {EXPERIENCE_OPTIONS.map((exp) => (
              <option key={exp} value={exp} className="bg-[#191916] text-[#f6f3ea]">
                {exp}
              </option>
            ))}
          </select>

          {(filters.city !== 'All Locations' || filters.experience !== 'All Formats') && (
            <button
              type="button"
              className="secondary-button"
              onClick={() => onChangeFilters({ ...filters, city: 'All Locations', experience: 'All Formats' })}
            >
              Reset filters
            </button>
          )}
        </div>
      </div>

      {excludedCount > 0 && (
        <div className="hard-filter-notice" role="status">
          <span>
            {excludedCount} {excludedCount === 1 ? 'screening' : 'screenings'} excluded by your hard
            non-negotiable filters.
          </span>
          <button
            type="button"
            className="prefs-skip-link"
            onClick={() => setShowExcluded((prev) => !prev)}
          >
            {showExcluded ? 'Hide excluded' : 'Show excluded reasons'}
          </button>
        </div>
      )}

      {loading ? (
        <div className="data-empty">Querying live seat availability across theaters...</div>
      ) : error ? (
        <div className="data-empty">{error}</div>
      ) : groupedByTheater.length === 0 ? (
        <div className="data-empty">
          No qualifying screenings match your filters. Try adjusting your format, city, or hard requirements.
        </div>
      ) : (
        groupedByTheater.map((group) => (
          <article key={group.theaterId} className="theater-card">
            <div className="theater-info">
              <p className="section-kicker">
                {group.provider.toUpperCase()} · {group.distanceMiles.toFixed(1)} MI · FEE ${(group.bookingFeeCents / 100).toFixed(2)}
              </p>
              <h2>{group.theaterName}</h2>
              <p className="theater-address">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10z" />
                  <circle cx="12" cy="11" r="2.2" />
                </svg>
                {group.address}
              </p>

              <div className="zone-summary tabular-nums">
                <span>
                  Front open:{' '}
                  <strong>{group.items.reduce((acc, s) => Math.max(acc, s.slot.zoneAvailability.front), 0)}</strong>
                </span>
                <span>
                  Middle open:{' '}
                  <strong>{group.items.reduce((acc, s) => Math.max(acc, s.slot.zoneAvailability.middle), 0)}</strong>
                </span>
                <span>
                  Back open:{' '}
                  <strong>{group.items.reduce((acc, s) => Math.max(acc, s.slot.zoneAvailability.back), 0)}</strong>
                </span>
              </div>
            </div>

            <div className="time-list">
              {group.items.map(({ slot, guide }) => {
                const dateLabel = new Intl.DateTimeFormat('en-US', {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                }).format(new Date(slot.startsAt))
                const timeLabel = new Intl.DateTimeFormat('en-US', {
                  hour: 'numeric',
                  minute: '2-digit',
                }).format(new Date(slot.startsAt))

                const accessTags = [
                  slot.closedCaptioning ? 'CC' : null,
                  slot.audioDescription ? 'AD' : null,
                  slot.hasAccessibleOpen ? 'WC' : null,
                ]
                  .filter(Boolean)
                  .join('/')

                return (
                  <button
                    key={slot.id}
                    type="button"
                    disabled={guide.excluded}
                    className={`time-slot-btn ${guide.excluded ? 'excluded' : ''}`}
                    onClick={() => onSelectShowtime(slot)}
                  >
                    <div className="time-slot-top">
                      <strong>
                        {dateLabel} · {timeLabel}
                      </strong>
                      <span className="tabular-nums">
                        {slot.experience} · from ${(slot.minSeatPriceCents / 100).toFixed(0)}
                      </span>
                    </div>
                    <div className="time-slot-meta tabular-nums">
                      {slot.auditorium} · {slot.totalAvailable} open
                      {accessTags ? ` · ${accessTags}` : ''}
                    </div>
                    <div className="time-slot-best tabular-nums">
                      {guide.excluded
                        ? guide.excludedReasons[0]
                        : `${slot.bestSeatLabel} · Guide ${guide.score}/100 (${guide.tierLabel}) · Film ${guide.filmMatchScore}% / Hall ${guide.seatAuditoriumScore}%`}
                    </div>
                  </button>
                )
              })}
            </div>
          </article>
        ))
      )}
    </section>
  )
}
