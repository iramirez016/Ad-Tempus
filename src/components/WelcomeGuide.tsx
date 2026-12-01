import React from 'react'

interface WelcomeGuideProps {
  onStartPreferences: () => void
  onBrowseShowtimes: () => void
  onDismiss: () => void
}

export default function WelcomeGuide({
  onStartPreferences,
  onBrowseShowtimes,
  onDismiss,
}: WelcomeGuideProps) {
  return (
    <section className="welcome-card" aria-label="Welcome to Ad Tempus">
      <div className="welcome-header">
        <div>
          <p className="section-kicker">WELCOME TO AD TEMPUS</p>
          <h2>Find the right movie, theater, and seat in real time.</h2>
          <p className="welcome-lead">
            Ad Tempus helps you compare nearby screenings, see live seat availability, and lock in
            your seats for 10 minutes while you check out.
          </p>
        </div>
        <button
          type="button"
          className="welcome-dismiss"
          onClick={onDismiss}
          aria-label="Dismiss welcome message"
        >
          Dismiss ✕
        </button>
      </div>

      <div className="welcome-features">
        <div className="welcome-feature">
          <span className="welcome-step mono-num">01</span>
          <h3>Live Showtimes &amp; Seat Map</h3>
          <p>
            Pick a film, city, or format above to compare theaters and reserve exact seats with a
            shared 10-minute hold timer.
          </p>
        </div>

        <div className="welcome-feature">
          <span className="welcome-step mono-num">02</span>
          <h3>Ad Tempus Guide Score</h3>
          <p>
            Answer a quick 4-step preference check for row zone, genres, format, and budget to get
            tailored 0–100 match scores and seat picks.
          </p>
        </div>

        <div className="welcome-feature">
          <span className="welcome-step mono-num">03</span>
          <h3>Now Playing &amp; Pre-Sales</h3>
          <p>
            Explore current releases below or open Movies to filter upcoming screenings, family
            picks, and top-rated films.
          </p>
        </div>
      </div>

      <div className="welcome-actions">
        <button type="button" className="primary-button" onClick={onStartPreferences}>
          Start with Preferences
        </button>
        <button type="button" className="secondary-button" onClick={onBrowseShowtimes}>
          Browse Live Showtimes
        </button>
        <span className="welcome-hint">
          Not sure yet? Select any film card below or use the search bar above.
        </span>
      </div>
    </section>
  )
}
