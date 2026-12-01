import { relations } from 'drizzle-orm'
import {
  integer,
  jsonb,
  pgTable,
  real,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core'

export const theaters = pgTable('theaters', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  provider: text('provider').notNull(),
  city: text('city').notNull(),
  region: text('region').notNull(),
  postalCode: text('postal_code').notNull(),
  distanceMiles: real('distance_miles').notNull(),
  address: text('address').notNull(),
  bookingFeeCents: integer('booking_fee_cents').notNull(),
})

export const movies = pgTable('movies', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  rating: text('rating').notNull(),
  durationMinutes: integer('duration_minutes').notNull(),
  genre: text('genre').notNull(),
  audienceScore: integer('audience_score').notNull(),
  releaseStatus: text('release_status').notNull(),
  artKey: text('art_key').notNull(),
  accent: text('accent').notNull(),
  accentSoft: text('accent_soft').notNull(),
  glow: text('glow').notNull(),
  kicker: text('kicker').notNull(),
  description: text('description').notNull(),
  releaseDateLabel: text('release_date_label').notNull(),
})

export const showtimes = pgTable('showtimes', {
  id: text('id').primaryKey(),
  movieId: text('movie_id')
    .references(() => movies.id)
    .notNull(),
  theaterId: text('theater_id')
    .references(() => theaters.id)
    .notNull(),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  experience: text('experience').notNull(),
  auditorium: text('auditorium').notNull(),
})

export const showtimeSeats = pgTable('showtime_seats', {
  id: text('id').primaryKey(),
  showtimeId: text('showtime_id')
    .references(() => showtimes.id)
    .notNull(),
  seatCode: text('seat_code').notNull(),
  rowLabel: text('row_label').notNull(),
  colNumber: integer('col_number').notNull(),
  zone: text('zone').notNull(),
  seatType: text('seat_type').notNull(),
  priceCents: integer('price_cents').notNull(),
  status: text('status').notNull().default('AVAILABLE'),
  version: integer('version').notNull().default(1),
})

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  passwordHash: text('password_hash'),
  displayName: text('display_name').notNull(),
  locationCity: text('location_city').notNull().default('San Francisco'),
  locationRegion: text('location_region').notNull().default('CA'),
  locationPostalCode: text('location_postal_code').notNull().default('94103'),
  searchRadius: integer('search_radius').notNull().default(15),
  seatPreference: text('seat_preference').notNull().default('middle'),
  seatAlignment: text('seat_alignment').notNull().default('center'),
  favoriteGenres: jsonb('favorite_genres').$type<string[]>().notNull().default([]),
  preferredExperiences: jsonb('preferred_experiences').$type<string[]>().notNull().default([]),
  preferencesStatus: text('preferences_status').notNull().default('unconfigured'),
  guidePreferences: jsonb('guide_preferences').$type<Record<string, unknown> | null>().default(null),
  implicitSignals: jsonb('implicit_signals').$type<Record<string, unknown> | null>().default(null),
  themePreference: text('theme_preference').notNull().default('automatic'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
})

export const bookings = pgTable('bookings', {
  id: text('id').primaryKey(),
  showtimeId: text('showtime_id')
    .references(() => showtimes.id)
    .notNull(),
  userId: integer('user_id').references(() => users.id),
  sessionToken: text('session_token').notNull(),
  seatIds: jsonb('seat_ids').$type<string[]>().notNull(),
  seatLabels: jsonb('seat_labels').$type<string[]>().notNull(),
  subtotalCents: integer('subtotal_cents').notNull(),
  bookingFeeCents: integer('booking_fee_cents').notNull(),
  totalCents: integer('total_cents').notNull(),
  guestName: text('guest_name').notNull(),
  guestEmail: text('guest_email').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

export const moviesRelations = relations(movies, ({ many }) => ({
  showtimes: many(showtimes),
}))

export const theatersRelations = relations(theaters, ({ many }) => ({
  showtimes: many(showtimes),
}))

export const showtimesRelations = relations(showtimes, ({ one, many }) => ({
  movie: one(movies, {
    fields: [showtimes.movieId],
    references: [movies.id],
  }),
  theater: one(theaters, {
    fields: [showtimes.theaterId],
    references: [theaters.id],
  }),
  seats: many(showtimeSeats),
  bookings: many(bookings),
}))

export const showtimeSeatsRelations = relations(showtimeSeats, ({ one }) => ({
  showtime: one(showtimes, {
    fields: [showtimeSeats.showtimeId],
    references: [showtimes.id],
  }),
}))

export const usersRelations = relations(users, ({ many }) => ({
  bookings: many(bookings),
}))

export const bookingsRelations = relations(bookings, ({ one }) => ({
  showtime: one(showtimes, {
    fields: [bookings.showtimeId],
    references: [showtimes.id],
  }),
  user: one(users, {
    fields: [bookings.userId],
    references: [users.id],
  }),
}))
