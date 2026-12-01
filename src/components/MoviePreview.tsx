import React, { useEffect, useState } from 'react'
import type { MovieDTO } from '../shared/types'

const ARTWORK_BY_KEY: Record<string, { src: string; formats: string[] }> = {
  titan: { src: '/echoes-of-titan.jpg', formats: ['IMAX LASER', 'DOLBY CINEMA', '70MM'] },
  afterglow: { src: '/previews/afterglow.jpg', formats: ['DOLBY CINEMA', 'STANDARD'] },
  signal: { src: '/previews/signal.jpg', formats: ['IMAX LASER', 'RPX', 'STANDARD'] },
  reckoning: { src: '/previews/reckoning.jpg', formats: ['4DX', 'IMAX LASER', 'STANDARD'] },
}

export function getMovieArtworkSrc(artKey: string): string {
  return ARTWORK_BY_KEY[artKey]?.src ?? '/echoes-of-titan.jpg'
}

export function getMovieFormats(artKey: string): string[] {
  return ARTWORK_BY_KEY[artKey]?.formats ?? ['IMAX LASER', 'STANDARD']
}

export function formatDuration(minutes: number): string {
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`
}

interface MoviePreviewProps {
  movie: MovieDTO
  onGetTickets: () => void
}

export default function MoviePreview({ movie, onGetTickets }: MoviePreviewProps) {
  const [isPlaying, setIsPlaying] = useState(true)
  const [scene, setScene] = useState(0)
  const [isMuted, setIsMuted] = useState(true)

  useEffect(() => {
    if (!isPlaying) return
    const timer = window.setInterval(() => {
      setScene((prev) => (prev + 1) % 3)
    }, 4500)
    return () => window.clearInterval(timer)
  }, [isPlaying])

  useEffect(() => {
    setScene(0)
  }, [movie.id])

  const src = getMovieArtworkSrc(movie.artKey)
  const formats = getMovieFormats(movie.artKey)

  return (
    <section className="hero" aria-label={`Preview for ${movie.title}`}>
      <img
        src={src}
        alt={`${movie.title} cinematic still`}
        className={`preview-image ${isPlaying ? 'playing' : ''} scene-${scene}`}
      />
      <div className="hero-overlay" />
      {isPlaying && <div className="preview-scan" />}

      <div className="preview-controls">
        <div className="preview-status">
          <span>{isPlaying ? `PREVIEW REEL · SCENE ${scene + 1}/3` : 'PREVIEW PAUSED'}</span>
          <strong>{movie.title}</strong>
        </div>

        <div className="preview-progress" aria-hidden="true">
          {[0, 1, 2].map((idx) => (
            <span key={idx} className={scene === idx ? 'active' : ''} />
          ))}
        </div>

        <button
          type="button"
          onClick={() => setIsPlaying((prev) => !prev)}
          aria-label={isPlaying ? 'Pause animated preview' : 'Play animated preview'}
        >
          {isPlaying ? (
            <svg width="11" height="11" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
              <rect x="2" y="1.5" width="2.8" height="9" />
              <rect x="7.2" y="1.5" width="2.8" height="9" />
            </svg>
          ) : (
            <svg width="11" height="11" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
              <polygon points="2.5,1.5 10.5,6 2.5,10.5" />
            </svg>
          )}
        </button>

        <button
          type="button"
          onClick={() => setScene((prev) => (prev + 1) % 3)}
          aria-label="Next preview frame"
        >
          <svg width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <polyline points="5 3 9 7 5 11" />
          </svg>
        </button>

        <button
          type="button"
          onClick={() => setIsMuted((prev) => !prev)}
          aria-label={isMuted ? 'Unmute ambient indicator' : 'Mute ambient indicator'}
        >
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
            <polygon points="3,6 6.5,6 10,3 10,13 6.5,10 3,10" fill="currentColor" stroke="none" />
            <path d="M12.2 5.2a4 4 0 0 1 0 5.6" strokeLinecap="round" />
          </svg>
          {isMuted && <i />}
        </button>
      </div>

      <div className="hero-content">
        <div className="eyebrow">{movie.kicker}</div>
        <p className="hero-kicker">Your movie. Your seat. Your moment.</p>
        <h1>{movie.title}</h1>
        <p className="hero-description">
          {movie.rating} · {formatDuration(movie.durationMinutes)} · {movie.genre} · {movie.audienceScore}% Audience —{' '}
          {movie.description}
        </p>

        <div className="hero-actions">
          <button type="button" className="primary-button" onClick={onGetTickets}>
            Get tickets
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <path d="M3 8h10M9 4l4 4-4 4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <button
            type="button"
            className="round-button"
            onClick={() => setIsPlaying((prev) => !prev)}
            aria-label={isPlaying ? 'Pause preview' : 'Watch preview'}
          >
            {isPlaying ? (
              <svg width="13" height="13" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                <rect x="2" y="1.5" width="2.8" height="9" />
                <rect x="7.2" y="1.5" width="2.8" height="9" />
              </svg>
            ) : (
              <svg width="13" height="13" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                <polygon points="2.5,1.5 10.5,6 2.5,10.5" />
              </svg>
            )}
          </button>
          <span className="watch-label">{isPlaying ? 'Preview playing' : 'Watch preview'}</span>
        </div>
      </div>

      <div className="hero-meta">
        {formats.map((format) => (
          <span key={format}>{format}</span>
        ))}
      </div>
    </section>
  )
}
