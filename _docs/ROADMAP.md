# Mini Numbers — Roadmap

The one place for what's next: owner actions, milestones, known gaps and feature ideas. What already shipped
is in [CHANGELOG.md](../CHANGELOG.md); earlier audits and plans are in git history. Last updated 2026-12-20.

**Versions:** 1.0.0 (2026-11-22) is the first public release; 1.6.0 (2026-12-20) is the current one and runs on the
owner's server, stats.falieris.com.

**Positioning:** the easiest and most private analytics you can self-host — one program, SQLite built in, every
feature included. Not a race for feature parity with Plausible, Umami or PostHog.

---

## Owner actions (blocking a public launch)

- [ ] **Rotate the credentials** that were committed in `stats.db` (admin password, `SERVER_SALT`, three project
      keys, one of them live on www.poofly.se) on the live instance, then update the Poofly snippet. The repository
      is public, so they are burned; the history purge below does not make them invalid. The admin password: Settings
      → Account → Change password, or `reset-password admin` on the server (see GO-LIVE.md §1).
- [x] **Purge history** (2026-11-03): `stats.db`, `.env`, `server.log` and `test-*.db` stripped from every commit
      with `git filter-repo`, `main` force-pushed. The GeoLite2 file was kept
      on purpose (it is bundled into the JAR; see the next item). The Dependabot branches built on the old history are
      deleted too; the only remaining copies are GitHub's cached pull-request refs (ask support to clear them) and
      clones made before the purge.
- [x] **GeoLite2** (decided 2026-11-03): keep shipping the bundled file under the GeoLite2 EULA, with the MaxMind
      attribution in the README, the docs and the Docker image labels. The bundled copy is from 2026-11-10; replace
      `src/main/resources/geo/geolite2-city.mmdb` with a fresh download before a release when it is older than a
      few months, and update the date in `docs/configuration.md` and `_docs/ARCHITECTURE.md`.
- [x] **GitHub Pages** deploys from the `docs` workflow (also by hand from the Actions tab) since 2026-11-03.
- [x] **GitHub Discussions** enabled (2026-12-11). Nothing links to it yet: the issue templates and the landing
      contact page still point at issues.
- [x] **Private vulnerability reporting** enabled (2026-12-11): the form `SECURITY.md` sends reporters to works.
- [x] **Dependabot alerts and security updates** enabled (2026-12-11). Scheduled version updates stay removed
      (since 2026-12-07, `.github/dependabot.yml` is gone), so only security fixes open pull requests. The last
      version-update pull requests, #30 (Ktor 3.6.2), #31 (PostgreSQL driver 42.7.15) and #32 (Gradle wrapper
      9.9.3), were merged on 2026-12-11.
- [x] **Release the security fixes** of the 2026-11-14 audit: part of 1.0.0 (2026-11-22).
- [x] **Refresh GeoLite2** (2026-11-12): the bundled copy is now the 2026-11-10 build, for the next release.
- [x] **Release 1.0.0** (2026-11-22): the release JAR and the `1.0.0`, `1.0` and `latest` images are published.
- [x] **Release 1.1.0** (2026-11-28): the release JAR and the `1.1.0`, `1.1` and `latest` images are published.
- [x] **Release 1.2.0** (2026-12-17): the release JAR and the `1.2.0`, `1.2` and `latest` images are published.
- [x] **Release 1.3.0** (2026-12-19): the release JAR and the `1.3.0`, `1.3` and `latest` images are published.
- [x] **Release 1.4.0** (2026-12-19): the release JAR and the `1.4.0`, `1.4` and `latest` images are published.
- [x] **Release 1.4.1** (2026-12-19): the release JAR and the `1.4.1`, `1.4` and `latest` images are published.
- [x] **Release 1.5.0** (2026-12-20): the release JAR and the `1.5.0`, `1.5` and `latest` images are published.
- [x] **Release 1.6.0** (2026-12-20): the release JAR and the `1.6.0`, `1.6` and `latest` images are published.
- [x] **Run [GO-LIVE.md](GO-LIVE.md)** on the production server (2026-12-17, with 1.1.0): HTTPS, smoke test, recreated
      containers, nightly backup, firewall and the first real visits. Still to do there: an uptime monitor (GET
      requests; `/health` refuses HEAD).

## Milestones

| | Milestone | Status |
|---|---|---|
| M1 | Installs that work: persistent Docker setup, `PORT`/`TRUST_PROXY`, Caddy HTTPS, release JAR, install guide | Done |
| M2 | Release hardening: the November audit (escaping, delete cascade, sessions, reports, webhooks, time zones) | Done |
| L | Launch: labs switch, first-run setup fixes, chart fixes, GPC/DNT, viewer UI, account and user screens, `reset-password`, smoke test and go-live checklist ([LAUNCH-AUDIT.md](LAUNCH-AUDIT.md)) | Done |
| S | Security audit of 2026-11-14: request size limit, setup token and closed setup after a failed start, lockout per address, tokens ended by sign-out, no addresses in logs, trimmed tracker addresses, crawlers not stored | Released in 1.0.0 |
| 1.0 | First public release: funnels and segments standard, widgets opt-in per project, version reset to 1.0.0 | Released as 1.0.0 (2026-11-22) |
| M3 | Landing page: short plain text, real dashboard screenshots, the dashboard's look, nothing loaded from other sites | Done 2026-11-22 (not deployed anywhere yet) |
| M4 | Public demo: nightly reset at 23:59 UTC; M4a viewer account, M4b sandbox role (goals, funnels, segments only) | Planned |
| M5 | Feature ideas below, one per minor release | Planned |

## Known gaps

**Labs.** Revenue, webhooks, email reports and widgets are complete as of 2026-11-23 (per-currency revenue and
refunds; rolling traffic-spike detection, link-local addresses refused, retries dropped for paused or deleted
webhooks, deliveries trimmed after 30 days; STARTTLS required when switched on, port 465, catch-up of missed
reports, plain subjects) and each has a browser test. They stay off by default until the owner graduates them.
Still open: webhook retries are in memory (a restart drops a waiting retry); editing a report's schedule can send
a catch-up report at once; a webhook host whose DNS answer changes between the check and the call is not caught.

**Funnels and segments** graduated in 1.0.0 (2026-11-22). Since 2026-11-23 both analyses run in the database and
the segment result has its own panel. Goal conversions still read the period's events into memory.

Left open by the audit of 2026-11-14 (its fixes are in the CHANGELOG):

- **Visitor IP on Fly and Render is unverified.** With `TRUST_PROXY` the last `X-Forwarded-For` entry is used; if a
  platform appends its own proxy address after the visitor's, every visitor shares one address (one visitor hash,
  one rate-limit bucket). Check on a real deployment before recommending those platforms.
- A server that cannot reach its database at start stays in the error state until it is restarted
  (no retry), for example when PostgreSQL comes up after the app following a host reboot.
- The crawler filter only knows bots that announce themselves (idea #3 covers the rest).
- The lockout is per username and address, so guessing from many addresses is bounded only by the credential rate
  limit (300 a minute overall) and the password's strength; 2FA is idea #10.

The full audit of 2026-11-02, with reproductions, is in [AUDIT-2026-11.md](AUDIT-2026-11.md). Every critical, high
and medium item in it is fixed. Still open from it:

- Webhook retries are in memory: a restart drops deliveries still waiting for their retry. Durable retries would
  re-read pending rows from `webhook_deliveries` on start (M4 leftover).
- The server computes a **regions** breakdown that the dashboard never shows (the dead chart code was removed);
  add a card next to Countries when the geography section is next designed.
- **`TRACKER_HEARTBEAT_INTERVAL` / `TRACKER_SPA_ENABLED` do nothing**: they're served at `/tracker/config` but the
  tracker never reads it. Either wire them up or remove them (the docs no longer mention them).
- Table and bar-chart rendering is duplicated across `static/js/*.js` (how the escaping gap happened).
- CSP still allows `'unsafe-inline'`; the remaining inline handlers (`admin.html` dialogs, UUID-only row buttons in
  `webhooks.js`/`email-reports.js`, `login.html`) must go before it can be dropped. No OWASP/Trivy scan in CI; Dependabot alerts and security updates only (no scheduled version updates since 2026-12-07).
- Sessions last a flat 4 hours from login; no sliding window.
- Hash rotation and the retention purge read the wall clock directly, so they have no tests.
- Users get no email (no invitation, no reset link): an admin hands a new user their generated password, and a
  forgotten password is reset on the server with `reset-password`. Email needs SMTP, which is still a lab.
- The landing page (`landing/`) shares the dashboard's look, bundles its fonts and icons and has its short text
  since 2026-11-22. Its contact page still sends questions to issues, although GitHub Discussions is enabled since 2026-12-11.

---

## Feature ideas

Ranked by value for the effort, based on the [competitor research](../docs/comparison.html) of 2026-11-02
(the other tools' releases and prices were re-checked on 2026-12-10; the ranking is unchanged).
S/M/L is a rough size. "Who has it" shows it's expected, not that we should copy it.

| # | Idea | Size | Who has it | Why it fits |
|---|------|------|------------|-------------|
| 1 | **Annotations** — mark releases or campaigns on the views chart | S | Umami, Plausible, Rybbit, Matomo | Cheapest visible gap; one small table |
| 2 | **Read-only MCP server** — ask Claude/ChatGPT about your stats, using the existing API | S–M | Umami, Rybbit, OpenPanel, PostHog, Plausible cloud | Now expected; our REST API and OpenAPI file do most of the work |
| 3 | **Bot and AI-crawler filter v2** — data-centre IP ranges, flood detection, AI crawlers counted apart from people, a visible "filtered" count | M | Rybbit, Matomo, Fathom, Plausible | Honest numbers are the product; we only check the user agent today |
| 4 | **Share links** — a read-only dashboard link with an expiry date, for clients or the public | S | Fathom, Plausible | Builds on the widget/key infrastructure |
| 5 | **Slack/Discord-ready webhooks** — send messages in their format | S | — | Users expect it; the old docs claimed it |
| 6 | **Privacy receipt** — a downloadable plain-language statement of what this server stores, for a site's privacy policy or DPIA | S | Nobody | Unique; extends the privacy chip and our core promise |
| 7 | **Importers** — Plausible CSV, Umami, GoatCounter, GA4 | M | Plausible, Matomo, Pirsch, Rybbit | Catches people leaving dormant tools (Vince, Shynet, Ackee) |
| 8 | **Footprint proof** — measured idle memory, a low-memory setting, a Raspberry Pi guide | S | Medama (256 MB), GoatCounter | Answers "the JVM is heavy" before it's asked |
| 9 | **Journeys** — common paths through the site, grouped to sections in Paranoid mode | M | Umami, Rybbit, OpenPanel, Plausible cloud | Standard in 2026, and computable from existing events |
| 10 | **2FA and scoped API keys** | M | Umami, Swetrix, Liwan, Rybbit | Expected for anything exposed to the internet |
| 11 | **Free single sign-on (OIDC)** | M | Liwan (free); others paid | Matches the only lightweight rival that has it |
| 12 | **Web vitals, opt-in** — page speed (LCP, INP, CLS), off in Paranoid mode | M | Umami, PostHog, Swetrix, Cloudflare | Useful, but grows the tracker; keep it opt-in |
| 13 | **User-management screen** | S | Most | Done in 1.0.0: Settings → Account → Manage users |
| 14 | **Retention / cohorts** | L | Umami, Rybbit, OpenPanel, PostHog | Valuable but large, and hard to do well with rotating hashes |
| 15 | **Android and iOS apps** — screen views and events from native apps: a docs section and three sample apps (`samples/`, released in 1.1.0) show posting to `/collect`; next `platform`/`appVersion` fields and app-aware device parsing, then a small SDK per platform (or one Kotlin Multiplatform library) | M–L | Umami (API), PostHog, Aptabase, TelemetryDeck | The samples post by hand and set their own User-Agent to be read as a phone; there is still no SDK and no app fields |

**Out of scope by design:** session replay, click heatmaps and error tracking. They need much more data about
visitors than our privacy promise allows, and the market is splitting between simple privacy tools (us) and
product-analytics suites.
