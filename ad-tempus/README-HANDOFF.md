# Ad Tempus — prototype source handoff

Your movie. Your seat. Your moment.

## What this download is
This is a source-code and artwork snapshot of the current Figma Make prototype.
Use it as implementation context for a developer or coding assistant. It is not
an install-and-run standalone production app: the current backend and image
loader depend on Figma-managed Payload infrastructure. Database contents,
accounts, session cookies, environment values, node_modules, caches, and Git
history are intentionally excluded. No live user or CMS documents were exported.

## Start reading here
- src/components/LumenApp.tsx: client screen navigation, selected movie/seats,
  profile drawer, appearance settings, checkout preview, and confirmation.
  The filename retains the former internal project name; visible branding is Ad Tempus.
- src/components/MoviePreview.tsx: exact-film artwork mapping and animated previews.
- src/components/MovieCatalog.tsx: Now Playing / Coming Soon / Top Rated / Family.
- src/components/RightMomentLogo.tsx and public/favicon.svg: approved clock/play logo.
- src/components/DemoFilters.tsx: location, date, experience, and seat-zone controls.
- src/lib/demo-showtimes.ts: ephemeral randomized dataset and parameterized SQL.
- src/lib/movie-categories.ts: category SQL statements.
- src/app/(frontend)/page.tsx: server-side Payload catalog reads and app props.
- src/app/(frontend)/actions.ts and src/lib/app-auth.ts: app-user auth/profile actions.
- src/app/(frontend)/styles.css: colors, typography, layouts, light/dark treatments.
- src/collections/: Users, Movies, Theaters, Showtimes, Media and CMS collections.
- src/payload.config.ts: managed Payload configuration and collection registration.
- src/payload-types.ts: generated schema types; do not manually edit.
- public/: movie artwork, favicon, local SQL browser library and its license.

## Current stack
Next.js App Router, React, TypeScript, Tailwind CSS 4, Payload 4 beta,
@payloadcms/figma, and AlaSQL. Exact versions and lockfile are included.
Use the Node and pnpm versions specified in package.json / .mise.toml.

## Working flow
Home movie preview -> Get tickets -> demo showtime filters -> seat selection ->
checkout preview -> Done. Back navigation and browser Back/Forward are wired.
Choosing a film changes the image, copy, and theme, and carries that film into
booking summaries. Artwork previews are animated images, not video trailers.
Movie categories run browser SQL over catalog props. Top Rated means >=90%;
Family means G or PG. Coming Soon shows an honest empty state until records
provide an upcoming release status. Category status currently defaults to now-playing.

## Data boundaries and demo limitations
- Movie catalog, user accounts, and profile preferences use Payload in Make.
- The movie/theater/showtime documents in the connected service are NOT inside
  this archive. A new backend must populate the catalog before it can render films.
- The booking demo generates 14 days x 3 locations x 4 experiences per movie
  in browser memory; seat counts and viewers are simulated, not live inventory.
- AlaSQL reads that ephemeral array; it does not query the managed database.
- The seat map is a fixed demonstration layout, not a provider-accurate seat map.
- Checkout does not charge cards, reserve seats, issue tickets, or send email.
  Never enter real card details in this demo.
- The assistant has canned responses; it is not connected to an AI provider.
- Appearance is saved in localStorage on the device; account profile fields use
  Payload. Geolocation and real theater-provider integrations are not enabled.
- The frontend / route is request-time rendered for Payload reads and sessions.

## Running or rebuilding
Inside the original connected Make environment, install with pnpm install,
then use the existing development lifecycle. Standard commands in package.json
are pnpm dev and pnpm build; the running Make preview already owns its dev server.
Outside Make, a plain pnpm install / pnpm dev is NOT sufficient by itself.
The @payloadcms/figma backend, image loader, CMS login, platform helpers, and
managed routes require adaptation to your chosen hosting/backend environment.
Platform-managed credentials have not been exported and should not be copied.
Use src/collections as the starting domain model, not as a database dump.

## Suggested implementation sequence
1. Reuse the components, artwork, logo, tokens, and interaction flow.
2. Choose the production backend/hosting architecture. Keep app users separate
   from CMS editors, enforce ownership, and validate all submitted fields.
3. Recreate the movie catalog and media relationships in that backend. Preserve
   the four art keys titan, afterglow, reckoning, and signal or update the mapping.
4. Replace simulated showtimes with a licensed theater-data provider. Keep
   provider secrets server-side and surface availability freshness accurately.
5. Implement real auditorium maps, atomic seat holds, payment-provider checkout,
   booking records, idempotency, cancellations, and ticket delivery.
6. Add opt-in geolocation, accessibility testing, rate limiting, logging, and tests.
7. Review third-party package licenses and artwork usage before commercial launch.

## Branding
App title: Ad Tempus
Logo: The Right Moment — circular clock with a play-triangle motif, gold/charcoal.
Catchphrase: Your movie. Your seat. Your moment.

## Validation notes
Previous work validated TypeScript, the managed production build, and mobile
preview interactions. This export is a snapshot, not a new clean-machine build.
The ZIP itself was checked for integrity and real (non-pointer) image bytes.
