import React, { useEffect, useMemo, useState } from 'react'
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth'
import { auth, googleAuthProvider } from '../lib/firebase'
import {
  computeBehavioralDrift,
  EMPTY_IMPLICIT_SIGNALS,
  getShowtimeWindowFromIso,
  normalizeImplicitSignals,
  recordBookingSignal,
  type PreferenceDriftSuggestion,
} from '../shared/implicitSignals'
import {
  evaluateProfileSyncOnAuth,
  normalizeGuidePreferences,
  type ProfileSyncDecision,
} from '../shared/profileSync'
import {
  calculateAdTempusGuideScore,
  DEFAULT_GUIDE_PREFERENCES,
} from '../shared/scorer'
import { persistWelcomeDismissed, shouldShowWelcome } from '../shared/welcomeState'
import type {
  BookingConfirmationDTO,
  GuidePreferencesDTO,
  ImplicitSignalsDTO,
  MovieDTO,
  SeatAlignment,
  SeatPreference,
  ShowtimeSeatDTO,
  ShowtimeSummaryDTO,
  ThemePreference,
  UserProfileDTO,
} from '../shared/types'
import MovieCatalog from './MovieCatalog'
import MoviePreview, { formatDuration, getMovieArtworkSrc, getMovieFormats } from './MoviePreview'
import PreferencesQuestionnaire from './PreferencesQuestionnaire'
import RightMomentLogo from './RightMomentLogo'
import SeatMapView from './SeatMapView'
import ShowtimesView, {
  CITY_OPTIONS,
  EXPERIENCE_OPTIONS,
  type FilterState,
} from './ShowtimesView'
import WelcomeGuide from './WelcomeGuide'

type Screen = 'home' | 'movies' | 'showtimes' | 'seats' | 'checkout' | 'success'

const THEME_GLOW_MAP: Record<string, string> = {
  titan: '#dfb74f',
  afterglow: '#f4c566',
  signal: '#dd5735',
  midnight: '#6f89b8',
}

function formatCountdown(expiresAtIso: string | null, nowMs: number): string {
  if (!expiresAtIso) return '10:00'
  const diffSec = Math.max(0, Math.floor((new Date(expiresAtIso).getTime() - nowMs) / 1000))
  const m = Math.floor(diffSec / 60)
  const s = diffSec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export default function LumenApp() {
  const [movies, setMovies] = useState<MovieDTO[]>([])
  const [loadingMovies, setLoadingMovies] = useState(true)
  const [sessionToken, setSessionToken] = useState<string>('')
  const [screen, setScreen] = useState<Screen>('home')
  const [selectedMovieId, setSelectedMovieId] = useState<string>('')
  const [appearance, setAppearance] = useState<'dark' | 'light'>('dark')

  const [filters, setFilters] = useState<FilterState>({
    city: 'All Locations',
    experience: 'All Formats',
    seatZone: 'middle',
  })

  const [activeShowtime, setActiveShowtime] = useState<ShowtimeSummaryDTO | null>(null)
  const [checkoutSeats, setCheckoutSeats] = useState<ShowtimeSeatDTO[]>([])
  const [holdExpiresAt, setHoldExpiresAt] = useState<string | null>(null)
  const [confirmation, setConfirmation] = useState<BookingConfirmationDTO | null>(null)
  const [checkoutError, setCheckoutError] = useState<string | null>(null)
  const [bookingBusy, setBookingBusy] = useState(false)

  const [firebaseUser, setFirebaseUser] = useState<User | null>(null)
  const [idToken, setIdToken] = useState<string | null>(null)
  const [profile, setProfile] = useState<UserProfileDTO | null>(null)
  const [profileOpen, setProfileOpen] = useState(false)
  const [profileFeedback, setProfileFeedback] = useState<{ ok: boolean; message: string } | null>(null)
  const [savingProfile, setSavingProfile] = useState(false)

  const [guestName, setGuestName] = useState('')
  const [guestEmail, setGuestEmail] = useState('')

  const [showWelcome, setShowWelcome] = useState(() =>
    typeof window === 'undefined'
      ? false
      : shouldShowWelcome(window.location.search, (key) => window.localStorage.getItem(key)),
  )
  const [assistantOpen, setAssistantOpen] = useState(false)
  const [assistantTopic, setAssistantTopic] = useState<'best-time' | 'seats' | 'formats'>('best-time')
  const [highlightTrigger, setHighlightTrigger] = useState(0)
  const [questionnaireEditTrigger, setQuestionnaireEditTrigger] = useState(0)
  const [guidePrefs, setGuidePrefs] = useState<GuidePreferencesDTO>(DEFAULT_GUIDE_PREFERENCES)
  const [implicitSignals, setImplicitSignals] = useState<ImplicitSignalsDTO>(EMPTY_IMPLICIT_SIGNALS)
  const [pendingProfileSync, setPendingProfileSync] = useState<ProfileSyncDecision | null>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(t)
  }, [])

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('ad-tempus-appearance')
      if (saved === 'light' || saved === 'dark') setAppearance(saved)
      const savedPrefs = window.localStorage.getItem('ad-tempus-guide-prefs')
      if (savedPrefs) {
        const parsed = JSON.parse(savedPrefs) as Partial<GuidePreferencesDTO>
        const nextPrefs = normalizeGuidePreferences(parsed)
        setGuidePrefs(nextPrefs)
        setFilters((prev) => ({
          ...prev,
          seatZone: nextPrefs.seatPreference,
          city: nextPrefs.context.preferredCity || prev.city,
        }))
      }
      const savedSignals = window.localStorage.getItem('ad-tempus-implicit-signals')
      if (savedSignals) {
        const parsedSignals = JSON.parse(savedSignals) as Partial<ImplicitSignalsDTO>
        setImplicitSignals(normalizeImplicitSignals(parsedSignals))
      }
    } catch {
      // ignore storage errors
    }

    // Bootstrap persistent anonymous session token & movie catalog
    Promise.all([
      fetch('/api/session', { credentials: 'include' }).then((r) => r.json()),
      fetch('/api/movies', { credentials: 'include' }).then((r) => r.json()),
    ])
      .then(([sessData, movieData]: [{ sessionToken?: string }, { movies?: MovieDTO[] }]) => {
        if (sessData.sessionToken) setSessionToken(sessData.sessionToken)
        if (movieData.movies && movieData.movies.length > 0) {
          setMovies(movieData.movies)
          const flagship = movieData.movies.find((m) => m.id === 'movie-titan') ?? movieData.movies[0]
          setSelectedMovieId(flagship.id)
        }
      })
      .finally(() => setLoadingMovies(false))
  }, [])

  // Optional Firebase Google Sign-In listener (prompts user when cloud vs browser preferences differ)
  useEffect(() => {
    if (!auth) return
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser)
      if (!fbUser) {
        setIdToken(null)
        setProfile(null)
        setPendingProfileSync(null)
        return
      }
      try {
        const token = await fbUser.getIdToken()
        setIdToken(token)
        const res = await fetch('/api/profile', {
          headers: { Authorization: `Bearer ${token}` },
          credentials: 'include',
        })
        if (res.ok) {
          const data = (await res.json()) as { profile: UserProfileDTO }
          setProfile(data.profile)
          setGuestName(data.profile.displayName)
          setGuestEmail(data.profile.email)

          let currentLocalPrefs = DEFAULT_GUIDE_PREFERENCES
          let currentLocalSignals = EMPTY_IMPLICIT_SIGNALS
          try {
            const rawLocal = window.localStorage.getItem('ad-tempus-guide-prefs')
            if (rawLocal) currentLocalPrefs = normalizeGuidePreferences(JSON.parse(rawLocal))
            const rawSig = window.localStorage.getItem('ad-tempus-implicit-signals')
            if (rawSig) currentLocalSignals = normalizeImplicitSignals(JSON.parse(rawSig))
          } catch {
            // ignore storage errors
          }

          const decision = evaluateProfileSyncOnAuth(currentLocalPrefs, data.profile)
          if (decision.promptRequired) {
            setPendingProfileSync(decision)
          } else if (decision.autoSyncTarget === 'apply-cloud') {
            setGuidePrefs(decision.cloudPrefs)
            try {
              window.localStorage.setItem(
                'ad-tempus-guide-prefs',
                JSON.stringify(decision.cloudPrefs),
              )
            } catch {
              // ignore
            }
            setFilters((prev) => ({
              ...prev,
              seatZone: decision.cloudPrefs.seatPreference,
              city: decision.cloudPrefs.context.preferredCity || prev.city,
            }))
            if (data.profile.implicitSignals && data.profile.implicitSignals.bookingsCount > currentLocalSignals.bookingsCount) {
              setImplicitSignals(data.profile.implicitSignals)
            }
          } else if (decision.autoSyncTarget === 'upload-local') {
            await fetch('/api/profile', {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              credentials: 'include',
              body: JSON.stringify({
                displayName: data.profile.displayName,
                location: data.profile.location,
                seatPreference: decision.localPrefs.seatPreference,
                seatAlignment: decision.localPrefs.seatAlignment,
                favoriteGenres: decision.localPrefs.favoriteGenres,
                preferredExperiences: decision.localPrefs.preferredExperiences,
                preferencesStatus: decision.localPrefs.status,
                guidePreferences: decision.localPrefs,
                implicitSignals: currentLocalSignals,
                themePreference: data.profile.themePreference,
              }),
            })
          }
        }
      } catch {
        // Non-blocking profile sync fallback
      }
    })
    return () => unsub()
  }, [])

  useEffect(() => {
    const onPopState = (ev: PopStateEvent) => {
      const next = ev.state?.screen as Screen | undefined
      setScreen(next ?? 'home')
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const navigate = (next: Screen) => {
    setScreen(next)
    window.history.pushState({ screen: next }, '', undefined)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const toggleAppearance = () => {
    const next = appearance === 'dark' ? 'light' : 'dark'
    setAppearance(next)
    try {
      window.localStorage.setItem('ad-tempus-appearance', next)
    } catch {
      // ignore
    }
  }

  const activeMovie = useMemo(
    () => movies.find((m) => m.id === selectedMovieId) ?? movies[0],
    [movies, selectedMovieId],
  )

  const effectiveSeatPref: SeatPreference =
    profile?.seatPreference ?? (filters.seatZone as SeatPreference) ?? 'middle'

  const themeGlow = useMemo(() => {
    const pref = profile?.themePreference ?? 'automatic'
    if (pref !== 'automatic' && THEME_GLOW_MAP[pref]) return THEME_GLOW_MAP[pref]
    return activeMovie?.glow ?? '#dfb74f'
  }, [profile?.themePreference, activeMovie])

  const handleGoogleSignIn = async () => {
    setProfileFeedback(null)
    if (!auth || !googleAuthProvider) {
      setProfileFeedback({
        ok: false,
        message: 'Google sign-in is not configured in this preview. Anonymous seat booking remains active.',
      })
      return
    }
    try {
      await signInWithPopup(auth, googleAuthProvider)
      setProfileFeedback({
        ok: true,
        message: 'Signed in with Google. Any active seat holds remain linked to your session.',
      })
    } catch {
      setProfileFeedback({
        ok: false,
        message: 'Google sign-in was cancelled or unavailable right now.',
      })
    }
  }

  const handleSignOut = async () => {
    if (!auth) return
    await signOut(auth)
    setProfileFeedback({ ok: true, message: 'Signed out.' })
  }

  const persistGuidePreferences = async (
    nextPrefs: GuidePreferencesDTO,
    signalsOverride?: ImplicitSignalsDTO,
  ) => {
    const normalized = normalizeGuidePreferences(nextPrefs)
    const signalsToSave = signalsOverride ?? implicitSignals
    setGuidePrefs(normalized)
    setFilters((prev) => ({
      ...prev,
      seatZone: normalized.seatPreference,
      city: normalized.context.preferredCity || prev.city,
    }))
    try {
      window.localStorage.setItem('ad-tempus-guide-prefs', JSON.stringify(normalized))
    } catch {
      // ignore storage errors
    }

    if (idToken) {
      setSavingProfile(true)
      try {
        const res = await fetch('/api/profile', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          credentials: 'include',
          body: JSON.stringify({
            displayName: profile?.displayName ?? firebaseUser?.displayName ?? guestName,
            location: profile?.location ?? {
              city: 'San Francisco',
              region: 'CA',
              postalCode: '94103',
              searchRadius: 15,
            },
            seatPreference: normalized.seatPreference,
            seatAlignment: normalized.seatAlignment,
            favoriteGenres: normalized.favoriteGenres,
            preferredExperiences: normalized.preferredExperiences,
            preferencesStatus: normalized.status,
            guidePreferences: normalized,
            implicitSignals: signalsToSave,
            themePreference: profile?.themePreference ?? 'automatic',
          }),
        })
        if (res.ok) {
          const data = (await res.json()) as { profile?: UserProfileDTO }
          if (data.profile) setProfile(data.profile)
        }
      } catch {
        // non-blocking sync failure
      } finally {
        setSavingProfile(false)
      }
    }

    setProfileFeedback({
      ok: true,
      message:
        normalized.status === 'skipped'
          ? 'Preferences skipped — Ad Tempus Guide set to Default Score (75/100).'
          : 'Questionnaire saved — Ad Tempus Guide score updated.',
    })
  }

  const handleSaveQuestionnaire = async (nextPrefs: GuidePreferencesDTO) => {
    await persistGuidePreferences(nextPrefs)
  }

  const handleSkipQuestionnaire = async () => {
    await persistGuidePreferences({
      ...DEFAULT_GUIDE_PREFERENCES,
      status: 'skipped',
    })
  }

  const handleAcceptDriftSuggestion = async (suggestion: PreferenceDriftSuggestion) => {
    const nextSignals: ImplicitSignalsDTO = {
      ...implicitSignals,
      dismissedPromptSignature: suggestion.signature,
    }
    setImplicitSignals(nextSignals)
    try {
      window.localStorage.setItem('ad-tempus-implicit-signals', JSON.stringify(nextSignals))
    } catch {
      // ignore
    }
    await persistGuidePreferences(suggestion.updatedPreferences, nextSignals)
  }

  const handleDismissDriftSuggestion = (signature: string) => {
    const nextSignals: ImplicitSignalsDTO = {
      ...implicitSignals,
      dismissedPromptSignature: signature,
    }
    setImplicitSignals(nextSignals)
    try {
      window.localStorage.setItem('ad-tempus-implicit-signals', JSON.stringify(nextSignals))
    } catch {
      // ignore
    }
  }

  const handleResolveProfileSync = async (choice: 'browser' | 'account') => {
    if (!pendingProfileSync) return
    const decision = pendingProfileSync
    setPendingProfileSync(null)
    if (choice === 'browser') {
      await persistGuidePreferences(decision.localPrefs)
      setProfileFeedback({
        ok: true,
        message: 'Saved your current browser preferences to your Google account.',
      })
    } else {
      setGuidePrefs(decision.cloudPrefs)
      try {
        window.localStorage.setItem('ad-tempus-guide-prefs', JSON.stringify(decision.cloudPrefs))
      } catch {
        // ignore
      }
      setFilters((prev) => ({
        ...prev,
        seatZone: decision.cloudPrefs.seatPreference,
        city: decision.cloudPrefs.context.preferredCity || prev.city,
      }))
      setProfileFeedback({
        ok: true,
        message: 'Applied your saved Google account preferences.',
      })
    }
  }

  const handleSaveProfile = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!idToken) return
    setSavingProfile(true)
    setProfileFeedback(null)

    const fd = new FormData(e.currentTarget)
    const body = {
      displayName: String(fd.get('displayName') ?? ''),
      location: {
        city: String(fd.get('city') ?? 'San Francisco'),
        region: String(fd.get('region') ?? 'CA'),
        postalCode: String(fd.get('postalCode') ?? '94103'),
        searchRadius: Number(fd.get('searchRadius') ?? 15),
      },
      seatPreference: guidePrefs.seatPreference,
      seatAlignment: guidePrefs.seatAlignment,
      favoriteGenres: guidePrefs.favoriteGenres,
      preferredExperiences: guidePrefs.preferredExperiences,
      preferencesStatus: guidePrefs.status,
      guidePreferences: guidePrefs,
      implicitSignals,
      themePreference: String(fd.get('themePreference') ?? 'automatic') as ThemePreference,
    }

    try {
      const res = await fetch('/api/profile', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        credentials: 'include',
        body: JSON.stringify(body),
      })
      const data = (await res.json()) as { profile?: UserProfileDTO; error?: string }
      if (!res.ok || !data.profile) {
        setProfileFeedback({ ok: false, message: data.error ?? 'Failed to save preferences.' })
        return
      }
      setProfile(data.profile)
      setGuestName(data.profile.displayName)
      setProfileFeedback({ ok: true, message: 'Account settings saved.' })
    } catch {
      setProfileFeedback({ ok: false, message: 'Network error saving account settings.' })
    } finally {
      setSavingProfile(false)
    }
  }

  const handleConfirmBooking = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeShowtime || checkoutSeats.length === 0) return

    setBookingBusy(true)
    setCheckoutError(null)

    const versions: Record<string, number> = {}
    for (const s of checkoutSeats) {
      versions[s.id] = s.version
    }

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Session-Token': sessionToken,
      }
      if (idToken) headers.Authorization = `Bearer ${idToken}`

      const res = await fetch(`/api/showtimes/${encodeURIComponent(activeShowtime.id)}/bookings`, {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          seatIds: checkoutSeats.map((s) => s.id),
          versions,
          guestName,
          guestEmail,
        }),
      })
      const data = (await res.json()) as { booking?: BookingConfirmationDTO; error?: string }

      if (!res.ok || !data.booking) {
        setCheckoutError(data.error ?? 'Those seats were just taken. Please select new seats.')
        return
      }

      // Record implicit behavioral signal from actual confirmed booking
      const bookedZone = checkoutSeats[0]?.zone ?? 'middle'
      const bookedAlignment: SeatAlignment = checkoutSeats.some(
        (s) => s.seatType === 'WHEELCHAIR' || s.seatType === 'COMPANION',
      )
        ? 'accessible'
        : checkoutSeats.some((s) => s.colNumber <= 2 || s.colNumber >= 7)
          ? 'aisle'
          : 'center'
      const nextSignals = recordBookingSignal(implicitSignals, {
        experience: activeShowtime.experience,
        seatZone: bookedZone,
        seatAlignment: bookedAlignment,
        genre: activeMovie?.genre ?? 'Sci-Fi',
        showtimeWindow: getShowtimeWindowFromIso(activeShowtime.startsAt),
      })
      setImplicitSignals(nextSignals)
      try {
        window.localStorage.setItem('ad-tempus-implicit-signals', JSON.stringify(nextSignals))
      } catch {
        // ignore storage errors
      }
      if (idToken) {
        void fetch('/api/profile', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          credentials: 'include',
          body: JSON.stringify({
            displayName: profile?.displayName ?? firebaseUser?.displayName ?? guestName,
            location: profile?.location ?? {
              city: 'San Francisco',
              region: 'CA',
              postalCode: '94103',
              searchRadius: 15,
            },
            seatPreference: guidePrefs.seatPreference,
            seatAlignment: guidePrefs.seatAlignment,
            favoriteGenres: guidePrefs.favoriteGenres,
            preferredExperiences: guidePrefs.preferredExperiences,
            preferencesStatus: guidePrefs.status,
            guidePreferences: guidePrefs,
            implicitSignals: nextSignals,
            themePreference: profile?.themePreference ?? 'automatic',
          }),
        })
      }

      setConfirmation(data.booking)
      setCheckoutSeats([])
      setHoldExpiresAt(null)
      navigate('success')
    } catch {
      setCheckoutError('Unable to complete your booking right now. Please try again.')
    } finally {
      setBookingBusy(false)
    }
  }

  const handleExploreRecommended = () => {
    setAssistantOpen(false)
    if (screen === 'seats') {
      setHighlightTrigger((prev) => prev + 1)
      return
    }
    if (activeShowtime) {
      setHighlightTrigger((prev) => prev + 1)
      navigate('seats')
      return
    }
    navigate('showtimes')
  }

  const driftSuggestion = useMemo(
    () => computeBehavioralDrift(guidePrefs, implicitSignals),
    [guidePrefs, implicitSignals],
  )

  const activeGuideScore = useMemo(() => {
    const movie = activeMovie ?? {
      title: 'Echoes of Titan',
      genre: 'Sci-Fi',
      audienceScore: 94,
      artKey: 'titan' as const,
    }
    const availableExperiences = activeShowtime
      ? [activeShowtime.experience]
      : getMovieFormats(movie.artKey).map((f) =>
          f === 'IMAX LASER'
            ? 'IMAX'
            : f === 'DOLBY CINEMA'
              ? 'Dolby Cinema'
              : f === '4DX'
                ? '4DX'
                : f === 'RPX'
                  ? 'RPX'
                  : 'Standard',
        )
    return calculateAdTempusGuideScore({
      movie,
      preferences: guidePrefs,
      experience: activeShowtime?.experience,
      availableExperiences,
      showtimeMeta: activeShowtime
        ? {
            startsAt: activeShowtime.startsAt,
            distanceMiles: activeShowtime.distanceMiles,
            city: activeShowtime.city,
            bookingFeeCents: activeShowtime.bookingFeeCents,
            minSeatPriceCents: activeShowtime.minSeatPriceCents,
            closedCaptioning: activeShowtime.closedCaptioning,
            audioDescription: activeShowtime.audioDescription,
            hasAccessibleOpen: activeShowtime.hasAccessibleOpen,
          }
        : undefined,
      implicitSignals,
    })
  }, [activeMovie, activeShowtime, guidePrefs, implicitSignals])

  const topRecommendedFilm = useMemo(() => {
    if (movies.length === 0 || guidePrefs.status !== 'completed') return null
    const ranked = movies
      .map((movie) => {
        const fmts = getMovieFormats(movie.artKey).map((f) =>
          f === 'IMAX LASER'
            ? 'IMAX'
            : f === 'DOLBY CINEMA'
              ? 'Dolby Cinema'
              : f === '4DX'
                ? '4DX'
                : f === 'RPX'
                  ? 'RPX'
                  : 'Standard',
        )
        return {
          movie,
          result: calculateAdTempusGuideScore({
            movie,
            preferences: guidePrefs,
            availableExperiences: fmts,
            implicitSignals,
          }),
        }
      })
      .filter((item) => !item.result.excluded)
      .sort((a, b) => b.result.score - a.result.score || b.movie.audienceScore - a.movie.audienceScore)
    return ranked[0] ?? null
  }, [movies, guidePrefs, implicitSignals])

  const assistantMessage = useMemo(() => {
    const title = activeMovie?.title ?? 'Echoes of Titan'
    if (assistantTopic === 'seats') {
      return guidePrefs.hardFilters.requireWheelchairCompanion
        ? `Wheelchair & companion hard filter is active — Best-Seat Scorer prioritizes accessible Row A seating first.`
        : `The Best-Seat Scorer prioritizes your ${effectiveSeatPref} row preference (${guidePrefs.seatAlignment} alignment), preferred formats, and contiguous group seating.`
    }
    if (assistantTopic === 'formats') {
      return `Compare live showtimes for ${title} by overall Guide Score (${activeGuideScore.score}/100), Film Match (${activeGuideScore.filmMatchScore}%), and Seat & Hall Fit (${activeGuideScore.seatAuditoriumScore}%).`
    }
    return activeGuideScore.reasons[0] ?? `Once you click your first seat on ${title}, your 10-minute soft hold timer starts and syncs across all open tabs.`
  }, [
    activeMovie?.title,
    assistantTopic,
    effectiveSeatPref,
    guidePrefs.seatAlignment,
    guidePrefs.hardFilters.requireWheelchairCompanion,
    activeGuideScore,
  ])

  const subtotalCents = checkoutSeats.reduce((sum, s) => sum + s.priceCents, 0)
  const feeCents = checkoutSeats.length > 0 && activeShowtime ? activeShowtime.bookingFeeCents : 0
  const totalCents = subtotalCents + feeCents

  const nowPlayingMovies = useMemo(
    () => movies.filter((m) => m.releaseStatus === 'now-playing'),
    [movies],
  )

  return (
    <div
      className="app"
      data-appearance={appearance}
      style={{ '--theme-glow': themeGlow } as React.CSSProperties}
    >
      <header className="site-header">
        <button type="button" className="brand" onClick={() => navigate('home')} aria-label="Ad Tempus home">
          <RightMomentLogo size={24} />
          <span>AD TEMPUS</span>
        </button>

        <nav className="desktop-nav" aria-label="Primary navigation">
          <button type="button" className={screen === 'home' ? 'active' : ''} onClick={() => navigate('home')}>
            Home
          </button>
          <button type="button" className={screen === 'movies' ? 'active' : ''} onClick={() => navigate('movies')}>
            Movies
          </button>
          <button
            type="button"
            className={screen === 'showtimes' || screen === 'seats' || screen === 'checkout' ? 'active' : ''}
            onClick={() => navigate('showtimes')}
          >
            Showtimes
          </button>
        </nav>

        <div className="header-actions">
          <button type="button" className="location-pill" onClick={() => setProfileOpen(true)}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10z" />
              <circle cx="12" cy="11" r="2.2" />
            </svg>
            {profile ? `${profile.location.city}, ${profile.location.region}` : filters.city}
            <span>{profile ? `${profile.location.searchRadius} mi` : 'Live'}</span>
          </button>

          <button
            type="button"
            className="icon-button"
            onClick={toggleAppearance}
            aria-label={`Switch to ${appearance === 'dark' ? 'light' : 'dark'} appearance`}
          >
            {appearance === 'dark' ? (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" strokeLinecap="round" />
              </svg>
            ) : (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            )}
          </button>

          <button
            type="button"
            className="icon-button profile-trigger"
            onClick={() => setProfileOpen(true)}
            aria-label="Open profile and preferences"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <circle cx="12" cy="8" r="4" />
              <path d="M4 20a8 8 0 0 1 16 0" strokeLinecap="round" />
            </svg>
            <i className={firebaseUser ? 'online' : ''} />
          </button>
        </div>
      </header>

      <main>
        {loadingMovies ? (
          <div className="page-shell">
            <div className="data-empty">Loading Ad Tempus cinema catalog...</div>
          </div>
        ) : (
          <>
            {screen === 'home' && activeMovie && (
              <>
                <MoviePreview movie={activeMovie} onGetTickets={() => navigate('showtimes')} />

                <div className="content-shell floating-content">
                  <div className="filter-bar" role="search" aria-label="Quick showtime search">
                    <label>
                      <span>FILM</span>
                      <div>
                        <select
                          value={selectedMovieId}
                          onChange={(e) => setSelectedMovieId(e.target.value)}
                        >
                          {movies.map((m) => (
                            <option key={m.id} value={m.id} className="bg-[#191916] text-[#f6f3ea]">
                              {m.title}
                            </option>
                          ))}
                        </select>
                      </div>
                    </label>

                    <label>
                      <span>CITY</span>
                      <div>
                        <select
                          value={filters.city}
                          onChange={(e) => setFilters({ ...filters, city: e.target.value })}
                        >
                          {CITY_OPTIONS.map((city) => (
                            <option key={city} value={city} className="bg-[#191916] text-[#f6f3ea]">
                              {city}
                            </option>
                          ))}
                        </select>
                      </div>
                    </label>

                    <label>
                      <span>EXPERIENCE</span>
                      <div>
                        <select
                          value={filters.experience}
                          onChange={(e) => setFilters({ ...filters, experience: e.target.value })}
                        >
                          {EXPERIENCE_OPTIONS.map((exp) => (
                            <option key={exp} value={exp} className="bg-[#191916] text-[#f6f3ea]">
                              {exp}
                            </option>
                          ))}
                        </select>
                      </div>
                    </label>

                    <label>
                      <span>SEAT ZONE</span>
                      <div>
                        <select
                          value={filters.seatZone}
                          onChange={(e) => {
                            const nextZone = e.target.value as SeatPreference
                            setFilters({ ...filters, seatZone: nextZone })
                            setGuidePrefs((prev) => ({ ...prev, seatPreference: nextZone }))
                          }}
                        >
                          <option value="middle" className="bg-[#191916] text-[#f6f3ea]">
                            Sweet spot (C–D)
                          </option>
                          <option value="front" className="bg-[#191916] text-[#f6f3ea]">
                            Front rows (A–B)
                          </option>
                          <option value="back" className="bg-[#191916] text-[#f6f3ea]">
                            Back rows (E–F)
                          </option>
                        </select>
                      </div>
                    </label>

                    <button
                      type="button"
                      className="search-button"
                      onClick={() => navigate('showtimes')}
                      aria-label="Find live showtimes"
                    >
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" aria-hidden="true">
                        <circle cx="11" cy="11" r="7" />
                        <path d="m20 20-3.5-3.5" strokeLinecap="round" />
                      </svg>
                    </button>
                  </div>

                  {showWelcome && (
                    <WelcomeGuide
                      onStartPreferences={() => {
                        persistWelcomeDismissed((k, v) => window.localStorage.setItem(k, v))
                        setShowWelcome(false)
                        setQuestionnaireEditTrigger((prev) => prev + 1)
                        setProfileOpen(true)
                      }}
                      onBrowseShowtimes={() => {
                        persistWelcomeDismissed((k, v) => window.localStorage.setItem(k, v))
                        setShowWelcome(false)
                        navigate('showtimes')
                      }}
                      onDismiss={() => {
                        persistWelcomeDismissed((k, v) => window.localStorage.setItem(k, v))
                        setShowWelcome(false)
                      }}
                    />
                  )}

                  <section className="section-block">
                    <div className="section-heading">
                      <div>
                        <p className="section-kicker">NOW PLAYING · LIVE SEAT INVENTORY</p>
                        <h2>Choose Your Moment</h2>
                      </div>
                      <button type="button" onClick={() => navigate('movies')}>
                        View all &amp; coming soon
                        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                          <path d="M3 8h10M9 4l4 4-4 4" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </button>
                    </div>

                    <div className="movie-grid">
                      {nowPlayingMovies.map((movie) => (
                        <button
                          key={movie.id}
                          type="button"
                          className="movie-card"
                          onClick={() => setSelectedMovieId(movie.id)}
                        >
                          <div className={`poster ${movie.artKey}`}>
                            <span className="score">{movie.audienceScore}%</span>
                            <span className="poster-type">{movie.genre}</span>
                            <span className="card-preview">
                              {selectedMovieId === movie.id ? 'PREVIEWING' : 'PREVIEW FILM'}
                            </span>
                          </div>
                          <div className="movie-copy">
                            <h3>{movie.title}</h3>
                            <p>
                              {movie.rating} · {formatDuration(movie.durationMinutes)}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </section>
                </div>
              </>
            )}

            {screen === 'movies' && (
              <MovieCatalog
                movies={movies}
                selectedMovieId={selectedMovieId}
                onSelectMovie={setSelectedMovieId}
                onGetTickets={(movieId) => {
                  setSelectedMovieId(movieId)
                  navigate('showtimes')
                }}
              />
            )}

            {screen === 'showtimes' && activeMovie && (
              <ShowtimesView
                movie={activeMovie}
                filters={filters}
                preferences={guidePrefs}
                implicitSignals={implicitSignals}
                onChangeFilters={setFilters}
                onSelectShowtime={(st) => {
                  setActiveShowtime(st)
                  navigate('seats')
                }}
                onBack={() => navigate('home')}
              />
            )}

            {screen === 'seats' && activeMovie && activeShowtime && sessionToken && (
              <SeatMapView
                movie={activeMovie}
                showtime={activeShowtime}
                sessionToken={sessionToken}
                preferences={guidePrefs}
                implicitSignals={implicitSignals}
                highlightTrigger={highlightTrigger}
                onBack={() => navigate('showtimes')}
                onProceedToCheckout={({ seats, holdExpiresAt: exp, showtime }) => {
                  setCheckoutSeats(seats)
                  setHoldExpiresAt(exp)
                  setActiveShowtime(showtime)
                  setCheckoutError(null)
                  navigate('checkout')
                }}
              />
            )}

            {screen === 'checkout' && activeMovie && activeShowtime && (
              <section className="checkout-page">
                <div className="booking-progress">
                  <button type="button" className="back-link" onClick={() => navigate('seats')}>
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                      <path d="M13 8H3M7 4 3 8l4 4" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    Seats
                  </button>
                  <div>
                    <span className="done">1</span>
                    <i />
                    <span className="done">2</span>
                    <i />
                    <span className="current">3</span>
                  </div>
                  <p className="mono-num">
                    Hold timer: {formatCountdown(holdExpiresAt, nowMs)}
                  </p>
                </div>

                <div className="checkout-grid">
                  <div>
                    <p className="section-kicker">TICKET CHECKOUT</p>
                    <h1>Confirm Your Booking</h1>
                    <p className="checkout-intro">
                      Enter your guest details below to finalize your seats. Your reservation remains
                      held until your 10-minute timer ends.
                    </p>

                    {checkoutError && (
                      <div className="toast-banner" role="alert">
                        <span>{checkoutError}</span>
                      </div>
                    )}

                    <form onSubmit={handleConfirmBooking}>
                      <h2>Guest Details</h2>
                      <div className="form-grid">
                        <label>
                          Full Name
                          <input
                            type="text"
                            required
                            placeholder="Your full name"
                            value={guestName}
                            onChange={(e) => setGuestName(e.target.value)}
                          />
                        </label>
                        <label>
                          Email
                          <input
                            type="email"
                            required
                            placeholder="you@example.com"
                            value={guestEmail}
                            onChange={(e) => setGuestEmail(e.target.value)}
                          />
                        </label>
                      </div>

                      <h2>Ticket Delivery</h2>
                      <div className="delivery-note">
                        <p>
                          Your confirmation code will be ready immediately and linked to your guest
                          email for box-office or mobile check-in.
                        </p>
                      </div>

                      <button
                        type="submit"
                        className="primary-button full tabular-nums"
                        disabled={bookingBusy || checkoutSeats.length === 0}
                      >
                        {bookingBusy
                          ? 'Confirming your tickets...'
                          : `Confirm Booking · $${(totalCents / 100).toFixed(2)}`}
                      </button>
                    </form>
                  </div>

                  <aside className="order-card">
                    <div className="order-art">
                      <img src={getMovieArtworkSrc(activeMovie.artKey)} alt={activeMovie.title} />
                      <div>
                        <p className="section-kicker">{activeShowtime.experience}</p>
                        <h2>{activeMovie.title}</h2>
                        <p>
                          {activeShowtime.theaterName} · {activeShowtime.provider}
                        </p>
                      </div>
                    </div>

                    <dl className="tabular-nums">
                      <div>
                        <dt>Seats ({checkoutSeats.length})</dt>
                        <dd>{checkoutSeats.map((s) => s.seatCode).join(', ')}</dd>
                      </div>
                      <div>
                        <dt>Subtotal</dt>
                        <dd>${(subtotalCents / 100).toFixed(2)}</dd>
                      </div>
                      <div>
                        <dt>{activeShowtime.provider} Booking Fee</dt>
                        <dd>${(feeCents / 100).toFixed(2)}</dd>
                      </div>
                      <div className="order-total">
                        <dt>Total</dt>
                        <dd>${(totalCents / 100).toFixed(2)}</dd>
                      </div>
                    </dl>

                    <p className="secure-note">
                      Your seats are reserved for 10 minutes while you confirm.
                    </p>
                  </aside>
                </div>
              </section>
            )}

            {screen === 'success' && confirmation && (
              <section className="success-page">
                <div className="success-mark" aria-hidden="true">
                  <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <polyline points="20 6 9 17 4 12" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </div>
                <p className="section-kicker mono-num">BOOKING CONFIRMED · {confirmation.id}</p>
                <h1>Your Moment Awaits</h1>
                <p>
                  Your seats are confirmed for {confirmation.guestName}. Present your confirmation
                  code when you arrive at {confirmation.theaterName}.
                </p>

                <div className="ticket-stub tabular-nums">
                  <div>
                    <span>FILM</span>
                    <strong>{confirmation.movieTitle}</strong>
                  </div>
                  <div>
                    <span>THEATER</span>
                    <strong>{confirmation.theaterName}</strong>
                  </div>
                  <div>
                    <span>FORMAT</span>
                    <strong>{confirmation.experience}</strong>
                  </div>
                  <div>
                    <span>SEATS</span>
                    <strong>{confirmation.seatLabels.join(', ')}</strong>
                  </div>
                  <div>
                    <span>TOTAL</span>
                    <strong>${(confirmation.totalCents / 100).toFixed(2)}</strong>
                  </div>
                </div>

                <button
                  type="button"
                  className="primary-button"
                  onClick={() => {
                    setConfirmation(null)
                    navigate('home')
                  }}
                >
                  Done
                </button>
              </section>
            )}
          </>
        )}
      </main>

      <div className="assistant">
        {assistantOpen && (
          <div className="assistant-panel" role="dialog" aria-label="Ad Tempus Guide">
            <div className="assistant-head">
              <div>
                <RightMomentLogo size={24} />
                <div>
                  <strong>Ad Tempus Guide</strong>
                  <small>
                    {activeGuideScore.isDefault
                      ? 'Default Score · Preferences Skipped'
                      : activeGuideScore.isPartial
                        ? `${activeGuideScore.tierLabel} · Partial (${activeGuideScore.answeredCount}/4)`
                        : `${activeGuideScore.tierLabel} · Personalized`}
                  </small>
                </div>
              </div>
              <button type="button" onClick={() => setAssistantOpen(false)} aria-label="Close guide">
                ✕
              </button>
            </div>

            {driftSuggestion && (
              <div className="drift-banner" role="region" aria-label="Update preferences suggestion">
                <p>{driftSuggestion.message}</p>
                <div className="drift-banner-actions">
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => handleAcceptDriftSuggestion(driftSuggestion)}
                  >
                    Update Preferences
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => handleDismissDriftSuggestion(driftSuggestion.signature)}
                  >
                    Keep Current
                  </button>
                </div>
              </div>
            )}

            <div className="guide-score-box">
              <div className="guide-score-top">
                <div>
                  <span className="section-kicker">
                    {activeMovie ? activeMovie.title : 'GUIDE SCORE'}
                  </span>
                  <strong className="guide-score-value mono-num">
                    {activeGuideScore.score}
                    <small>/100</small>
                  </strong>
                </div>
                <span className={`guide-badge ${activeGuideScore.isDefault ? 'default' : 'personalized'}`}>
                  {activeGuideScore.tierLabel}
                </span>
              </div>

              <div className="prefs-subscore-row compact mono-num">
                <div>
                  <span>Film Match</span>
                  <strong>{activeGuideScore.filmMatchScore}%</strong>
                </div>
                <div>
                  <span>Seat &amp; Hall</span>
                  <strong>{activeGuideScore.seatAuditoriumScore}%</strong>
                </div>
              </div>

              <div className="guide-breakdown four-col mono-num">
                <span>
                  Seats <b>{activeGuideScore.breakdown.seatPoints}</b>
                </span>
                <span>
                  Genres <b>{activeGuideScore.breakdown.genrePoints}</b>
                </span>
                <span>
                  Format <b>{activeGuideScore.breakdown.experiencePoints}</b>
                </span>
                <span>
                  Timing <b>{activeGuideScore.breakdown.contextPoints}</b>
                </span>
              </div>
            </div>

            <div className="assistant-message">{assistantMessage}</div>

            {topRecommendedFilm && topRecommendedFilm.movie.id !== activeMovie?.id && (
              <button
                type="button"
                className="guide-top-match"
                onClick={() => {
                  setSelectedMovieId(topRecommendedFilm.movie.id)
                  setAssistantOpen(false)
                  navigate('showtimes')
                }}
              >
                <span>Top Match: {topRecommendedFilm.movie.title}</span>
                <strong className="mono-num">{topRecommendedFilm.result.score}/100 →</strong>
              </button>
            )}

            <div className="assistant-suggestions">
              <button type="button" onClick={() => setAssistantTopic('best-time')}>
                Guide Breakdown
              </button>
              <button type="button" onClick={() => setAssistantTopic('seats')}>
                Seat Fit
              </button>
              <button type="button" onClick={() => setAssistantTopic('formats')}>
                Formats
              </button>
            </div>

            <div className="assistant-action-row">
              <button
                type="button"
                className="assistant-action"
                onClick={handleExploreRecommended}
              >
                Explore recommended seats
              </button>
              <button
                type="button"
                className="assistant-secondary-action"
                onClick={() => {
                  setAssistantOpen(false)
                  setQuestionnaireEditTrigger((prev) => prev + 1)
                  setProfileOpen(true)
                }}
              >
                {guidePrefs.status === 'completed'
                  ? 'Edit Preferences Questionnaire'
                  : 'Personalize via Questionnaire'}
              </button>
            </div>

            <p>
              {guidePrefs.status === 'completed'
                ? 'Scored from seats, genres, format & logistics (hard filters enforced)'
                : 'Using default score — take the 4-step questionnaire anytime'}
            </p>
          </div>
        )}

        <button
          type="button"
          className="assistant-launcher"
          onClick={() => setAssistantOpen((prev) => !prev)}
          aria-label="Open Ad Tempus Guide"
          aria-expanded={assistantOpen}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <polyline points="12 7 12 12 15 14" strokeLinecap="round" />
          </svg>
          <span>
            Ad Tempus Guide · <strong className="mono-num">{activeGuideScore.score}</strong>
          </span>
        </button>
      </div>

      {profileOpen && (
        <div
          className="profile-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setProfileOpen(false)
          }}
        >
          <aside className="profile-panel" role="dialog" aria-label="Profile and preferences">
            <div className="profile-panel-head">
              <div>
                <p className="section-kicker">AD TEMPUS PREFERENCES &amp; ACCOUNT</p>
                <h2>Cinema Preferences</h2>
              </div>
              <button type="button" onClick={() => setProfileOpen(false)} aria-label="Close profile drawer">
                ✕
              </button>
            </div>

            {profileFeedback && (
              <div className={`form-result ${profileFeedback.ok ? 'success' : ''}`}>
                {profileFeedback.message}
              </div>
            )}

            <PreferencesQuestionnaire
              preferences={guidePrefs}
              implicitSignals={implicitSignals}
              driftSuggestion={driftSuggestion}
              activeMovie={activeMovie}
              forceEditTrigger={questionnaireEditTrigger}
              saving={savingProfile}
              onSavePreferences={handleSaveQuestionnaire}
              onSkipPreferences={handleSkipQuestionnaire}
              onAcceptDriftSuggestion={handleAcceptDriftSuggestion}
              onDismissDriftSuggestion={handleDismissDriftSuggestion}
            />

            <div className="profile-account-divider">
              <p className="section-kicker">ACCOUNT SYNC</p>
            </div>

            {!firebaseUser ? (
              <div>
                <p className="checkout-intro">
                  Sign in with Google to sync your questionnaire answers, location, and accent theme
                  across devices while keeping active seat holds intact.
                </p>
                <button type="button" className="secondary-button full" onClick={handleGoogleSignIn}>
                  Sign in with Google
                </button>
                <p className="profile-privacy">
                  Any active seat holds remain linked to your session if you sign in.
                </p>
              </div>
            ) : (
              <>
                <div className="profile-identity">
                  <span>{(profile?.displayName ?? firebaseUser.email ?? 'AT').slice(0, 2).toUpperCase()}</span>
                  <div>
                    <strong>{profile?.displayName ?? firebaseUser.displayName ?? 'Member'}</strong>
                    <small>{profile?.email ?? firebaseUser.email}</small>
                  </div>
                </div>

                <form onSubmit={handleSaveProfile}>
                  <label>
                    Display Name
                    <input
                      type="text"
                      name="displayName"
                      defaultValue={profile?.displayName ?? firebaseUser.displayName ?? ''}
                      required
                    />
                  </label>

                  <div className="profile-grid">
                    <label>
                      City
                      <input type="text" name="city" defaultValue={profile?.location.city ?? 'San Francisco'} required />
                    </label>
                    <label>
                      Region
                      <input type="text" name="region" defaultValue={profile?.location.region ?? 'CA'} required />
                    </label>
                  </div>

                  <div className="profile-grid">
                    <label>
                      Postal Code
                      <input type="text" name="postalCode" defaultValue={profile?.location.postalCode ?? '94103'} />
                    </label>
                    <label>
                      Radius (miles)
                      <input
                        type="number"
                        name="searchRadius"
                        min={1}
                        max={100}
                        defaultValue={profile?.location.searchRadius ?? 15}
                        required
                      />
                    </label>
                  </div>

                  <label>
                    Theme Accent
                    <select name="themePreference" defaultValue={profile?.themePreference ?? 'automatic'}>
                      <option value="automatic">Automatic (by film)</option>
                      <option value="titan">Titan Gold</option>
                      <option value="afterglow">Afterglow Amber</option>
                      <option value="signal">Signal Crimson</option>
                      <option value="midnight">Midnight Blue</option>
                    </select>
                  </label>

                  <button type="submit" className="secondary-button full" disabled={savingProfile}>
                    {savingProfile ? 'Saving...' : 'Save account settings'}
                  </button>
                </form>

                <button type="button" className="profile-signout" onClick={handleSignOut}>
                  Sign out
                </button>
              </>
            )}
          </aside>
        </div>
      )}

      {pendingProfileSync && (
        <div className="sync-choice-backdrop" role="presentation">
          <div
            className="sync-choice-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Choose Your Cinema Preferences"
          >
            <p className="section-kicker">CROSS-BROWSER SYNC DETECTED</p>
            <h2>Choose Your Cinema Preferences</h2>
            <p className="prefs-muted-copy">
              Your Google account already has saved Ad Tempus Guide preferences that differ from
              this browser. Choose which set to keep:
            </p>

            <div className="sync-choice-grid">
              <div className="sync-choice-card">
                <span className="section-kicker">THIS BROWSER</span>
                <p>{pendingProfileSync.localSummary}</p>
                <button
                  type="button"
                  className="primary-button full"
                  onClick={() => handleResolveProfileSync('browser')}
                >
                  Keep This Browser&apos;s Preferences
                </button>
              </div>

              <div className="sync-choice-card">
                <span className="section-kicker">SAVED GOOGLE ACCOUNT</span>
                <p>{pendingProfileSync.cloudSummary}</p>
                <button
                  type="button"
                  className="secondary-button full"
                  onClick={() => handleResolveProfileSync('account')}
                >
                  Use Saved Account Preferences
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <footer>
        <span>AD TEMPUS</span>
        <p>Your movie. Your seat. Your moment.</p>
      </footer>
    </div>
  )
}
