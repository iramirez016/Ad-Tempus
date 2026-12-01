import React, { useMemo, useState } from 'react'
import type { MovieDTO } from '../shared/types'
import { formatDuration, getMovieArtworkSrc, getMovieFormats } from './MoviePreview'

type CatalogCategory = 'now-playing' | 'coming-soon' | 'top-rated' | 'family'

interface MovieCatalogProps {
  movies: MovieDTO[]
  selectedMovieId: string
  onSelectMovie: (movieId: string) => void
  onGetTickets: (movieId: string) => void
}

const CATEGORY_TABS: { id: CatalogCategory; label: string }[] = [
  { id: 'now-playing', label: 'Now Playing' },
  { id: 'coming-soon', label: 'Coming Soon' },
  { id: 'top-rated', label: 'Top Rated (90%+)' },
  { id: 'family', label: 'Family (G / PG)' },
]

export default function MovieCatalog({
  movies,
  selectedMovieId,
  onSelectMovie,
  onGetTickets,
}: MovieCatalogProps) {
  const [category, setCategory] = useState<CatalogCategory>('now-playing')
  const [genreFilter, setGenreFilter] = useState<string>('All')

  const genres = useMemo(() => {
    return ['All', ...Array.from(new Set(movies.map((m) => m.genre)))]
  }, [movies])

  const filteredMovies = useMemo(() => {
    const byCat = movies.filter((m) => {
      if (category === 'coming-soon') return m.releaseStatus === 'coming-soon'
      if (category === 'top-rated') return m.audienceScore >= 90
      if (category === 'family') return m.rating === 'G' || m.rating === 'PG'
      return m.releaseStatus === 'now-playing'
    })
    return genreFilter === 'All' ? byCat : byCat.filter((m) => m.genre === genreFilter)
  }, [movies, category, genreFilter])

  const featured =
    filteredMovies.find((m) => m.id === selectedMovieId) ??
    filteredMovies[0] ??
    movies[0]

  return (
    <section className="page-shell">
      <div className="page-title">
        <p className="section-kicker">NOW SHOWING &amp; UPCOMING</p>
        <h1>Explore Films</h1>
        <p>
          Browse current releases and advance pre-sale screenings with real-time seat availability.
        </p>
      </div>

      <div className="genre-tabs" role="tablist" aria-label="Movie categories">
        {CATEGORY_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={category === tab.id}
            className={category === tab.id ? 'active' : ''}
            onClick={() => setCategory(tab.id)}
          >
            {tab.label}
          </button>
        ))}

        {genres.map((genre) => (
          <button
            key={`genre-${genre}`}
            type="button"
            className={genreFilter === genre && genre !== 'All' ? 'active' : ''}
            onClick={() => setGenreFilter(genre)}
          >
            {genre === 'All' ? 'All Genres' : genre}
          </button>
        ))}
      </div>

      {featured && (
        <div className="featured-movie">
          <img src={getMovieArtworkSrc(featured.artKey)} alt={featured.title} />
          <div className="featured-copy">
            <p className="section-kicker">
              {featured.releaseDateLabel.toUpperCase()} · {featured.audienceScore}% AUDIENCE
            </p>
            <h2>{featured.title}</h2>
            <p>{featured.description}</p>
            <div className="format-list">
              <span>
                {featured.rating} · {formatDuration(featured.durationMinutes)}
              </span>
              <span>{featured.genre.toUpperCase()}</span>
              {getMovieFormats(featured.artKey).map((fmt) => (
                <span key={fmt}>{fmt}</span>
              ))}
            </div>
            <button type="button" className="primary-button" onClick={() => onGetTickets(featured.id)}>
              Compare live showtimes
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <path d="M3 8h10M9 4l4 4-4 4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </div>
        </div>
      )}

      {filteredMovies.length === 0 ? (
        <div className="data-empty">
          No films match this combination of category and genre. Select All Genres to view all titles.
        </div>
      ) : (
        <div className="movie-grid expanded">
          {filteredMovies.map((movie) => (
            <button
              key={movie.id}
              type="button"
              className="movie-card"
              onClick={() => {
                onSelectMovie(movie.id)
                onGetTickets(movie.id)
              }}
            >
              <div className={`poster ${movie.artKey}`}>
                <span className="score">{movie.audienceScore}%</span>
                <span className="poster-type">
                  {movie.releaseStatus === 'coming-soon' ? 'COMING SOON' : movie.genre}
                </span>
                <span className="card-preview">FIND SEATS</span>
              </div>
              <div className="movie-copy">
                <h3>{movie.title}</h3>
                <p>
                  {movie.rating} · {formatDuration(movie.durationMinutes)} · {movie.releaseDateLabel}
                </p>
              </div>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
