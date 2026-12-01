# Cloud SQL Re-Provisioning & `SQL_HOST` Alignment Runbook

This runbook explains why PostgreSQL/Cloud SQL currently falls back to the in-memory catalog store (`src/server/fallbackCatalog.ts`) and how an agent can re-provision or authorize Cloud SQL under the active GCP/Firebase project (`gen-lang-client-0574570254`) and align `SQL_HOST`.

## 1. Current Root Cause

1. **Project / Socket Mismatch (`SQL_HOST`)**:
   - The active Firebase/GCP project in `firebase-applet-config.json` is:
     - `projectId`: `gen-lang-client-0574570254`
   - The container's Cloud SQL Auth Proxy targets:
     - `/app/cloudsql/gen-lang-client-0574570254:us-east1:ai-studio-ef7c9859/.s.PGSQL.5432`
   - However, the runtime `SQL_HOST` environment variable still points to an older/pre-OAuth project socket path:
     - `/app/cloudsql/concentrated-builder-cw2pc:us-east1:ai-studio-ef7c9859`
     - Trying to connect there fails with `ENOENT`.
2. **Proxy Authorization (`PERMISSION_DENIED`)**:
   - Connecting directly to `/app/cloudsql/gen-lang-client-0574570254:us-east1:ai-studio-ef7c9859` fails because the instance either is not yet provisioned under `gen-lang-client-0574570254` or the container service account lacks permission (`Not authorized to access instance: gen-lang-client-0574570254:us-east1:ai-studio-ef7c9859`).
3. **Graceful Runtime Isolation**:
   - `isDatabaseReachable()` and `markDatabaseUnavailable()` in `src/db/index.ts` detect the missing socket or connection failure and route `ensureDatabaseSeeded()` (`src/db/seed.ts`), `src/server/bookingService.ts`, `src/server/simulator.ts`, and `server.ts` cleanly to `src/server/fallbackCatalog.ts`.

---

## 2. Step-by-Step Re-Provisioning & Alignment Procedure

> **Important (Consent & Security Gate):**
> Follow the `cloudsql-setup` skill strictly in sequential order. Never skip the eligibility check or `show_aistudio_ui` consent gate, never hardcode or commit database passwords/secrets in repo files or `.env.example`, and never infer user consent from this document.

### Step 1: Load Required Skills
Read these skills before making any Cloud SQL RPC calls:
- `cloudsql-setup`
- `cloudsql-update-schema`
- `cloudsql-execute-sql`

### Step 2: Check Eligibility & Obtain User Consent
1. Run `rpc_action` with:
   - `service_name: "cloudsql"`
   - `method_name: "CheckFeatureEligibility"`
   - Arguments: `applet_id` (`ef7c9859-c00a-407c-b5af-e47f34adcf3e`) and `environment_token`.
2. If eligible and the user has not yet confirmed via the UI in the active turn, invoke `show_aistudio_ui` with `ui_type: "cloudsql_setup"` and wait for the user's explicit confirmation prompt (selecting project `gen-lang-client-0574570254` and region, e.g., `us-east1`).

### Step 3: Provision / Retrieve the Instance Under `gen-lang-client-0574570254`
1. Once the user confirms in the UI, call `rpc_action` with:
   - `service_name: "cloudsql"`
   - `method_name: "CreateInstance"`
   - Arguments: `{ "project": "gen-lang-client-0574570254", "region": "<confirmed-region>" }` (using `"project"`, never `"projectId"` or `"projectID"`).
2. Confirm the instance is active and verify the container's runtime environment variables (`SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`, `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD`) have been updated by the platform so that:
   - `SQL_HOST` matches the active Cloud SQL Auth Proxy socket directory, e.g.:
     `/app/cloudsql/gen-lang-client-0574570254:us-east1:ai-studio-ef7c9859`
   - Note: Keep `.env.example` free of real credentials; `src/db/index.ts` and `src/db/drizzle.config.ts` read `SQL_*` directly from `process.env`.
   - If the container environment still retains a stale `SQL_HOST`, restart the dev server (`restart_dev_server`) or re-bind the Cloud SQL connection in the AI Studio environment settings so the injected `SQL_HOST` aligns with `/app/cloudsql/gen-lang-client-0574570254:us-east1:ai-studio-ef7c9859`.

### Step 4: Verify Proxy Socket & Connectivity
Confirm the aligned Unix socket file exists before pushing schema:
```bash
ls -la "$SQL_HOST/.s.PGSQL.5432"
```
Verify `src/db/index.ts` (`isDatabaseReachable()`) uses `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, and `SQL_DB_NAME`, and `src/db/drizzle.config.ts` uses `SQL_HOST`, `SQL_DB_NAME`, `SQL_ADMIN_USER`, and `SQL_ADMIN_PASSWORD` with `ssl: false`.

### Step 5: Push Drizzle Schema (`src/db/schema.ts`)
1. Run the `cloudsql-update-schema` flow (`rpc_action` `service_name: "cloudsql"`, `method_name: "UpdateSchema"`), or if running Drizzle Kit directly in an environment with admin credentials:
   ```bash
   npx drizzle-kit push --config=src/db/drizzle.config.ts
   ```
2. Verify all tables and newer user-preference columns exist by querying `information_schema.columns` via `cloudsql-execute-sql` (`ExecuteSql` RPC):
   ```sql
   SELECT table_name, column_name, data_type
   FROM information_schema.columns
   WHERE table_schema = 'public'
     AND table_name IN ('theaters', 'movies', 'showtimes', 'showtime_seats', 'users', 'bookings')
   ORDER BY table_name, ordinal_position;
   ```
   Specifically confirm that `users` includes:
   - `favorite_genres` (`jsonb`)
   - `preferred_experiences` (`jsonb`)
   - `preferences_status` (`text`)
   - `guide_preferences` (`jsonb`)
   - `implicit_signals` (`jsonb`)

### Step 6: Restart Server & Verify Seeding + Persistence
1. Restart the Node/Express dev server (`restart_dev_server`) so `dbUnavailableUntil` resets and `ensureDatabaseSeeded()` (`src/db/seed.ts`) populates `theaters`, `movies`, `showtimes`, and `showtime_seats` in PostgreSQL.
2. Confirm server logs do **not** print `[DB Fallback] Cloud SQL unavailable...`.
3. Verify populated row counts via `ExecuteSql`:
   ```sql
   SELECT
     (SELECT COUNT(*) FROM theaters) AS theaters_count,
     (SELECT COUNT(*) FROM movies) AS movies_count,
     (SELECT COUNT(*) FROM showtimes) AS showtimes_count,
     (SELECT COUNT(*) FROM showtime_seats) AS seats_count;
   ```
4. Smoke-test `/api/movies`, `/api/showtimes`, seat holding, and booking checkout in the UI to verify end-to-end PostgreSQL persistence.
