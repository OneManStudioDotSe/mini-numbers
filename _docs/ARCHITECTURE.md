# Mini Numbers - Architecture reference

Technical reference for the codebase: file layout, database schema, configuration
variables, API surface, and how the less obvious features work internally. This is
the "implementation details" companion to `CLAUDE.md` — when code changes, update
this file, not `CLAUDE.md`.

## Stack

Kotlin 2.4.21 + Ktor 3.6.2 on JDK 21 (Gradle 9.9), Exposed ORM 1.6 (SQLite or PostgreSQL), Caffeine caching, Gradle Kotlin DSL. The frontend is vanilla JS/CSS — no bundler, no `package.json`, no build step.

Credential endpoints (`/api/login`, `/api/token`, `/api/token/refresh`, `/api/password-reset`) are
rate limited by a fixed bucket of 20 requests per IP per minute and 300 per minute in total
(`Routing.kt`, not configurable). User-agent parsing uses `uap-java` (Apache-2.0).

## Tools (Figma, Sketch, Chrome, GitHub, MCPs)

**What's actually wired up today:**

- `gh` CLI + `git` for GitHub (PRs, issues, pushes).
- `./gradlew` for test/detekt/build.
- The `run` skill to launch and drive the app in a real browser before claiming a UI
  change works.
- `WebFetch` is allowlisted for competitor research and CDN/package version lookups.

**Direction, not yet in place** — call these out explicitly in the moment if you reach
for them, don't assume they're configured:

- **Figma** — for mocking layouts before implementing UI work that outgrows a CSS-variable
  tweak, and the Figma MCP tools to pull design context/screenshots into implementation.
  No design files or tokens exist yet; today's styling lives directly in CSS.
- **Chrome DevTools MCP** — for automated screenshot and console-error verification.
  Today, UI verification is manual (screenshot attached to the PR, per `CONTRIBUTING.md`).
- **Sketch** — treated as an equivalent external-mock tool if it's ever the one actually
  adopted instead of Figma.
- Other MCPs available in the broader environment (Slack, Atlassian, Amplitude, Google
  Drive, etc.) aren't part of this project's workflow — don't pre-wire them; name the
  specific one if a real need shows up.

## Definition of done — exact checks

Companion to CLAUDE.md's Definition of Done: the exact commands and mechanics behind
each general check, specific to this stack.

- [ ] "Run all related tests" means: `./gradlew test` and `./gradlew detekt` pass. The test task
      creates `test-dbs/` (gitignored) itself. Detekt 1.23.x needs a JDK ≤ 21 on the Gradle
      launcher; on a machine whose only JDK is 25 it fails with a bare version-number error.
- [ ] Browser suite: `./gradlew buildFatJar && cd e2e && npm ci && npx playwright test`
      (needs Node and Google Chrome; screenshots land in `e2e/screenshots/`).
- [ ] Manually exercised in a real browser (`./gradlew run` or the `run` skill) — the
      golden path and the relevant edge cases, not just "it compiles."
- [ ] Light/dark theme check: toggle the theme switcher and re-check the changed UI in both.
- [ ] Screenshot: before/after attached for UI changes (manual today — see the Tools
      section above for the aspirational automated path).
- [ ] Accessibility: no regression against the bar in `_docs/TESTING_PLAN.md` (WCAG AA,
      keyboard navigation).
- [ ] "Suggest a PR title" means: explain why, not what, and keep it under 70 characters.

## Project structure

```
mini-numbers/
├── src/main/kotlin/se/onemanstudio/
│   ├── Application.kt                    # main(): passes PORT/SERVER_PORT to Netty; module(): unified mode
│   ├── Routing.kt                        # Route tree assembly (mounts routing/*)
│   ├── WidgetRouting.kt                  # Embeddable widget endpoints
│   ├── api/models/
│   │   ├── ApiError.kt                   # Standardized error responses
│   │   ├── PaginatedResponse.kt          # Pagination wrapper
│   │   ├── LoginRequest.kt
│   │   ├── StatEntry.kt                  # Generic stat entry
│   │   ├── admin/                        # Admin-only request/response models
│   │   │   ├── DemoDataModels.kt
│   │   │   ├── EmailReportModels.kt
│   │   │   ├── FunnelModels.kt
│   │   │   ├── GoalModels.kt
│   │   │   ├── PasswordResetRequest.kt
│   │   │   ├── RevenueModels.kt
│   │   │   ├── SegmentModels.kt
│   │   │   └── UserModels.kt
│   │   ├── collection/
│   │   │   └── PageViewPayload.kt        # /collect request body
│   │   ├── dashboard/                    # Report/analytics response models
│   │   │   ├── ActivityCell.kt, ComparisonReport.kt, ContributionCalendar.kt,
│   │   │   ├── ContributionDay.kt, GlobeModels.kt, PeakTimeAnalysis.kt,
│   │   │   ├── PingTest.kt, ProjectReport.kt, ProjectStats.kt, RawEvent.kt,
│   │   │   ├── RawEventsResponse.kt, TimeSeriesPoint.kt, TopPage.kt, VisitSnippet.kt
│   │   └── widget/
│   │       └── WidgetModels.kt
│   ├── cli/
│   │   └── ResetPasswordCommand.kt       # `reset-password <username>`: new password from the server's shell
│   ├── config/
│   │   ├── ConfigLoader.kt               # Environment variable loader
│   │   ├── ConfigurationException.kt
│   │   └── models/                       # AppConfig, DatabaseConfig, EmailConfig,
│   │                                      # GeoIPConfig, PrivacyConfig, RateLimitConfig,
│   │                                      # SecurityConfig, ServerConfig
│   ├── core/
│   │   ├── AppInfo.kt                    # VERSION constant (bump with build.gradle.kts)
│   │   ├── Passwords.kt                  # BCrypt hash/verify (password4j); accepts $2a$/$2b$/$2y$
│   │   ├── AnalyticsSecurity.kt          # Visitor hashing (configurable rotation)
│   │   ├── HTTP.kt                       # CORS & content negotiation
│   │   ├── JwtService.kt                 # Access/refresh token issuance & verification
│   │   ├── Security.kt                   # Session auth & login page; setPassword()
│   │   ├── ServiceManager.kt             # Lifecycle management, uptime, cleanup timer (event retention)
│   │   ├── WidgetAuth.kt                 # API-key auth for /widget/* endpoints
│   │   └── models/                       # LoginAttempt, UserRole, UserSession
│   ├── db/
│   │   ├── DatabaseFactory.kt            # Database initialization, table creation
│   │   ├── Events.kt                     # Events table (11 indexes)
│   │   ├── Projects.kt
│   │   ├── Users.kt                      # RBAC user accounts
│   │   ├── RefreshTokens.kt              # JWT refresh token store
│   │   ├── ConversionGoals.kt
│   │   ├── Funnels.kt / FunnelSteps.kt
│   │   ├── Segments.kt
│   │   ├── EmailReports.kt               # Scheduled report configs
│   │   ├── Annotations.kt                # Notes on the views chart
│   │   ├── BotHits.kt                    # Bot page views turned away, counted per project and hour
│   │   └── ResetDatabase.kt
│   ├── middleware/
│   │   ├── AdminCorsGuard.kt             # Origin allowlist for /admin and /api (same-host always allowed)
│   │   ├── BodyLimit.kt                  # 64 KB request body limit on every route → 413
│   │   ├── InputValidator.kt
│   │   ├── QueryCache.kt                 # Caffeine query cache (30s TTL, 500 entries)
│   │   ├── RateLimiter.kt                # Token buckets per IP / per API key
│   │   ├── RateLimitGuard.kt             # ApplicationCall.enforceRateLimit() → 429
│   │   ├── RedirectValidator.kt          # Open-redirect protection
│   │   ├── RoleGuard.kt                  # admin/viewer role enforcement
│   │   ├── WidgetCache.kt                # 60s cache for /widget/* responses
│   │   └── models/                       # RateLimitBucket, RateLimitResult, RateLimitStatus
│   ├── routing/
│   │   ├── AdminAnalyticsRouting.kt      # report, comparison, calendar, events
│   │   ├── AdminFeatureRouting.kt        # goals, funnels, segments, email-reports,
│   │   │                                 # revenue, annotations
│   │   ├── AdminProjectRouting.kt        # project CRUD, stats, live, globe, demo-data
│   │   ├── AdminUserRouting.kt           # user CRUD, role management
│   │   ├── AuthRouting.kt                # login, logout, JWT issuance, password reset
│   │   ├── CollectionRouting.kt          # POST /collect
│   │   ├── PublicRouting.kt              # /metrics, tracker.min.js, /tracker static
│   │   └── RoutingUtils.kt               # shared helpers (period parsing, UUID parsing)
│   ├── services/
│   │   ├── EmailService.kt               # SMTP sending (Jakarta Mail)
│   │   ├── GeoLocationService.kt         # GeoIP lookup (with Caffeine cache)
│   │   └── UserAgentParser.kt            # Browser/OS/device detection; an app's "Name/1.2" token becomes its browser, with the platform
│   ├── setup/                            # First-run setup backend + models ("wizard" is the file name); SetupRouting.kt is
│   │                                     # always installed and also serves the shared /css, /js, /assets
│   └── utils/
│       ├── AiTrafficUtils.kt    # Referrer host → AI assistant classification
│       ├── ConversionAnalysisUtils.kt    # Goal, funnel & segment calculations
│       ├── DataAnalysisUtils.kt          # Core analytics calculations
│       ├── RevenueAnalysisUtils.kt       # Revenue totals, breakdown, attribution
│       └── Timestamps.kt                 # ISO-8601 date-times with the server's UTC offset
├── src/main/resources/
│   ├── geo/geolite2-city.mmdb            # GeoIP database
│   ├── assets/                           # Fonts (Plus Jakarta Sans, Inter), logo and illustrations shared by every page
│   ├── setup/                            # First-run setup page (wizard.html, js/wizard.js, css/wizard.css)
│   ├── tracker/tracker.js / tracker.min.js
│   ├── widget/widget.js                  # Embeddable widget script
│   └── static/                           # Admin panel frontend (admin.html, css/, js/), login/, openapi.yaml, data/world/ (the globe's maps, cities and country ids); the build adds CHANGELOG.md
├── src/test/kotlin/                      # JVM tests (unit + Ktor test-host integration)
├── deploy/mini-numbers.service           # systemd unit for JAR installs (127.0.0.1:8080 behind Caddy/nginx)
├── scripts/smoke.sh                      # post-deploy smoke test (bash + curl); _docs/GO-LIVE.md is the checklist around it
├── fly.toml / render.yaml / railway.json # hosting-platform configs (see docs/deployment.md)
├── CHANGELOG.md                          # Keep a Changelog; also shipped in the dashboard (What's new)
├── Dockerfile                            # runtime WORKDIR is the /app/data volume: .env + stats.db persist; PORT=8080
├── docker-compose.yml / .postgres.yml    # pulls ghcr.io/onemanstudiodotse/mini-numbers:latest + Caddy (HTTPS from DOMAIN)
├── .github/workflows/                    # build.yml (tests, e2e, Docker persistence check), docker-publish.yml
│                                         # (GHCR; `latest` on v* tags), release.yml (JAR on GitHub Release), docs.yml
├── docs/                                 # the published site (Jekyll, just-the-docs), deployed by docs.yml; comparison.html is a standalone page
├── landing/                              # separate static marketing site (see landing/README.md)
├── e2e/                                  # Playwright browser tests (own package.json, not part of Gradle)
│   ├── playwright.config.js              # boots the fat JAR twice: configured on a throwaway SQLite DB, sending mail to
│   │                                     # mail-catcher.js on E2E_PORT+3 (saved in e2e/data/mail), and unconfigured on
│   │                                     # E2E_PORT+1 for the first-run setup spec
│   ├── mail-catcher.js                   # a plain SMTP server that saves every email, for the email reports spec
│   ├── helpers.js                        # login, project creation, fake tracked site via request interception
│   └── tests/                            # one spec per area (auth, dashboard, tracker, wizard (first-run setup), export, funnels,
│                                         # segments, revenue, email-reports, widgets, annotations, privacy, xss, a11y, getting-started);
│                                         # screenshots.spec.js regenerates docs/screenshots on demand
└── samples/                              # Sample apps that post to /collect; not part of the server build
    ├── SPEC.md                           # the one spec all three follow: contract, screens, texts, design tokens
    ├── android/                          # Kotlin + Jetpack Compose (own Gradle wrapper)
    ├── ios/                              # Swift + SwiftUI (CornerShop.xcodeproj)
    └── flutter/                          # Dart + Flutter widgets, Android and iOS targets
```

## Database schema

### Projects

```kotlin
id: UUID (PK), name: String(100), domain: String(255) - a website's domain, or an app's bundle ID (may be empty),
apiKey: String(64, unique),
kind: String(10) (default "website") - "website" or "app" (PROJECT_KINDS); changes only what the dashboard shows,
widgetsEnabled: Boolean (default false) - whether /widget/* answers for this project's key
```

### Events

```kotlin
id: Long (auto-increment), projectId: UUID (FK), visitorHash: String(64), sessionId: String(64)
eventType: String(20) - "pageview" | "heartbeat" | "custom" | "scroll" | "outbound" | "download"
eventName: String?(100), path: String(512), referrer: String?(512)
country: String?(100) - ISO code "SE" (GeoIP; demo data too since 1.7.0, names before), region: String?(100),
city: String?(100), latitude/longitude: Double? (STANDARD only)
browser: String?(50) - "Chrome 120", or an app's "CornerShop 2.3 · iOS" (UserAgentParser), os: String?(50), device: String?(50)
utmSource/utmMedium/utmCampaign/utmTerm/utmContent: String?
scrollDepth: Int?, targetUrl: String?(1024), properties: String?(2048) (JSON, custom event payload)
duration: Int (seconds), timestamp: DateTime

Indexes: idx_events_timestamp, idx_events_project_timestamp, idx_events_project_session,
         idx_events_project_eventname, idx_events_project_visitor, idx_events_project_path,
         idx_events_project_type_ts, idx_events_project_country, idx_events_project_browser,
         idx_events_project_utm, idx_events_project_region
```

What each privacy mode stores is decided in `routing/CollectionRouting.kt` (PARANOID: no geo and no
browser/OS/device; STRICT: country only; STANDARD: everything above) — `docs/privacy.md` mirrors it.

Countries are shown by name: `Utils.icons.countryName(code)` (`Intl.DisplayNames`) in the Countries card, Filter by,
the drill-down title, Raw events and globe labels, and `countryName` in `EmailService` (`Locale.getDisplayCountry`)
in the email report. A value that is not a two-letter code (older demo rows) is shown as it is. Filters, the
drill-down and exports keep the stored code.

### Users

```kotlin
id: UUID (PK), username: String(100, unique), passwordHash: String(255)
role: String(20) default "viewer" - "admin" | "viewer"
isActive: Boolean default true, createdAt: DateTime
sessionsValidFrom: Long? (epoch ms; cookie sessions and API tokens created before this are rejected; set on logout and password change)
```

### RefreshTokens

```kotlin
id: UUID (PK), username: String(100), tokenHash: String(64, unique) - SHA-256, never raw
family: String(64) - rotation-replay detection, expiresAt: DateTime
revokedAt: DateTime?, replacedBy: UUID? (successor in rotation chain), createdAt: DateTime
```

### ConversionGoals

```kotlin
id: UUID (PK), projectId: UUID (FK), name(100), goalType ("url" | "event"), matchValue(512), isActive, createdAt
```

### Funnels / FunnelSteps

```kotlin
Funnels: id, projectId, name, createdAt
FunnelSteps: id, funnelId (FK), stepNumber, name(100), stepType ("url" | "event"), matchValue(512)
```

### Segments

```kotlin
id: UUID (PK), projectId: UUID (FK), name(100), description?(255), filtersJson (JSON array of {field, operator, value, logic}), createdAt, updatedAt
```

### EmailReports

```kotlin
id: UUID (PK), projectId: UUID (FK), recipientEmail(320)
schedule: String(20) default "WEEKLY" - DAILY | WEEKLY | MONTHLY
sendHour: Int (0-23), sendDay: Int (1=Mon for weekly, 1-28 for monthly), timezone(50) default "UTC"
subjectTemplate(500), headerText?(500), footerText?(500)
includeSections(500) default "overview,pages,referrers,geo,events"
isActive, lastSentAt?, createdAt
```

### Annotations

```kotlin
id: UUID (PK), projectId: UUID (FK), date: LocalDate (the day it marks), text(200), createdAt
index (projectId, date)
```

Notes on the views chart. Created with the other tables on start (`SchemaUtils.createMissingTablesAndColumns`), so an existing database
gains the table without a migration; deleted with their project.

### BotHits

```kotlin
projectId: UUID (FK), hour: LocalDateTime (the start of the hour), views: Long
primary key (projectId, hour)
```

Page views from bots that `/collect` turned away (`db/BotHits.kt`): only how many came to a project in each hour,
nothing about the bots (no hash, address or User-Agent). Added with an upsert per bot page view. Created on start like
the other tables, so an existing database gains it without a migration; deleted with their project, by
`DatabaseFactory.reset()`, and by the retention purge with the events of the same hours.

## Configuration reference

All configuration via `.env` file or environment variables.

### Security (required)

| Variable          | Default | Description                                              |
| ----------------- | ------- | -------------------------------------------------------- |
| `ADMIN_PASSWORD`  | —       | Admin panel password (required)                          |
| `SERVER_SALT`     | —       | Server salt for visitor hashing and for deriving the session-cookie and JWT signing keys, min 32 chars (required) |
| `ADMIN_USERNAME`  | `admin` | Admin panel username                                     |
| `METRICS_TOKEN`   | —       | Optional bearer token for `GET /metrics` (constant-time compare, `routing/PublicRouting.kt`); unset = admin session only |
| `ALLOWED_ORIGINS` | —       | Origin allowlist for `/admin/*` and `/api/*` only (`AdminCorsGuard`; empty or `*` = any; same host always allowed). CORS itself is `anyHost()` so the tracker and widgets work everywhere |

### Database

| Variable              | Default        | Description                                              |
| --------------------- | -------------- | -------------------------------------------------------- |
| `DB_TYPE`             | `SQLITE`       | `SQLITE` or `POSTGRESQL`                                 |
| `DB_SQLITE_PATH`      | `./stats.db`   | SQLite database file path                                |
| `DB_PG_HOST`          | `localhost`    | PostgreSQL host                                          |
| `DB_PG_PORT`          | `5432`         | PostgreSQL port                                          |
| `DB_PG_NAME`          | `mini_numbers` | PostgreSQL database name                                 |
| `DB_PG_USERNAME`      | `postgres`     | PostgreSQL username                                      |
| `DB_PG_PASSWORD`      | —              | PostgreSQL password (required when `DB_TYPE=POSTGRESQL`) |
| `DB_PG_MAX_POOL_SIZE` | `3`            | HikariCP maximum pool size (PostgreSQL only)             |

SQLite connections run with `PRAGMA foreign_keys = ON`, `journal_mode = WAL` and `busy_timeout = 5000`
(`db/DatabaseFactory.kt`): the `REFERENCES` clauses are enforced on both databases, readers do not block the writer,
and a short wait replaces an immediate "database is locked" error. WAL keeps `stats.db-wal` and `stats.db-shm`
next to the file; back up with the service stopped or with `sqlite3 stats.db ".backup copy.db"`.
`DELETE /admin/projects/{id}` removes the project's rows from every table, children first.

### Server / privacy / tracker

| Variable                     | Default                                     | Description                                         |
| ---------------------------- | ------------------------------------------- | --------------------------------------------------- |
| `PORT`                       | —                                           | Listen port; wins over `SERVER_PORT` (PaaS-injected; the Docker image sets 8080). Resolved in `main()` via `ConfigLoader.bindPort()` and passed as `-P:ktor.deployment.port` |
| `SERVER_PORT`                | `8080`                                      | Listen port when `PORT` is unset (written by the first-run setup; read from `.env` too) |
| `TRUST_PROXY`                | `false`                                     | `true` installs `XForwardedHeaders` (last X-Forwarded-For entry) so `request.origin.remoteHost` is the visitor IP behind a proxy (`core/HTTP.kt` `configureProxyHeaders`) |
| `KTOR_DEVELOPMENT`           | `false`                                     | Session cookie not `Secure` (sign-in over plain HTTP) and no HSTS; nothing else |
| `RATE_LIMIT_PER_IP`          | `1000`                                      | Max requests per IP per minute (`/collect`, `/widget/*`, `/admin/*`, `/api/*`) |
| `RATE_LIMIT_PER_API_KEY`     | `10000`                                     | Max requests per API key per minute (`/collect`, `/widget/*`); also the global bucket for `/admin/*` |
| `HASH_ROTATION_HOURS`        | `24`                                        | Hash rotation period (1-8760)                       |
| `PRIVACY_MODE`               | `STANDARD`                                  | `STANDARD`, `STRICT`, or `PARANOID`                 |
| `DATA_RETENTION_DAYS`        | `0`                                         | Auto-delete events older than N days (0 = disabled) |
| `GEOIP_DATABASE_PATH`        | `src/main/resources/geo/geolite2-city.mmdb` | GeoIP database path; the bundled GeoLite2-City copy (MaxMind attribution in README, docs and the Docker image) is from 2026-11-10 |

### Email reports (SMTP)

| Variable        | Default | Description                                                              |
| --------------- | ------- | ------------------------------------------------------------------------ |
| `SMTP_HOST`     | —       | SMTP server host; leaving unset disables Email Reports entirely          |
| `SMTP_PORT`     | `587`   | SMTP server port; `465` = implicit TLS (`mail.smtp.ssl.enable`, STARTTLS off) |
| `SMTP_USERNAME` | —       | SMTP auth username                                                       |
| `SMTP_PASSWORD` | —       | SMTP auth password                                                       |
| `SMTP_FROM`     | —       | From address; required alongside `SMTP_HOST` for the feature to activate |
| `SMTP_STARTTLS` | `true`  | Use STARTTLS, and require it (`mail.smtp.starttls.required`): a server that does not offer it fails the send, no login in clear text |

`EmailConfig.isConfigured()` requires both `SMTP_HOST` and `SMTP_FROM` to be set — if either
is missing, the scheduler does not send and the test-send endpoint returns 400 ("SMTP is not configured").

## API endpoints reference

Date-times in responses are ISO-8601 with the server's UTC offset (`utils/Timestamps.kt`, e.g.
`2026-11-03T02:24:52.145+01:00`); rows are stored as server wall-clock time. Hour and day buckets (time series,
heatmap, calendar, "last 24 hours") are computed in the server's zone and sent as plain labels — set `TZ` to choose it.

### Public

- `GET /` — Intelligent redirect based on application state
- `GET /health` — 200 `healthy` with a database probe, 200 `ok` while setup is needed, 503 `unhealthy` when services failed or the database is unreachable (no auth). The reason for a failed start is in the server log only
- `GET /metrics` — Prometheus text: uptime, GeoIP cache hit rate and size. Needs a signed-in admin session or `Authorization: Bearer <METRICS_TOKEN>` (constant-time compare); otherwise 401
- `GET /favicon.ico`
- `GET /tracker/tracker.min.js` — Minified tracker script
- `POST /collect` — Data collection (rate limited, privacy-mode aware, 202). A request from a bot is answered 202 and not stored: a crawler that announces itself (uap-core device `Spider`) or a headless Chrome (user-agent family `HeadlessChrome`), both `"Bot"` in `UserAgentParser.parseDevice`. A bot's page view (not its other events) adds one to the project's `bot_hits` row for the hour. The tracker posts to `<its script origin>/collect` unless `data-api-endpoint` is set

### First-run setup

- `GET /setup`, `GET /setup/api/status`, `GET /setup/api/generate-salt`, `POST /setup/api/save`
- `POST /setup/api/save` answers 403 once 30 minutes have passed since the server started (`setup/SetupWindow.kt`;
  `setupOpen` in `/setup/api/status` says which; `storageSetByEnvironment` there is the `DB_TYPE` the
  environment fixes, as Docker Compose does, and the page then shows the storage instead of asking), and as soon as a configuration exists
  (`ADMIN_PASSWORD` and `SERVER_SALT` set), also when services failed to start with it. A save whose configuration
  does not start is taken back (`.env` restored or removed), so the setup can be retried.

### Auth / users (session cookie or JWT)

- `POST /api/login` / `POST /api/logout` — Session-based auth; logout signs the user out everywhere (cookie sessions, API access tokens and refresh tokens)
- `POST /api/token` / `POST /api/token/refresh` — JWT access + refresh token pair; a replayed refresh token revokes its family
- `POST /api/password-reset` — Resets the `.env` admin's password and signs that account out everywhere (cookies and refresh tokens)
- `GET /admin/me` — Current authenticated user and their role as it is now (also at `/api/me`)
- `POST /admin/me/password` — `{currentPassword, newPassword}`: any user changes their own password (min. 8 characters;
  403 on a wrong current password, which counts toward the lockout). Uses the credential rate limit and signs that
  account out everywhere, this session included (also at `/api/me/password`)
- `GET /admin/privacy` — Privacy posture of the running config (`privacyMode`, `hashRotationHours`, `dataRetentionDays`, `changeable`); feeds the dashboard's privacy chip (also at `/api/privacy`)
- `PUT /admin/privacy` `{privacyMode}` — admin only. Sets `RunningPrivacy.mode` (read by `/collect` for every event, so no restart) and saves `PRIVACY_MODE` to `.env` (`ConfigLoader.savePrivacyMode`). 409 when `PRIVACY_MODE` is a real environment variable, which wins over the file. Stored events are not changed
- `GET /admin/users`, `POST /admin/users`, `PUT /admin/users/{userId}/role`, `PUT /admin/users/{userId}/active`,
  `DELETE /admin/users/{userId}` — admin only. Deactivating or deleting a user revokes their refresh tokens; an admin
  cannot demote, deactivate or delete their own account (409), which is what keeps at least one active admin.
  Role, active and delete changes run one at a time (`ifStillAdmin` in `AdminUserRouting.kt`) and re-check, inside
  the transaction, that the caller is still an active admin (403 if not), so two admins acting on each other at
  once cannot both succeed.

### Projects

- `GET /admin/projects` (paginated; each with `kind`), `POST /admin/projects` (201 with `{id, apiKey}`; optional `kind`,
  `website` by default), `POST /admin/projects/{id}` (update: `name`, optional `kind`; another kind is a 400),
  `DELETE /admin/projects/{id}` (cascades events/goals/funnels/segments/email-reports)
- `POST /admin/projects/{id}/rotate-api-key`
- `GET|PUT /admin/projects/{id}/widgets` — `{enabled}`; whether the project's public key may read `/widget/*` (PUT is admin-only). Off by default, and `/widget/*` answers 404 while it is off
- `POST /admin/projects/{id}/demo-data` — `count` 1–3000, `timeScope` 1–365 days (400 otherwise); an app project gets app traffic (`generateDemoData(…, app)` and `seedDemoGoalsFunnelsSegments(…, app)` in `RoutingUtils.kt`)
- `GET /admin/projects/{id}/retention-preview?days=N`

### Analytics & reports

- `GET /admin/projects/{id}/stats`, `GET /admin/projects/{id}/live` (the latest 20 page views and custom events of
  the last 5 minutes, newest first; a custom event carries its `eventName`), `GET /admin/projects/{id}/realtime-count`
- `GET /admin/projects/{id}/globe?range=period&filter=7d` (plus the report's `dimension` and `value`): page views by
  place for the dashboard's own period, the same visits the report's countries count; `range=realtime` is the last
  5 minutes. Counted per place by the database (`computeGlobeData`), so a long period does not load every event.
- `GET /admin/projects/{id}/report?filter=7d`, `GET /admin/projects/{id}/report/comparison?filter=7d`
  The comparison takes `&dimension=country|device|browser|os&value=…` (the dashboard's Filter by): `reportScope`
  turns it into a condition that `generateReport`, the activity grid and the time series all apply, and the answer
  then carries `filterOptions`, the values of all traffic to choose from. A referrer is not a dimension: it is
  stored on a visit's first page view only, so the dashboard narrows that one chart itself.
  A website's browsers are listed one row per browser: `UserAgentParser.browserFamily` drops the version and folds
  variants into Chrome, Safari, Firefox, Edge or Opera ("Chrome Mobile 159", "HeadlessChrome 158" → Chrome; "Mobile
  Safari 26" → Safari), in `browsers` and in `filterOptions`. Filter by a browser then matches every label of it the
  project has stored (`Events.browser inList`). An app's browser is its version ("CornerShop 2.3 · iOS"), the point
  of its list, so it keeps one row per label. Raw events and segments keep the full label.
  `botViews` is the period's bot page views from `bot_hits` (whole hours from the start of the period's first hour);
  0 in a narrowed report, since bots have no browser, country or device to narrow by. The Browsers card shows it as
  a last "Bots" row (`admin.js` `withBots`, after Other, icon `ri-robot-2-line`); it is not offered in Filter by.
  Definitions: a view is a page view; a visitor is a visitor hash with a page view in the period; a session's
  length is the time from its first event to its last; a session bounced with one path and no heartbeat.
  Reports never hold event rows: each pass selects the columns it needs and reads them with `forEachRow`
  (`db/StreamRows.kt`), one row at a time. Exposed's own `forEach`/`map` copy a whole SQLite result into a list
  first, so do not use them for a pass over many events. Passes that need whole sessions (`summarizeSessions`,
  goal statistics, revenue attribution) read in session order and keep running totals, never one object per
  session. Measured on 1,000,000 events and 200,000 sessions with a 256 MB heap: every report endpoint answers,
  the full comparison report in 7 to 10 s.
  `?page=&limit=` on the projects, goals, funnels and segments lists answers a `Page` (`api/models/Page.kt`).
  Browsers, operating systems, devices, referrers, countries and custom events list the top 10 plus one
  `Other` row for the rest (`topWithOther`), so shares add up; the other lists stay a plain top 10.
- `GET /admin/projects/{id}/regions?country=X&filter=7d` — one country's page views in the period by region, or by city where no region was recorded (`getCountryRegions`); views with neither are left out. `country` is required (at most 100 characters). Fetched by the dashboard's country drill-down (`drillDownToCountry`), which ignores an answer that arrives after Back, another country, project or period
- `GET /admin/projects/{id}/calendar`
- `GET /admin/projects/{id}/events` (paginated, filterable, sortable; `limit` ≤ 10 000, the exports ask for that and warn when more exist)
- `GET /admin/projects/{id}/ping-test` — the project's newest page view and newest heartbeat (`path`, `browser`, `os`, and `secondsAgo` counted on the server's clock), each null when none has arrived. For the dashboard's Ping test

### Conversion goals / funnels / segments

Funnels and segments are standard since 1.0.0; revenue, email reports and widgets since 1.7.0 (they were labs behind
`LABS` before). Webhooks were removed in 1.7.0: `DatabaseFactory.dropRemovedTables()` drops their two tables at start,
since rows left in them would stop a project from being deleted.


- `GET|POST /admin/projects/{id}/goals`, `PUT|DELETE /admin/projects/{id}/goals/{goalId}`, `GET /admin/projects/{id}/goals/stats?filter=7d`
- `GET|POST /admin/projects/{id}/funnels`, `PUT|DELETE /admin/projects/{id}/funnels/{funnelId}` (PUT replaces the name and all steps), `GET /admin/projects/{id}/funnels/{funnelId}/analysis?filter=7d` (each step's `conversionRate` is its share of the sessions that reached step 1)
- `GET|POST /admin/projects/{id}/segments`, `PUT|DELETE /admin/projects/{id}/segments/{segmentId}` (a filter's `logic` joins it to the *next* filter), `GET /admin/projects/{id}/segments/{segmentId}/analysis?filter=7d`

Both analyses are computed by the database, not from the whole period in memory. A funnel reads only the rows that
match some step (session id, type, path, event name, timestamp), one at a time, oldest first, and counts the period's
sessions with one `COUNT(DISTINCT session_id)`. A segment turns its filters into one SQL condition (joined left to
right, text compared case-insensitively, `%` and `_` in a value taken literally, an empty field never matches) and
reads only counts: views and the ten top pages (both page views only, `event_type = 'pageview'`), distinct visitors
and matching events (every event the condition matches) and one row per session for the bounce rate. On
SQLite `lower()` only folds ASCII, so case-insensitive matching of non-ASCII letters (such as `Å`) needs exact case there.
The dashboard shows a segment's result in a panel under the segment cards (views, unique visitors, bounce rate, top
pages) with Re-run and Close; it closes when the dashboard reloads.

### Email reports

- `GET /admin/projects/{id}/email-reports`, `POST /admin/projects/{id}/email-reports` (`recipientEmail` is exactly one plain address; `schedule` is `DAILY`, `WEEKLY` or `MONTHLY`, also on update)
- `PUT /admin/projects/{id}/email-reports/{reportId}`, `DELETE /admin/projects/{id}/email-reports/{reportId}`
- `POST /admin/projects/{id}/email-reports/{reportId}/test` — sends a test email immediately
- `GET /admin/smtp/status` — whether SMTP is configured

### Annotations (notes on the views chart)

- `GET /admin/projects/{id}/annotations` — `[{id, date, text}]`, oldest first; viewers may read
- `POST /admin/projects/{id}/annotations` — `{date: "2026-12-20", text}`, admins only; text is trimmed, 1–200 characters; 201 with the note, 400 for a date that is not a real ISO day, 404 for an unknown project
- `DELETE /admin/projects/{id}/annotations/{annotationId}` — admins only; 204, or 404 when the note is not in this project

### Revenue

- `GET /admin/projects/{id}/revenue?filter=7d` — `{currencies: [...]}`, one entry per currency: net revenue (sales minus refunds), refunds and refund count, sales count, AOV, revenue/visitor, prior-period comparison
- `GET /admin/projects/{id}/revenue/breakdown?filter=7d` — net revenue and refunds grouped by event name and currency
- `GET /admin/projects/{id}/revenue/attribution?filter=7d` — net revenue and refunds by traffic source and currency, with conversion rate

### Embeddable widgets (public, key-authenticated, cached 60s)

- `GET /widget/realtime?key=<KEY>`, `GET /widget/pageviews?key=<KEY>&scope=site&filter=7d`
- `GET /widget/toppages?key=<KEY>&filter=7d&limit=5`, `GET /widget/sparkline?key=<KEY>`

### API documentation

- `GET /admin-panel/openapi.yaml` — OpenAPI 3.0.3 spec (all endpoints)

All error responses use standardized `ApiError` format: `{ error, code, details[] }`.

## Feature notes

### Styling

The admin panel, login page and first-run setup page share `static/css/`. **Every design value lives in two files**:
`variables.css` (light theme) and `themes.css` (the dark overrides). Changing the look means editing those two.

- `base.css`, `components.css` and `login/login.css` hold rules only. They write no colour,
  font size, weight, radius, shadow, blur, z-index or transition duration of their own: a rule uses a semantic
  token (`--color-primary`, `--font-size-sm`, `--radius-md`) or a palette colour with its own opacity
  (`rgba(var(--rgb-accent), 0.1)`).
- Two corner shapes and one control height. `--radius-box` (12 px: cards, dialogs, text fields, panels) and
  `--radius-full` (buttons, selects, chips, dots); the older `--radius-*` names all point at one of the two.
  `--control-height` (40 px) is the height of every button, select and text field; `.btn-sm` (28 px) is the one
  compact size. `ui-consistency.spec.js` fails on anything else.
- The pages carry no `style` attribute except `display: none` for something that starts hidden. Markup written
  by `static/js/*.js` is the same, except for values computed from data (a bar's width, a grid position).
  One-off looks are classes at the end of `components.css` ("Shared pieces", then utilities such as `.mb-md`
  and `.text-muted`, placed last so they win over a component's own value).
- Canvas code cannot use `var()`, so `charts.js` and `globe.js` read tokens with `Utils.token(name)`
  (chart palette, tooltip, heatmap schemes `--heatmap-<scheme>-rgb`, `--globe-*`). The canvas font is set once from
  `--font-family-base`. "Views over time" is `ChartManager.createTimeSeriesChart`: a Chart.js line chart in the
  sparklines' style. The server's time series skips empty buckets, so `fillTimeSeries` adds them as zeros first.
- A chart card's header is a size container (`container-type: inline-size`). Below 300 px wide its title uses
  `--font-size-base` (the selector is `.card .chart-card__title`, to win over `.card h3`), so three cards to a row on
  a mid-size screen keep "App versions" on one line and their charts start level; the Demo app test checks it.

Checks (expected: 0 each): `grep -cE '#[0-9a-fA-F]{3,8}\b|rgba?\(\s*[0-9]'` on the three rule files, and
`grep -o 'style="[^"]*"' admin.html | grep -vc 'display: none'`. Spacing (padding, margin, gap) uses the
`--spacing-*` tokens wherever a value is on the scale; the few values off the scale (1, 2, 6, 10, 14 px and the
sign-in card's own padding) are still literals, and that is the remaining gap. The setup page's own
`setup/css/wizard.css` passes the colour check too, but its spacing is still written as literal values.

Status colours come in pairs, because a colour bright enough for a fill is too light to read as text on white:
`--color-success`, `--color-danger`, `--color-warning-text` and `--color-info` are for text;
`--color-success-fill`, `--color-danger-fill`, `--color-warning` and the badge and chart colours are for fills,
borders and badges. There are no gradient or glass tokens: surfaces are flat.

The landing site (`landing/`, a separate static site, published at https://experiments.falieris.com/mini-numbers/ by
copying the folder into the falieris.com website's repository after a release) follows the same rule with its own copy of the tokens:
`landing/variables.css` holds every value for both themes, `landing/landing.css` holds rules only, the pages
carry no `style` attribute except data values (`--bar-width`), and `landing.js` reads canvas colours with its
`token()` helper. A token the two share has the same name and value in both (the landing set is smaller and adds a few of its own,
such as `--hero-bg`), so a change of look means editing
`static/css/variables.css` + `themes.css` and `landing/variables.css`. Plus Jakarta Sans (the interface typeface) and Inter (its fallback) are bundled in `landing/assets/fonts/`;
the dashboard screenshots the home page shows are in `landing/assets/screens/` (one per theme). Its icons are a subset of
Remix Icon in `landing/assets/icons/` (`remixicon.css` lists only the icons in use; add a rule there when a page
uses a new one), so the landing pages request nothing from another site. The install commands are defined once, in
`InstallPicker` in `landing.js`, and rendered into any `<div data-install-picker>`; every `.landing-code-block`
gets a copy button from the same script.

### Dashboard re-renders

`admin.js` `capturePristineCharts()` records, at start-up, the original child elements of every element that holds a
chart canvas in `#dashboard-content`. `resetCharts()` runs at the start of every `refreshReport()` (project switch,
period change): it destroys the charts in the dashboard, removes whatever the renderers added to those areas (icon
bar lists, empty states), puts back any original element they removed (the globe lives in the countries area), and
clears legends, "show more" buttons and the peak-time cards. The e2e test "switching projects leaves nothing of the
previous project behind" compares every card after a switch with a fresh load of the same project.

"Show more" never builds a chart again. `renderBarChartWithShowMore` sets the container's new height and calls
`ChartManager.setBarItems()`, which stops any running animation, swaps the rows of the existing Chart.js instance with
`update('none')` and resizes it in the same frame (`barData()` gives `createBarChart` and it the same labels and
colours). `renderIconBarChartWithShowMore` draws every row of an icon list once and hides those after the first
`visibleCount` with `hidden`; the button only flips `hidden` (the container is as tall as its rows on show, by CSS). The
e2e test "Show more and Show less add and remove rows without drawing the chart again" checks that the chart and the
list element survive both taps.

### Dashboard layout

- The header (`.dashboard-header`) wraps: when the title (at least 12rem) and the controls do not fit on one line, the
  controls move under the title and wrap among themselves, so the title is never squeezed to nothing.
- Every page ends in a footer (`footer.page-footer`, the last child of `<main>`): the running version and What's new
  on one side, "Created by Sotiris Falieris | 2026" (linked to falieris.com) and a GitHub link on the other; two
  centred lines on a phone. `#main` is a flex column and the footer has `margin-top: auto`, so on a short page (no
  project chosen) it sits at the bottom of the screen.
- Cards have 16 px padding (`--card-padding`) and 16 px under a title.
- Number cards sit in a `.stat-grid` wrapper around their `.grid` (Overview key and extended metrics, peak times,
  revenue). The wrapper is a size container: all cards in one row when the row is at least 38rem (three cards) or
  52rem (four), otherwise two to a row with a lone last card spanning the row, and one to a row under 20rem. Under
  30rem the cards get less padding, a smaller figure and no icon badge. The comparison line has `margin-top: auto`, so
  the comparisons of a row line up.
- Chart cards have no minimum height and `align-self: start`: each is as tall as what it shows, also next to a taller
  card in the same row, so a short list leaves no empty space under it. A container holding an icon bar list (`:has(> .icon-bar-chart)`, countries
  included; `map.js` sets no height) is as tall as its rows, and `renderBarChartWithShowMore` sizes a Chart.js bar
  list at 36 px a row plus 40 px for the axis, at least 96 px. A title's own margin is dropped inside
  `.chart-card__header`, whose margin is the space under it, and the header wraps its actions under the title in a
  narrow card.
- An icon bar list is a grid with subgrid rows: the name column is as wide as the longest name, up to half the list,
  and every bar starts at the same place. A cut name has the full name as its `title`.
- `renderChartByType` marks the ring view's container `--gauge`; on a phone it is 160 px tall instead of 200.
- A closed dashboard section shows one line of its description (ending in "…") and has a smaller margin below it.
- On a phone (480 px or less) the revenue attribution table (`.revenue-attribution`) hides Transactions and Avg.
  value, and a source may break anywhere.

The e2e tests "fits a laptop screen…" (1024 px) and "on a phone…" (390 px) in `dashboard.spec.js` cover the header,
the number-card rows, closed sections, bar-list names and the empty card; "the page ends in a footer…" the footer, and
"Browsers: one row per browser…" the Bots row and the chart cards' height.

### Lists and empty states

When one card of a pair has data and the other has none (Outbound links and File downloads), `showChartEmpty(chartId,
text)` destroys the empty card's chart, hides its canvas and shows one muted line (`.chart-card__empty`), for example
"No file downloads in this period."; `renderBarChartWithShowMore` removes the line again. When neither has data the
section is hidden, as before.

A container with `role="list"` may hold only `role="listitem"` children, or screen readers report a broken list (axe
`aria-required-children`, critical). Where a list can be loading or empty, its box has no role and the renderer adds
the list around the items only: `SegmentsManager.renderSegments()` puts a `<div role="list">` inside `#segments-list`
when there are segments, and the "No segments yet" note and the first "Loading..." sit outside any list.
`a11y.spec.js` scans the dashboard of a new project without segments in both themes.
`ui-consistency.spec.js` opens every dialog at 1280 x 720 and fails when one scrolls (a list marked `.modal-list` may),
lacks the shared header, title or close button, or holds a click area under 24 px; a new dialog must be added to its
`DIALOGS` list. A close button (`.modal-close`, and a toast's `.toast__close`) holds one `ri-close-line` icon, never the
"×" character, which sits on the text baseline below the middle of the button; the same spec fails when the icon is
more than 1 px off centre.

### Globe

`static/js/globe.js` `GlobeManager` draws the Geographic distribution globe with d3-geo on a 2D canvas sized to the
card × `devicePixelRatio` (a ResizeObserver keeps it in step); `map.js` and `admin.js` only call `init`,
`startPolling`, `stopPolling` and `destroy`. The range selector has two choices: the dashboard's period (the default,
named after it, asked again whenever the report reloads, with its Filter by) and Live (the last 5 minutes, every
5 seconds). An answer without visits empties the globe, and an answer for a range that is no longer chosen is dropped.

- **Scripts and data.** `loadLibrary()` loads d3-array 3.2.5, d3-geo 3.1.2 and topojson-client 3.1.0 from jsDelivr
  (pinned, SRI, in that order: d3-geo's browser build takes d3-array from the same global), then
  `static/data/world/countries-110m.json`. `countries-50m.json` loads the first time the zoom passes 2×. Both are
  world-atlas 2.0.2 (ISC; its `LICENSE` sits next to them), drawn as one land shape and one mesh of inner borders.
  `cities-50m.json` (about 40 KB) loads with the coarse map: Natural Earth 5.1.2's 1,251 populated places at 50m
  (public domain), trimmed to `[name, lng, lat, min_zoom, capital]` and sorted by `min_zoom`. Names are Natural
  Earth's own, which are English but for 18 local spellings, typos and old names swapped by hand (København →
  Copenhagen, Nur-Sultan → Astana, Shenyeng → Shenyang…) and doubled spaces; Natural Earth's `NAME_EN` column isn't
  used, as some of its entries are wrong (Cuttack → "Pochinki"). `country-ids.json` (2.6 KB, from Natural Earth's
  admin-0 countries) maps ISO two-letter codes to the maps' country ids: numeric, or the name where a map has none
  (Kosovo at 110m). Somaliland, Northern Cyprus and Siachen have no code, so they are never shaded.
- **Unfold.** One raw projection blends `geoOrthographicRaw` (alpha 0) into `geoNaturalEarth1Raw` (alpha 1) through
  `d3.geoProjectionMutator`. While it unfolds, the clip circle opens only as far as the blend still runs left to right
  (`clipAngle(alpha)`), so the far side never folds over the near one. Past 90° the view reaches round the back, so
  the preclip chains the circle with `d3.geoClipAntimeridian`, cutting the meridian behind (where the flat map
  splits); without it the outline jumps across the card and only a band of ocean is filled. The unfold eases for 1.2 s
  and turns to face the equator and Greenwich; the button (`#globe-unfold-btn`) toggles, and `#globe-flat-pill` reads
  "Flat-earth mode" while flat. The flat map fits `FLAT_CROP` (58° S to 84° N, all longitudes) instead of the whole
  sphere, so Antarctica and the far north don't take room from the inhabited lands: on a card wider than about 1.9:1
  the map grows, by up to 18% (15% at 1440 px); a narrower card was already filled edge to edge, and there the crop
  only centres the inhabited latitudes. `flatShift` moves the equator down so the crop is centred, blended in with
  alpha; on the flat map you can pan up and down within the crop once it is taller than the card.
- **Markers and labels in screen pixels.** A marker's radius is `3 + √count` (12 px at most) at every zoom, and a
  label is 12 px in the dashboard font with a halo (`--globe-label-halo`). Busiest first, a label tries the right,
  left, top and bottom of its marker and is left out when every side covers a marker, another label or a button over
  the card (range selector, zoom buttons, Unfold, flat-earth tag) or runs off the card, so zooming in makes room.
  Places on the far side of the globe are skipped. In real-time, `update()` compares each place's count with the last
  update (keyed by its rounded coordinates); a place that is new or grew bursts once for 1.5 s (`FLASH_MS`). The first
  answer after `startPolling()` is only the baseline, and nothing flashes with reduced motion.
- **Countries.** `update()` sums visitors per country by ISO code; demo rows made before 1.7.0 carry a country name,
  turned into a code by `Utils.icons._countryToCode`. `drawMap()` fills each country with visitors in
  `--globe-country` at an opacity of `0.2 + 0.8 × √(count / busiest)`, a neutral ink over the land grey (darker in
  light, lighter in dark) so the orange places stay on top.
- **Day and night.** `sunPosition(date)` gives the point where the sun is overhead (the Astronomical Almanac's
  low-precision formulas, well within a degree); `updateSun()` works it out once a minute and makes six circles of 90°
  down to 80° round the opposite point. `drawMap()` lays them over everything in `--globe-night`, each at a sixth of
  its strength, so the night darkens towards its middle and its edge (the twilight) is soft.
- **City lights.** `drawCities()` draws, after the visitor labels, every city whose Natural Earth `min_zoom` (a
  web-map zoom, where the world is 256 × 2^zoom px round) the projection's scale has reached, plus 0.3: about ten of
  the biggest on the whole globe, a few dozen over Europe at 5×. Cities where it is night are lit: a sprite drawn once
  per theme and pixel ratio, a 1.6 px dot in `--globe-city` inside a 7 px glow in `--globe-city-glow` (warm in dark,
  none in light); by day a city is a plain dot in `--globe-city-day`. Visitors come first: a city is left out where
  its dot would touch a marker, a label, a button or a city already drawn. Only capitals are named (11 px,
  `--globe-city-label`), on the right or the left when the name fits on the card.
- **Drawing cost.** The map (ocean, graticule, land, shaded countries, borders, night, rim glow) is drawn on a hidden
  canvas and again only when the view, the data or the minute changes; each frame copies it and adds markers, the
  real-time rings and flashes, labels and city lights (about 1.2 ms when still at 4×, 5.4 ms spinning, 3.5 ms
  dragging, at 1440 px and 2× pixels). The 50m map takes about 25 ms, too slow for every frame, so the 110m map is
  drawn while anything moves and the 50m map once zoomed past 2× and still for 200 ms (`SETTLE_MS`). For the same
  reason, and so the place in view stays put, auto-rotation resumes 3 s after the last touch only at 2× or less.
  `clipExtent` keeps a zoomed map from painting what is off the card. Nothing is drawn while the card is hidden.
- **Interaction and access.** A mouse drag turns the globe (on the flat map it pans sideways and, once taller than the
  card, up and down); pinch, ⌘ or Ctrl + scroll (a trackpad pinch sends Ctrl), the + and − buttons (`#globe-zoom`) and the +
  and − keys zoom 1× to 8×. A plain scroll is left to the page, and `#globe-hint` says for 1.5 s how to zoom. Clicking
  a place flies to it (600 ms, `FLY_MS`) and doubles the zoom; a click on a clump (places within 30 px of the one hit)
  flies to their middle and zooms 2.5 times as far, and the cursor is a hand over places. The canvas is focusable, and the arrow keys
  turn the globe (on the flat map they pan). It is `role="img"` with an `aria-label` listing the ten busiest places
  and the keys. With `prefers-reduced-motion` nothing spins, rings or flashes, and the unfold and flights are instant.
  On a touch screen (`touch-action: pan-x pan-y`) one finger scrolls the page and `#globe-hint` says to use two;
  two fingers turn the globe by their middle and pinch to zoom, and a tap on a place still flies to it.
- **Tests.** `GlobeManager.lastFrame` records what the last frame drew (mode, alpha, zoom, map, markers with their
  coordinates, labels, cities and whether each is lit, the sun, the shaded countries and the flashing places).
  `dashboard.spec.js` checks the backing size against the DPR, that zooming spreads places but keeps marker and label
  sizes, the fine map once still, unfolding and folding back, the ocean halfway through, reduced motion; that cities
  grow in number with the zoom, are named in English, name only capitals and never cover a visitor place or a button;
  that a plain scroll moves the page and Ctrl + scroll, the buttons and the keys zoom and turn; one finger, two
  fingers, a pinch and a tap on a touch screen (CDP touch gestures on a 1024 × 768 touch context); that labels stay on
  the card; click-to-zoom on a place and a clump, on the globe and the flat map; the flat map's crop; country shades
  by pixel; the sun at the solstices and the night by pixel; and real-time flashes. Tests that read pixels fix the
  clock (`page.clock.setFixedTime`) to an hour when the places they read are in daylight. `a11y.spec.js` scans the
  card as a globe and flat in both themes.

### Tracker scroll depth

`tracker.js` `getScrollPercent()` divides the scroll position by the scrollable distance, the page's height
(`max(html.scrollHeight, body.scrollHeight)`) minus `window.innerHeight`, and sends a `scroll` event once per page
for each of 25, 50, 75 and 100% it passes. Before 1.4.1 it subtracted `max(html.clientHeight, body.clientHeight)`;
in a standards-mode page `body.clientHeight` is the whole page, so no depth or every depth was sent at once.
`tracker.spec.js` checks both, with and without body margins.

### Tracker privacy signals

`tracker.js` sends nothing when the browser reports Global Privacy Control (`navigator.globalPrivacyControl`) or Do
Not Track (`navigator.doNotTrack`/`window.doNotTrack`/`navigator.msDoNotTrack` = `"1"` or `"yes"`), unless the snippet
has `data-respect-privacy-signals="false"`. `window.MiniNumbers.track` is then a no-op so site code keeps working.
The check is client-side only; `/collect` does not look at the headers.

### First-run account screen

`/setup` (`setup/wizard.html`, `wizard.js`, `showStep()`) is a welcome that says what comes next, then one screen:
username and password, with
storage, privacy mode, port, allowed origins, development mode, rate limits and the server salt (generated on
load) behind a collapsed "Advanced settings" section. Nothing is prefilled for the username or password.
`useGeneratedPassword()` offers a 20-character password from `crypto.getRandomValues` (no look-alike characters,
no modulo bias) and shows it. Development mode starts switched on only when the page is served over plain HTTP,
and the page says so. When the setup window has passed, a "Setup is closed" screen shows the restart command; validation errors appear under
their own fields, opening the Advanced section if needed. The save endpoint and its guards are unchanged.

### Email reports

Scheduled recurring analytics emails per project (`db/EmailReports.kt`,
`services/EmailService.kt` via Jakarta Mail over SMTP). Schedule is DAILY/WEEKLY/MONTHLY
with a send hour/day evaluated in the report's `timezone` (the dialog sends the admin's
browser zone; unknown ids are rejected); `includeSections` picks the rendered blocks
(`overview`, `pages`, `referrers`, `geo`, `events`); everything from the database is escaped.
The hourly scheduler sends a report when its most recent slot (hour, and day for weekly/monthly)
has not been sent yet, so a slot missed while the server was down or the mail server refused is
sent at the next check, once (slots before the report was created are not owed, and `createdAt` moves to now when its schedule, hour, day or timezone changes or it is switched back on, so an edit never sends a catch-up; `EmailService.isDue`);
a manual test send does not count. The subject's `{period}` is plain words ("last 7 days"). Disabled entirely unless `SMTP_HOST` and `SMTP_FROM` are set —
see Configuration reference above; the dialog then says "Not configured" and a test send answers 400 with the
settings to add. `email-reports.js` is the admin UI modal. `email-reports.spec.js` sends a real test email to
`e2e/mail-catcher.js` and reads its subject, sections and country names.

### Notes on the views chart

`static/js/annotations.js` `AnnotationsManager` loads a project's notes next to the comparison report
(`refreshReport`) and owns the Add note button, its inline form (`#note-form`, today's date filled in) and the list
under the chart (`#chart-notes`); the button, the form and each delete button are `data-admin-only`.
`Dashboard.renderTimeSeries()` draws the chart and the list together, also again after a note is added or deleted.
`ChartManager.createTimeSeriesChart(…, notes)` places each note on the point of its day, or its week on the 30-day
and year views; on the 24-hour view a day's notes sit on the first hour of that day shown. An inline Chart.js
plugin draws a dashed line and a dot in `textSecondary`, read at draw time so a theme switch repaints it, and keeps
what it drew in `chart.$notes` for the tests; the tooltip's `afterBody` adds "Note: …". The list shows the notes of
the days the chart covers (`ChartManager.bucketOf(from)` until today). `annotations.spec.js` covers adding,
tooltip, deleting, the 24-hour view, both themes and a viewer.

### Revenue tracking

Not a separate tracked field — revenue is parsed out of custom event `properties` JSON.
Client usage:

```js
MiniNumbers.track("purchase", { revenue: 29.99, currency: "USD" });
```

`RevenueAnalysisUtils` scans `Events.properties` for `"revenue": <number>` and aggregates
totals, per-event breakdown, and per-traffic-source attribution (UTM campaign → UTM source
→ referrer domain → "Direct", from the session's first pageview). Amounts are grouped by the event's
`currency` (trimmed, upper-cased, at most 8 characters; `USD` when missing or blank) and never added across
currencies. A negative `revenue` is a refund: it is taken off the net revenue and shown as its own figure,
and is not a sale (`transactions`, AOV and conversion count sales only). An amount beyond 1,000,000,000 either
way is ignored. `/collect` stores `properties` as sent and does not look at these fields. `revenue.js` renders
this in the admin UI, one line per currency with `Intl.NumberFormat` (a code it rejects is shown as
`<amount> <CODE>`); the CSV report has one row per currency.

### AI assistant referrals

`utils/AiTrafficUtils.kt` maps a referrer URL's host (subdomains included, `www.` stripped) to an
assistant name from a fixed list. `generateReport` groups page-view referrers once, folds them per
assistant into `ProjectReport.aiReferrals` / `aiReferralVisits`, and reports `referredVisits` (page
views with any referrer) so the dashboard can show the share. Nothing is stored at collect time; the
list lives in code and is extended by editing it. Rendered as the last Overview stat card (the seventh).

### Forgetting, and start-up

Two places make the privacy promise and both take the time as an argument, so tests set the clock
(`ForgettingTest`): `AnalyticsSecurity.generateVisitorHash(ip, userAgent, projectId, now)` puts `now` into a
rotation bucket counted from 1 January 2024 in steps of `HASH_ROTATION_HOURS`, and
`ServiceManager.purgeOldEvents(retentionDays, now)` deletes the events older than the retention period, and the
`bot_hits` rows of those hours (0 keeps all); the retention timer calls it one minute after start and every six hours.

`retryStart()` in `Application.kt` runs `ServiceManager.initialize` up to 10 times, 3 seconds apart, when
`DB_TYPE` is PostgreSQL, because a database that boots alongside the app may not answer yet. SQLite gets one try.

### Privacy posture chip

`admin.js` `setupPrivacyPosture()` fetches `/admin/privacy` and renders the chip and the
`#privacy-modal` dialog (stored / never stored / forgotten after). The wording is derived from the
mode in the dashboard, not from the server, so it must be kept in step with `CollectionRouting`'s
privacy-mode handling when that changes.

The dialog's **Download privacy statement** (`#privacy-download-btn`) saves `privacy-statement-YYYY-MM-DD.md`, built
in the browser by `privacyStatement()` from the same mode, window, retention and lists, plus the running version
(`WhatsNew.version`): a visitor-facing paragraph for a privacy policy, the three lists, what `tracker.js` keeps in
the browser (`mn_sid` and `mn_utm` in session storage, up to 20 unsent events in `mn_queue` in local storage) and
notes for the site owner (privacy signals, custom event properties, apps, not legal advice). The same rule applies:
when collection or the tracker's storage changes, change this text too. `privacy.spec.js` reads the downloaded file
in Standard mode and, with `/admin/privacy` answered by the test, in Strict and Paranoid.

### First steps dialog

Shown once to a signed-in user while there are no projects (`#onboarding-modal` in `admin.html`,
`admin.js` `setupOnboarding()`): four numbered steps (`.step-list`, shared with the setup welcome) and one button that
opens the new-project dialog. Closing it either way sets `mini-numbers-onboarding-dismissed` in localStorage.

### Connect (the tracking code)

`static/js/connect.js` `ConnectGuide.render(container, {key, tab, idPrefix})` draws four tabs: Website (the script
line) and Android, iOS and Flutter (the file to copy from `samples/`, linked on GitHub, and three calls filled in with
`location.origin` and the key). Step 2 of the New project dialog (`#create-connect`, opened on Website or Android
after the **Website / App** choice in step 1) and Settings → Connect (`#settings-connect`, under the Tracking ID and
Rotate key, admins only, drawn again after a key rotation, opened on Android for an app) both use it. The choice in
step 1 is stored as the project's `kind`, and changes the wording and the check on the domain field (`validateDomain`
or `validateAppId`, which accepts an empty value). Tabs inside a tab panel rely on
`.tab-panel .tab-panel.active { visibility: inherit }` to hide with their outer panel. Inside a hidden panel
`.tab-panel:not(.active) *` turns transitions off: buttons and fields have `transition: all`, which would fade the
inherited `visibility` and leave the tab you left drawn over the one you opened for 150–250 ms (`dashboard.spec.js`
checks each switch). Every Settings tab must fit 1280×720 without scrolling (`dashboard.spec.js`), which is why the
guide has no notes under the code.

### What's new (the changelog in the dashboard)

`processResources` copies the root `CHANGELOG.md` to `static/`, so it is served at `/admin-panel/CHANGELOG.md` to
signed-in users only; the build fails if the file is missing, and the Dockerfile copies it next to `src/`
(`.dockerignore` excludes every other `*.md`). `static/js/whats-new.js` `WhatsNew.init({autoOpen})`, called last in
`init()` (after the first-steps dialog has had its turn) with `autoOpen` false for viewers, reads the running version
from `/health` and shows it in the page footer (`#whats-new-btn`). Clicking it opens
`#whats-new-modal`: the releases from the running version down (Unreleased is never shown; every release when the
version is not listed), each with only its highlights: the summary paragraph that opens the release, up to the first
blank line, with `**bold**`, `` `code` `` and links drawn on escaped text. The upgrade steps and the
Added/Changed/Fixed lists are left to the full notes: each version links to its GitHub release
(`/releases/tag/v<version>`), and the footer to the whole changelog. **So every release needs that opening summary**;
one that starts straight with `**Upgrading…**` or a `###` heading shows only its version and date. An integration
test checks that the served changelog has a section for `AppInfo.VERSION`, so a release cannot ship without its
notes.

The last version a browser showed is kept in localStorage (`mini-numbers-seen-version`). A browser without it only
stores the running version. When it differs (an upgrade, or a rollback), the version gets a dot (`#whats-new-dot`,
"(new version)" for screen readers) and, for an admin with no other dialog open, the panel opens by itself. Opening
the panel either way stores the running version and removes the dot. Per browser, not per user.

### Ping test

`static/js/ping-test.js` `PingTest`: **Ping test** in the dashboard header (`#ping-test-btn`, admins only, shown once a
project is selected) opens `#ping-test-modal` and asks `GET /admin/projects/{id}/ping-test` every 3 s for up to 2
minutes (`POLL_MS`, `WAIT_MS`). A page view (a screen view for an app) and a heartbeat each pass when the newest one
arrived within 5 minutes (`RECENT_SECONDS`, the Real-Time window), so a site that is in use passes at once. It stops
when both pass or the time is up; closing the dialog stops it, and an answer for an earlier run is dropped (`run`).
Ages come from the server, so the browser's clock does not matter. For a website the footer links to
`https://<domain>` (the project menu item's `data-domain`) to send a page view, and the dialog warns when this
browser sends Global Privacy Control or Do Not Track, because the tracker then ignores it. When no page view came, it
lists what to check (the snippet and its tracking ID, the script's address on this server, a reload, blockers; for an
app the file's address and key, reaching the server, `screen()`). It only reads what arrived: nothing is fetched
from the site, and the server makes no outgoing request.

### App projects

A project's `kind` (`website` or `app`) changes only the dashboard, never collection. `selectProject()` reads it from
the project menu item (`data-kind`) and calls `applyProjectKind()`, which sets `data-project-kind` on `<html>` and swaps
the wording of every `[data-app-text]` (text) and `[data-app-label]` (aria-label); the website wording is kept in
`data-web-text` / `data-web-label`. CSS hides `[data-web-only]` for an app: the Traffic Sources section, the AI
assistant referrals card, Scroll depth, File downloads, Revenue attribution, the Referrer / UTM / revenue export
sections and Settings → Embeddable widgets. The grids use `auto-fit`, so the cards left in a row widen. Options can't be
hidden by CSS in every browser, so `applyKindToOptions(root)` also disables `option[data-web-only]` (Filter by and the
segment builder's Referrer) and swaps `option[data-app-text]`; the segment builder calls it on each row it adds, and
Export skips a website-only section an app still has ticked. Settings → Project has the Website / App switch, saved
with the name.

One app on Android and iOS uses one project and one tracking ID: collection never looks at the origin, the OS card
splits the platforms, and the browser label carries the platform (`"CornerShop 2.3 · Android"`), since each store
ships a version on its own schedule. The label is shortened in the name so that it fits the 50-character column.

Each sidebar item starts with `.project-menu__kind`, a globe or a phone icon, followed by the name and the domain on one
line each (ending in "…" when too long, so hovering, which makes room for the delete button, never changes the row's
height). The sidebar footer's "Try a demo" group
(`#sidebar-demos`) holds two half-width buttons: **Site** (`#demo-project-btn`) opens or creates the website "Demo
project", and **App** (`#demo-app-btn`, `createOrBrowseDemoProject('app')`) the project named "Demo app" (kind `app`).
`loadProjects()` hides each button once its project exists (the other then fills the row) and the whole group once
both do; `isDemoProject()` accepts both names. For an app, demo data has screens, `"CornerShop 2.x · iOS|Android"`
versions with the matching OS, phones and tablets, outbound links, and no referrer, UTM tags, scroll depth or
downloads. Its goals, funnel and segments use screens, platforms and versions. For both kinds, a quarter of the
non-bounce demo sessions walk the seeded funnel's steps in order (`funnelWalk`), stopping at a random step.

### Last project

`selectProject()` stores the project id in localStorage (`mini-numbers-last-project`); at the end of `init()`,
`reopenLastProject()` selects it again when it is still in the project list. Per browser, not per user.

### Filter by

Filtering happens in the browser: `applyFilter()` narrows one breakdown of the loaded report (`filterData()`), and
the totals stay as they are. After every report load, `refreshReport()` calls `syncFilterToReport()`, which lists the
chosen dimension's values from the new report and keeps the chosen value only if the new report has it; otherwise
the filter is dropped. This covers a dimension picked while the first report was still loading, and a project or
period change.

## Security model

- **Passwords**: BCrypt `$2a$`, cost 12 (`core/Passwords.kt`, password4j); `$2b$`/`$2y$` hashes also accepted.
- **Brute force**: 5 failed logins for a username from one address lock that address out of the account for 15
  minutes (`core/Security.kt`). The lock is per username and address, so a stranger cannot keep the owner out by
  guessing wrong on purpose; the credential rate limit below bounds guessing from many addresses.
- **Request size**: no body over 64 KB is read (`middleware/BodyLimit.kt`): a larger `Content-Length` gets 413 at
  once, a chunked body is cut off at the limit. Applies to every route, setup included.
- **Setup**: the first-run save is open for 30 minutes after a start, so a forgotten fresh server cannot be claimed
  later, and closes for good once a configuration exists (`setup/SetupWindow.kt`, `setupSaveRefusal`). Within that
  window the first visitor can create the account; accepted on 2026-12-17 in exchange for dropping the setup token.
- **Sessions**: cookie `mini_numbers_session`, HttpOnly, `SameSite=Strict`, `Secure` unless `KTOR_DEVELOPMENT`,
  signed with HMAC-SHA256 (`SessionSigner` in `core/Security.kt`, key `sha256("session-signing-key:" + SERVER_SALT)`) so a forged or edited cookie is rejected;
  valid 4 hours from login; role, active flag and the user's `sessions_valid_from` cut-off re-read on every request, so
  logout and a password change end that user's sessions on every device.
- **API tokens**: JWT access tokens (15 min, with `iat`) plus refresh tokens stored hashed and revoked on use
  (`core/JwtService.kt`, `routing/AuthRouting.kt`). An access token issued before the user's `sessions_valid_from`
  is rejected, and logout and password change delete the refresh tokens, so both end API access too (`iat` has
  whole seconds: a token from the same second as the cut-off survives it).
- **Roles**: `admin` and `viewer` (`middleware/RoleGuard.kt`); every write route requires admin. The dashboard hides
  write controls from viewers: `admin.js` `applyRole()` reads `/admin/me` and sets `data-viewer` on `<html>`, and
  `base.css` hides `[data-admin-only]` and `.project-menu__delete` under it.
- **Accounts**: Settings → Account (`static/js/users.js`, `UsersManager`, initialised from `applyRole()`) changes the
  signed-in user's password through `POST /admin/me/password`; admins' **Manage users** drives `/admin/users`. A new
  user's password is generated in the browser (20 characters, the same generator as the first-run setup page), sent once and shown once.
  `core/Security.kt` `setPassword()` hashes the new password, sets `sessions_valid_from` and deletes the user's refresh
  tokens; it backs both that endpoint and the `reset-password` command (`cli/ResetPasswordCommand.kt`, dispatched
  from `main()` before the server starts). The command reads `.env`/environment like the server, opens the same
  database, and takes the password hidden and twice on a terminal or as one line of standard input. `ADMIN_PASSWORD`
  only seeds the first admin while the users table is empty, so editing it later changes nothing.
- **Limits**: per-IP and per-key buckets on `/collect`, `/widget/*`, `/admin/*`, `/api/*`; a stricter fixed
  bucket (20/IP/min, 300/min overall) on the credential endpoints (`middleware/RateLimitGuard.kt`).
- **Headers** (`core/HTTP.kt`): CSP, `X-Frame-Options: DENY`, `nosniff`, Referrer-Policy, HSTS outside
  development mode. CORS is `anyHost()` without credentials; `/admin` and `/api` additionally check
  `ALLOWED_ORIGINS` (`middleware/AdminCorsGuard.kt`).
  Third-party sources are limited to `cdn.jsdelivr.net` (Chart.js, chartjs-chart-matrix, Remixicon, and d3-array,
  d3-geo and topojson-client for the globe, all pinned with SRI); the globe's map data is bundled, not fetched from
  a third party; Plus Jakarta Sans (the interface typeface) and Inter (its fallback) are self-hosted in `assets/fonts/` (both OFL) and declared in `static/css/fonts.css`, which the dashboard, login page and first-run setup page all load.
- **Input**: every `/collect` field is validated and sanitised (`middleware/InputValidator.kt`); the referrer and the
  target URL must be `http(s)` URLs with no whitespace, quotes, angle brackets or backticks, and `properties` must be
  a JSON object. The path accepts exactly what a browser leaves unencoded (ASCII letters, digits and
  `` - . _ ~ ! $ & ' ( ) * + , ; = : @ / ? # % [ ] | ^ ``). Event names and UTM values are free text: anything but
  control or invisible characters (`\p{C}`) and `` < > " ` ``. All SQL goes through Exposed.
- **Output**: anything from the database that lands in dashboard HTML goes through `Utils.escapeHtml`
  (`static/js/utils.js`; escapes `& < > " '`), toasts are set with `textContent`, and row buttons carry `data-*`
  attributes with delegated listeners instead of inline `onclick` built from names.
- **Visitor IP**: used in memory for the hash, GeoIP, rate limiting and the login lockout only; never written
  anywhere, log lines included (a rate-limit warning names the limit, not the address).
- **Tracker**: sends the referrer and the clicked outbound/download address without query string and fragment. The
  referrer goes with the first page view of a page load only, and not when its host is the page's own.
- **CSV export**: text cells starting with `=`, `+`, `-` or `@` get a leading apostrophe (`Utils.export.safe`).

How to report a vulnerability: [SECURITY.md](../SECURITY.md).

## Known implementation gaps

Tracked in one place: the *Known gaps* section of [ROADMAP.md](ROADMAP.md).
