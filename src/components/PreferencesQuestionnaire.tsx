import React, { useEffect, useState } from 'react'
import type { PreferenceDriftSuggestion } from '../shared/implicitSignals'
import {
  AVAILABLE_EXPERIENCES,
  AVAILABLE_GENRES,
  calculateAdTempusGuideScore,
  DEFAULT_GUIDE_PREFERENCES,
} from '../shared/scorer'
import type {
  AnsweredStepsState,
  ExperienceType,
  FeeSensitivity,
  GuidePreferencesDTO,
  HardFilterPreferences,
  ImplicitSignalsDTO,
  MovieDTO,
  MustHaveCategory,
  SeatAlignment,
  SeatPreference,
  ShowtimeWindow,
} from '../shared/types'
import { CITY_OPTIONS } from './ShowtimesView'

interface PreferencesQuestionnaireProps {
  preferences: GuidePreferencesDTO
  implicitSignals: ImplicitSignalsDTO
  driftSuggestion: PreferenceDriftSuggestion | null
  activeMovie?: MovieDTO
  forceEditTrigger?: number
  saving?: boolean
  onSavePreferences: (next: GuidePreferencesDTO) => Promise<void> | void
  onSkipPreferences: () => Promise<void> | void
  onAcceptDriftSuggestion: (suggestion: PreferenceDriftSuggestion) => Promise<void> | void
  onDismissDriftSuggestion: (signature: string) => void
}

const SEAT_ZONES: { id: SeatPreference; title: string; detail: string }[] = [
  { id: 'front', title: 'Front Rows (A–B)', detail: 'Close immersion & ground-level Row A' },
  { id: 'middle', title: 'Middle Sweet Spot (C–D)', detail: 'Optimal sightline & power recliners' },
  { id: 'back', title: 'Back Elevated (E–F)', detail: 'Wide auditorium framing & overview' },
]

const SEAT_ALIGNMENTS: { id: SeatAlignment; title: string; detail: string }[] = [
  { id: 'center', title: 'Center View', detail: 'Dead-center acoustic & screen axis' },
  { id: 'aisle', title: 'Aisle Access', detail: 'Quick entry & exit along row edges' },
  { id: 'accessible', title: 'Accessible', detail: 'Wheelchair & companion row priority' },
]

const HARD_FILTER_OPTIONS: {
  key: keyof HardFilterPreferences
  title: string
  detail: string
}[] = [
  {
    key: 'requireWheelchairCompanion',
    title: 'Require Wheelchair & Companion Seating',
    detail: 'Strictly filter & prioritize open accessible Row A seats',
  },
  {
    key: 'requireClosedCaptioning',
    title: 'Require Closed Captioning (CC)',
    detail: 'Exclude screenings without closed-caption hardware',
  },
  {
    key: 'requireAudioDescription',
    title: 'Require Audio Description (AD)',
    detail: 'Exclude screenings without descriptive audio tracks',
  },
  {
    key: 'avoidMotion4DX',
    title: 'Strictly Avoid 4DX Sensory-Motion',
    detail: 'Exclude all 4DX motion-seat screenings from recommendations',
  },
]

const PRICE_CEILINGS: { value: number | null; label: string }[] = [
  { value: null, label: 'Any Price' },
  { value: 2000, label: '≤ $20' },
  { value: 2500, label: '≤ $25' },
  { value: 3000, label: '≤ $30' },
]

const FEE_OPTIONS: { id: FeeSensitivity; label: string }[] = [
  { id: 'strict', label: 'Strict (Low Fee)' },
  { id: 'balanced', label: 'Balanced' },
  { id: 'low', label: 'Flexible' },
]

const WINDOW_OPTIONS: { id: ShowtimeWindow; label: string; sub: string }[] = [
  { id: 'any', label: 'Any Time', sub: 'All hours' },
  { id: 'matinee', label: 'Matinee', sub: 'Before 5 PM' },
  { id: 'evening', label: 'Evening', sub: '5 PM – 9 PM' },
  { id: 'late-night', label: 'Late-Night', sub: '9 PM+' },
]

const MUST_HAVE_OPTIONS: { id: MustHaveCategory; label: string }[] = [
  { id: 'none', label: 'Balanced (None)' },
  { id: 'seats', label: 'Seats' },
  { id: 'genres', label: 'Genres' },
  { id: 'experience', label: 'Experience' },
  { id: 'context', label: 'Logistics' },
]

export default function PreferencesQuestionnaire({
  preferences,
  implicitSignals,
  driftSuggestion,
  activeMovie,
  forceEditTrigger = 0,
  saving = false,
  onSavePreferences,
  onSkipPreferences,
  onAcceptDriftSuggestion,
  onDismissDriftSuggestion,
}: PreferencesQuestionnaireProps) {
  const [editing, setEditing] = useState<boolean>(preferences.status === 'unconfigured')
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1)

  const [seatPreference, setSeatPreference] = useState<SeatPreference>(preferences.seatPreference)
  const [seatAlignment, setSeatAlignment] = useState<SeatAlignment>(preferences.seatAlignment)
  const [favoriteGenres, setFavoriteGenres] = useState<string[]>(preferences.favoriteGenres)
  const [preferredExperiences, setPreferredExperiences] = useState<ExperienceType[]>(
    preferences.preferredExperiences,
  )
  const [hardFilters, setHardFilters] = useState<HardFilterPreferences>({
    ...preferences.hardFilters,
  })
  const [mustHaveCategory, setMustHaveCategory] = useState<MustHaveCategory>(
    preferences.mustHaveCategory,
  )
  const [maxTicketPriceCents, setMaxTicketPriceCents] = useState<number | null>(
    preferences.context.maxTicketPriceCents,
  )
  const [feeSensitivity, setFeeSensitivity] = useState<FeeSensitivity>(
    preferences.context.feeSensitivity,
  )
  const [preferredCity, setPreferredCity] = useState<string>(preferences.context.preferredCity)
  const [maxDistanceMiles, setMaxDistanceMiles] = useState<number>(
    preferences.context.maxDistanceMiles,
  )
  const [showtimeWindow, setShowtimeWindow] = useState<ShowtimeWindow>(
    preferences.context.showtimeWindow,
  )
  const [answeredSteps, setAnsweredSteps] = useState<AnsweredStepsState>({
    ...preferences.answeredSteps,
  })

  useEffect(() => {
    setSeatPreference(preferences.seatPreference)
    setSeatAlignment(preferences.seatAlignment)
    setFavoriteGenres(preferences.favoriteGenres)
    setPreferredExperiences(preferences.preferredExperiences)
    setHardFilters({ ...preferences.hardFilters })
    setMustHaveCategory(preferences.mustHaveCategory)
    setMaxTicketPriceCents(preferences.context.maxTicketPriceCents)
    setFeeSensitivity(preferences.context.feeSensitivity)
    setPreferredCity(preferences.context.preferredCity)
    setMaxDistanceMiles(preferences.context.maxDistanceMiles)
    setShowtimeWindow(preferences.context.showtimeWindow)
    setAnsweredSteps({ ...preferences.answeredSteps })
    if (preferences.status === 'unconfigured') {
      setEditing(true)
    }
  }, [preferences])

  useEffect(() => {
    if (forceEditTrigger > 0) {
      setStep(1)
      setEditing(true)
    }
  }, [forceEditTrigger])

  const draftPrefs: GuidePreferencesDTO = {
    seatPreference,
    seatAlignment,
    favoriteGenres,
    preferredExperiences,
    hardFilters,
    mustHaveCategory,
    context: {
      maxTicketPriceCents,
      feeSensitivity,
      preferredCity,
      maxDistanceMiles,
      showtimeWindow,
    },
    answeredSteps,
    status: 'completed',
  }

  const previewScore = calculateAdTempusGuideScore({
    movie: activeMovie ?? {
      title: 'Echoes of Titan',
      genre: 'Sci-Fi',
      audienceScore: 94,
    },
    preferences: editing ? draftPrefs : preferences,
    implicitSignals,
  })

  const markStepAnswered = (key: keyof AnsweredStepsState) => {
    setAnsweredSteps((prev) => (prev[key] ? prev : { ...prev, [key]: true }))
  }

  const toggleHardFilter = (key: keyof HardFilterPreferences) => {
    setHardFilters((prev) => {
      const nextVal = !prev[key]
      const updated = { ...prev, [key]: nextVal }
      if (key === 'avoidMotion4DX' && nextVal) {
        setPreferredExperiences((exps) => exps.filter((e) => e !== '4DX'))
      }
      if (key === 'requireWheelchairCompanion' && nextVal) {
        setSeatAlignment('accessible')
      }
      return updated
    })
    markStepAnswered('seats')
  }

  const toggleGenre = (genre: string) => {
    setFavoriteGenres((prev) =>
      prev.includes(genre) ? prev.filter((g) => g !== genre) : [...prev, genre],
    )
    markStepAnswered('genres')
  }

  const toggleExperience = (exp: ExperienceType) => {
    if (exp === '4DX' && hardFilters.avoidMotion4DX) return
    setPreferredExperiences((prev) =>
      prev.includes(exp) ? prev.filter((e) => e !== exp) : [...prev, exp],
    )
    markStepAnswered('experience')
  }

  const saveDraft = async (stepsOverride?: AnsweredStepsState) => {
    const finalSteps = stepsOverride ?? answeredSteps
    const anyAnswered = Object.values(finalSteps).some(Boolean)
    if (!anyAnswered) {
      await handleSkipAll()
      return
    }
    await onSavePreferences({
      ...draftPrefs,
      answeredSteps: finalSteps,
      status: 'completed',
    })
    setEditing(false)
  }

  const handleSkipCurrentStep = async () => {
    const stepKey: keyof AnsweredStepsState =
      step === 1 ? 'seats' : step === 2 ? 'genres' : step === 3 ? 'experience' : 'context'
    const nextSteps: AnsweredStepsState = { ...answeredSteps, [stepKey]: false }
    setAnsweredSteps(nextSteps)

    if (stepKey === 'genres') setFavoriteGenres([])
    if (stepKey === 'experience') setPreferredExperiences([])
    if (stepKey === 'context') {
      setMustHaveCategory('none')
      setMaxTicketPriceCents(null)
      setFeeSensitivity('balanced')
      setPreferredCity('All Locations')
      setMaxDistanceMiles(15)
      setShowtimeWindow('any')
    }

    if (step < 4) {
      setStep((s) => (s === 1 ? 2 : s === 2 ? 3 : 4))
    } else {
      await saveDraft(nextSteps)
    }
  }

  const handleSkipAll = async () => {
    setSeatPreference(DEFAULT_GUIDE_PREFERENCES.seatPreference)
    setSeatAlignment(DEFAULT_GUIDE_PREFERENCES.seatAlignment)
    setFavoriteGenres([])
    setPreferredExperiences([])
    setHardFilters({ ...DEFAULT_GUIDE_PREFERENCES.hardFilters })
    setMustHaveCategory('none')
    setMaxTicketPriceCents(null)
    setFeeSensitivity('balanced')
    setPreferredCity('All Locations')
    setMaxDistanceMiles(15)
    setShowtimeWindow('any')
    setAnsweredSteps({ ...DEFAULT_GUIDE_PREFERENCES.answeredSteps })
    await onSkipPreferences()
    setEditing(false)
  }

  const activeHardFilterLabels = HARD_FILTER_OPTIONS.filter((f) => preferences.hardFilters[f.key]).map(
    (f) => f.title.replace('Require ', '').replace('Strictly Avoid ', 'No '),
  )

  if (!editing && (preferences.status === 'completed' || preferences.status === 'skipped')) {
    return (
      <section className="prefs-summary-card" aria-label="Cinema preferences summary">
        {driftSuggestion && (
          <div className="drift-banner" role="region" aria-label="Preference update suggestion">
            <p>{driftSuggestion.message}</p>
            <div className="drift-banner-actions">
              <button
                type="button"
                className="primary-button"
                onClick={() => onAcceptDriftSuggestion(driftSuggestion)}
                disabled={saving}
              >
                Update Preferences
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={() => onDismissDriftSuggestion(driftSuggestion.signature)}
              >
                Keep Current
              </button>
            </div>
          </div>
        )}

        <div className="prefs-score-banner">
          <div>
            <p className="section-kicker">
              {previewScore.isDefault
                ? 'DEFAULT AD TEMPUS GUIDE'
                : previewScore.isPartial
                  ? `PARTIAL GUIDE (${previewScore.answeredCount}/4 STEPS)`
                  : 'PERSONALIZED AD TEMPUS GUIDE'}
            </p>
            <h3>
              {activeMovie ? activeMovie.title : 'Featured Film'}:{' '}
              <span className="mono-num">{previewScore.score}/100</span>
            </h3>
            <p className="prefs-tier-note">{previewScore.tierLabel}</p>
          </div>
          <div className="prefs-score-orb mono-num" aria-label={`Guide score ${previewScore.score} out of 100`}>
            {previewScore.score}
          </div>
        </div>

        <div className="prefs-subscore-row mono-num">
          <div>
            <span>Film Match</span>
            <strong>{previewScore.filmMatchScore}%</strong>
          </div>
          <div>
            <span>Seat &amp; Hall Fit</span>
            <strong>{previewScore.seatAuditoriumScore}%</strong>
          </div>
        </div>

        <div className="prefs-breakdown-grid four-col mono-num">
          <div>
            <span>Seats</span>
            <strong>
              {previewScore.breakdown.seatPoints}/{previewScore.breakdown.seatMax}
            </strong>
          </div>
          <div>
            <span>Genre</span>
            <strong>
              {previewScore.breakdown.genrePoints}/{previewScore.breakdown.genreMax}
            </strong>
          </div>
          <div>
            <span>Format</span>
            <strong>
              {previewScore.breakdown.experiencePoints}/{previewScore.breakdown.experienceMax}
            </strong>
          </div>
          <div>
            <span>Logistics</span>
            <strong>
              {previewScore.breakdown.contextPoints}/{previewScore.breakdown.contextMax}
            </strong>
          </div>
        </div>

        {preferences.status === 'skipped' ? (
          <p className="prefs-muted-copy">
            You skipped the preferences questionnaire, so the Ad Tempus Guide uses the balanced
            default score ({previewScore.score}/100). Complete any of the 4 steps anytime—skipped steps
            stay neutral without penalty.
          </p>
        ) : (
          <dl className="prefs-saved-list">
            <div>
              <dt>Preferred Seats</dt>
              <dd>
                {preferences.answeredSteps.seats
                  ? `${preferences.seatPreference.toUpperCase()} rows · ${preferences.seatAlignment}`
                  : 'Skipped (neutral)'}
              </dd>
            </div>
            <div>
              <dt>Cinema Genres</dt>
              <dd>
                {preferences.answeredSteps.genres && preferences.favoriteGenres.length > 0
                  ? preferences.favoriteGenres.join(', ')
                  : 'Skipped (neutral)'}
              </dd>
            </div>
            <div>
              <dt>Experiences</dt>
              <dd>
                {preferences.answeredSteps.experience && preferences.preferredExperiences.length > 0
                  ? preferences.preferredExperiences.join(', ')
                  : 'Skipped (neutral)'}
              </dd>
            </div>
            <div>
              <dt>Logistics</dt>
              <dd>
                {preferences.answeredSteps.context
                  ? `${preferences.context.preferredCity} · ${preferences.context.maxDistanceMiles} mi · ${preferences.context.showtimeWindow}${
                      preferences.context.maxTicketPriceCents
                        ? ` · ≤ $${(preferences.context.maxTicketPriceCents / 100).toFixed(0)}`
                        : ''
                    }`
                  : 'Skipped (neutral)'}
              </dd>
            </div>
            {preferences.mustHaveCategory !== 'none' && (
              <div>
                <dt>Must-Have Priority</dt>
                <dd>{preferences.mustHaveCategory.toUpperCase()}</dd>
              </div>
            )}
            {activeHardFilterLabels.length > 0 && (
              <div>
                <dt>Hard Filters</dt>
                <dd>{activeHardFilterLabels.join(', ')}</dd>
              </div>
            )}
          </dl>
        )}

        <div className="prefs-summary-actions">
          <button
            type="button"
            className="primary-button"
            onClick={() => {
              setStep(1)
              setEditing(true)
            }}
          >
            {preferences.status === 'skipped' ? 'Take Preferences Questionnaire' : 'Edit Questionnaire'}
          </button>
          {preferences.status === 'completed' && (
            <button
              type="button"
              className="secondary-button"
              onClick={handleSkipAll}
              disabled={saving}
            >
              Reset to Default Score
            </button>
          )}
        </div>
      </section>
    )
  }

  return (
    <section className="prefs-wizard" aria-label="Ad Tempus Preferences Questionnaire">
      <div className="prefs-wizard-head">
        <div>
          <p className="section-kicker">AD TEMPUS GUIDE QUESTIONNAIRE · STEP {step} OF 4</p>
          <h3>Personalize Your Guide Score</h3>
        </div>
        <button
          type="button"
          className="prefs-skip-link"
          onClick={handleSkipAll}
          disabled={saving}
        >
          Skip all (default 75)
        </button>
      </div>

      <div className="prefs-stepper four-col" role="tablist" aria-label="Questionnaire steps">
        <button
          type="button"
          role="tab"
          aria-selected={step === 1}
          className={step === 1 ? 'active' : ''}
          onClick={() => setStep(1)}
        >
          1. Seats
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={step === 2}
          className={step === 2 ? 'active' : ''}
          onClick={() => setStep(2)}
        >
          2. Genres
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={step === 3}
          className={step === 3 ? 'active' : ''}
          onClick={() => setStep(3)}
        >
          3. Format
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={step === 4}
          className={step === 4 ? 'active' : ''}
          onClick={() => setStep(4)}
        >
          4. Logistics
        </button>
      </div>

      {step === 1 && (
        <div className="prefs-step-body">
          <p className="prefs-question-title">Where do you prefer to sit in the auditorium?</p>
          <div className="prefs-option-stack" role="radiogroup" aria-label="Preferred row zone">
            {SEAT_ZONES.map((zone) => (
              <button
                key={zone.id}
                type="button"
                role="radio"
                aria-checked={seatPreference === zone.id}
                className={`prefs-choice-card ${seatPreference === zone.id ? 'selected' : ''}`}
                onClick={() => {
                  setSeatPreference(zone.id)
                  markStepAnswered('seats')
                }}
              >
                <strong>{zone.title}</strong>
                <span>{zone.detail}</span>
              </button>
            ))}
          </div>

          <p className="prefs-question-title">Which row alignment fits you best?</p>
          <div className="prefs-alignment-grid" role="radiogroup" aria-label="Seat alignment">
            {SEAT_ALIGNMENTS.map((align) => (
              <button
                key={align.id}
                type="button"
                role="radio"
                aria-checked={seatAlignment === align.id}
                className={`prefs-choice-card compact ${seatAlignment === align.id ? 'selected' : ''}`}
                onClick={() => {
                  setSeatAlignment(align.id)
                  markStepAnswered('seats')
                }}
              >
                <strong>{align.title}</strong>
                <span>{align.detail}</span>
              </button>
            ))}
          </div>

          <p className="prefs-question-title">Hard non-negotiable accessibility &amp; format filters:</p>
          <div className="prefs-option-stack" role="group" aria-label="Hard non-negotiable filters">
            {HARD_FILTER_OPTIONS.map((item) => {
              const active = hardFilters[item.key]
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={active}
                  className={`prefs-choice-card compact ${active ? 'selected' : ''}`}
                  onClick={() => toggleHardFilter(item.key)}
                >
                  <div className="prefs-choice-row">
                    <strong>{item.title}</strong>
                    <span className="prefs-check-indicator">{active ? 'Required' : 'Optional'}</span>
                  </div>
                  <span>{item.detail}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="prefs-step-body">
          <div className="prefs-step-subhead">
            <p className="prefs-question-title">
              Which movie genres do you enjoy watching at the cinemas?
            </p>
            <span className="mono-num">{favoriteGenres.length} selected</span>
          </div>
          <div className="prefs-chip-grid" role="group" aria-label="Favorite cinema genres">
            {AVAILABLE_GENRES.map((genre) => {
              const active = favoriteGenres.includes(genre)
              return (
                <button
                  key={genre}
                  type="button"
                  aria-pressed={active}
                  className={`prefs-chip ${active ? 'selected' : ''}`}
                  onClick={() => toggleGenre(genre)}
                >
                  <span>{genre}</span>
                  <i>{active ? '✓' : '+'}</i>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="prefs-step-body">
          <div className="prefs-step-subhead">
            <p className="prefs-question-title">
              Which theater experience do you frequently watch or want to try?
            </p>
            <span className="mono-num">{preferredExperiences.length} selected</span>
          </div>
          <div className="prefs-option-stack" role="group" aria-label="Preferred cinema experiences">
            {AVAILABLE_EXPERIENCES.map((exp) => {
              const active = preferredExperiences.includes(exp.id)
              const blocked = exp.id === '4DX' && hardFilters.avoidMotion4DX
              return (
                <button
                  key={exp.id}
                  type="button"
                  disabled={blocked}
                  aria-pressed={active}
                  className={`prefs-choice-card ${active ? 'selected' : ''}`}
                  onClick={() => toggleExperience(exp.id)}
                >
                  <div className="prefs-choice-row">
                    <strong>{exp.label}</strong>
                    <span className="prefs-check-indicator">
                      {blocked ? 'Excluded' : active ? 'Selected' : 'Select'}
                    </span>
                  </div>
                  <span>{blocked ? 'Blocked by Avoid 4DX hard filter' : exp.tagline}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {step === 4 && (
        <div className="prefs-step-body">
          <p className="prefs-question-title">Ticket price ceiling &amp; franchise fee sensitivity</p>
          <div className="prefs-chip-grid" role="radiogroup" aria-label="Ticket price ceiling">
            {PRICE_CEILINGS.map((p) => {
              const active = maxTicketPriceCents === p.value
              return (
                <button
                  key={p.label}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`prefs-chip ${active ? 'selected' : ''}`}
                  onClick={() => {
                    setMaxTicketPriceCents(p.value)
                    markStepAnswered('context')
                  }}
                >
                  <span>{p.label}</span>
                  <i>{active ? '✓' : '·'}</i>
                </button>
              )
            })}
          </div>

          <div className="prefs-alignment-grid" role="radiogroup" aria-label="Booking fee sensitivity">
            {FEE_OPTIONS.map((fee) => (
              <button
                key={fee.id}
                type="button"
                role="radio"
                aria-checked={feeSensitivity === fee.id}
                className={`prefs-choice-card compact ${feeSensitivity === fee.id ? 'selected' : ''}`}
                onClick={() => {
                  setFeeSensitivity(fee.id)
                  markStepAnswered('context')
                }}
              >
                <strong>{fee.label}</strong>
              </button>
            ))}
          </div>

          <p className="prefs-question-title">Preferred city &amp; max travel distance</p>
          <div className="profile-grid">
            <label>
              City
              <select
                aria-label="Preferred city"
                value={preferredCity}
                onChange={(e) => {
                  setPreferredCity(e.target.value)
                  markStepAnswered('context')
                }}
              >
                {CITY_OPTIONS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Max Distance
              <select
                aria-label="Maximum distance miles"
                value={maxDistanceMiles}
                onChange={(e) => {
                  setMaxDistanceMiles(Number(e.target.value))
                  markStepAnswered('context')
                }}
              >
                <option value={2}>Within 2 mi</option>
                <option value={5}>Within 5 mi</option>
                <option value={10}>Within 10 mi</option>
                <option value={25}>Within 25 mi</option>
              </select>
            </label>
          </div>

          <p className="prefs-question-title">Preferred showtime window</p>
          <div className="prefs-chip-grid" role="radiogroup" aria-label="Preferred showtime window">
            {WINDOW_OPTIONS.map((win) => (
              <button
                key={win.id}
                type="button"
                role="radio"
                aria-checked={showtimeWindow === win.id}
                className={`prefs-choice-card compact ${showtimeWindow === win.id ? 'selected' : ''}`}
                onClick={() => {
                  setShowtimeWindow(win.id)
                  markStepAnswered('context')
                }}
              >
                <strong>{win.label}</strong>
                <span>{win.sub}</span>
              </button>
            ))}
          </div>

          <p className="prefs-question-title">Mark one category as a Must-Have priority (optional)</p>
          <div className="prefs-chip-grid" role="radiogroup" aria-label="Must-have priority category">
            {MUST_HAVE_OPTIONS.map((opt) => {
              const active = mustHaveCategory === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`prefs-chip ${active ? 'selected' : ''}`}
                  onClick={() => {
                    setMustHaveCategory(opt.id)
                    markStepAnswered('context')
                  }}
                >
                  <span>{opt.label}</span>
                  <i>{active ? '★' : '·'}</i>
                </button>
              )
            })}
          </div>
        </div>
      )}

      <div className="prefs-wizard-footer">
        <div className="prefs-footer-left">
          {step > 1 ? (
            <button
              type="button"
              className="secondary-button"
              onClick={() => setStep((s) => (s === 4 ? 3 : s === 3 ? 2 : 1))}
            >
              Back
            </button>
          ) : (
            <span className="prefs-preview-pill mono-num">
              Preview: {previewScore.score}/100
            </span>
          )}
          <button
            type="button"
            className="prefs-skip-link"
            onClick={handleSkipCurrentStep}
            disabled={saving}
          >
            {step < 4 ? 'Skip this step' : 'Skip step & Save'}
          </button>
        </div>

        {step < 4 ? (
          <button
            type="button"
            className="primary-button"
            onClick={() => {
              if (step === 1 && !answeredSteps.seats) markStepAnswered('seats')
              setStep((s) => (s === 1 ? 2 : s === 2 ? 3 : 4))
            }}
          >
            Next Question
          </button>
        ) : (
          <button
            type="button"
            className="primary-button"
            onClick={() => saveDraft()}
            disabled={saving}
          >
            {saving ? 'Saving...' : 'Save & Score Guide'}
          </button>
        )}
      </div>
    </section>
  )
}
