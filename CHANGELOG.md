# Changelog

All notable changes to Mini Numbers will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.9.0] - 2026-12-28

One row per browser instead of one per version, a Bots row that shows how many bots were turned away, tighter cards,
and the version and What's new in a footer at the bottom of every page.

**Upgrading from 1.8.4**

- Pull the new image (`1.9.0` or `latest`) or replace the JAR, and restart. A new `bot_hits` table is created on
  start; nothing else changes in the database or the settings.
- Headless Chrome now counts as a bot. If your own automated tests visit a tracked site with headless Chrome, give
  them a normal browser User-Agent, or their visits are turned away. Headless Chrome visits stored before the upgrade
  stay, and show under Chrome.

### Added

- A "Bots" row at the end of the Browsers card: how many page views came from bots in the period. Bots are still
  turned away and nothing about them is stored; only how many came each hour is counted (a new `bot_hits` table,
  created on start with no setup needed). The count is deleted with its project and by data retention.

### Changed

- A headless Chrome, the browser that scripts, scrapers and link previews run, now counts as a bot: its visits are
  turned away like a crawler's and show in the Bots row instead of the numbers.
- The Browsers card shows one row per browser: "Chrome 159", "Chrome Mobile 159" and "Chrome 158" are all Chrome, and
  "Mobile Safari 26" is Safari. Filter by a browser covers all its versions. An app's versions stay apart, since they
  are what its list is for.
- Cards have less space inside them, and each chart card is only as tall as what it shows, also next to a taller one
  in the same row.
- The version and What's new moved from the sidebar to a footer at the bottom of every page, with who made Mini
  Numbers and a link to the project on GitHub.

## [1.8.4] - 2026-12-27

A dashboard that uses its space better: no squeezed title or cut names, number cards in even rows, no blank cards,
and close buttons with their icon in the middle.

**Upgrading from 1.8.3**

- Pull the new image (`1.8.4` or `latest`) or replace the JAR, and restart. There are no database or settings
  changes.

### Changed

- The dashboard uses its space better. Cards are as tall as what they show, with less space under their titles. Rows
  of number cards no longer break three above one: they fill one row, or two to a row, also on a phone. Closed
  sections take one line for their description. On a phone the browser, system and device rings are smaller.

### Fixed

- At some widths (around 1024 px) the project name in the dashboard header shrank to nothing and the settings button
  was cut off. The controls now move under the name when both do not fit.
- Bar lists cut names short ("google.com/search", "United Kingdom", "add_to_cart"). The name column is now as wide as
  the longest name, up to half the card, and a name that is still cut shows in full when you point at it.
- When a period had outbound links but no file downloads (or the other way round), the empty card stayed blank. It
  now says so, for example "No file downloads in this period."
- On a phone the revenue attribution table scrolled sideways. It now shows source, revenue and conversion rate.
- On a narrow card the title and its button or toggle (Manage goals, Manage segments) squeezed each other. The
  button now moves under the title.
- The close button of every dialog, and of a message, showed its "×" below the middle of the button. It is now an
  icon, centred.

## [1.8.3] - 2026-12-27

A more compact sidebar: more projects fit, the demos share one row, and rows no longer grow when you hover them.

**Upgrading from 1.8.2**

- Pull the new image (`1.8.3` or `latest`) or replace the JAR, and restart. There are no database or settings
  changes.

### Changed

- The sidebar is more compact, so more projects fit before it scrolls. The logo and the space around it are
  smaller, the project rows are thinner and have no lines between them, and the two demos share one row under
  "Try a demo" as **Site** and **App**.

### Fixed

- Hovering a project in the sidebar could make its row taller: a name that just fitted wrapped onto a second line
  when the delete button appeared. Names and domains now stay on one line and end in "…" when they are too long.

## [1.8.2] - 2026-12-23

The globe shows the period chosen at the top, like the bars beside it, and nothing on the dashboard is made up.

**Upgrading from 1.8.1**

- Pull the new image (`1.8.2` or `latest`) or replace the JAR, and restart. There are no database or settings
  changes.

### Fixed

- Geographic distribution: the globe did not show the period chosen at the top. It had its own ranges (the last 5
  minutes, 1 minute, 1 hour, 1 day), so it never agreed with the country bars beside it. It now shows the chosen
  period and Filter by, the same page views the bars count, and asks again when you change either. **Live** (the
  last 5 minutes, updated every 5 seconds) is the second choice; the 1 minute, 1 hour and 1 day buttons are gone.
- The globe kept its last picture when a range had no visits, so switching range or project could leave old places
  on it. No visits is now an empty globe.
- On a project named Demo project or Demo app, the globe drew ten made-up cities with random numbers whenever it
  had nothing to show. It only shows stored visits now. The live visitor count and the live feed did the same on
  those projects, with an invented number and invented visits; they now say 0 and "No recent activity".

## [1.8.1] - 2026-12-23

Small fixes: messages show on top of dialogs, and an edited email report no longer sends a catch-up report.

**Upgrading from 1.8.0**

- Pull the new image (`1.8.1` or `latest`) or replace the JAR, and restart. There are no database or settings
  changes.

### Fixed

- A message (toast) about something you did in a dialog appeared behind the dialog and its blur. Messages now sit
  on top of dialogs.
- Email reports: changing a report's schedule, hour, day or timezone, or switching a paused report back on, could
  send a catch-up report at once for a time that had already passed. The report now starts counting from the
  edit, as a new report does.
- Setup: the first screen no longer says a name and password are all it needs, now that the privacy mode is
  chosen there too.

## [1.8.0] - 2026-12-22

The privacy mode is a choice you make on the first screen and can change later from the dashboard.

**Upgrading from 1.7.2**

- Pull the new image (`1.8.0` or `latest`) or replace the JAR, and restart. There are no database changes, and
  your privacy mode stays what it was.
- The server now writes the `PRIVACY_MODE` line of its `.env` file when an admin changes the mode. If you set
  `PRIVACY_MODE` as an environment variable instead, nothing changes for you and the control is locked.

### Added

- Settings → Account: an admin can change the privacy mode for the whole server. It applies to every project from
  the next visit on, without a restart; visits already stored keep what they have. When `PRIVACY_MODE` is set as
  an environment variable the control is locked and says so. API: `PUT /admin/privacy`.

### Changed

- Setup: the privacy mode is chosen on the first screen instead of under Advanced settings. Standard, Strict and
  Paranoid sit side by side, and each says what it keeps about a visitor and what that means for the dashboard.

## [1.7.2] - 2026-12-22

Small fixes for app projects and the segments list, a server that waits for its PostgreSQL database at start, and
tests for the privacy promise.

**Upgrading from 1.7.1**

- Pull the new image (`1.7.2` or `latest`) or replace the JAR, and restart. There are no database or settings
  changes.

### Fixed

- An app project's Revenue tracking guide showed the website call `MiniNumbers.track()`; it now shows the
  `purchase` and `refund` calls of the sample apps for Android, iOS and Flutter.
- An app project's Overview now says that phones on one network running the same app version on the same model
  can count as one visitor.
- Tracker: a downloaded file's name was reported percent-encoded (`report%202026.pdf`); it is decoded now
  (`report 2026.pdf`).
- A segment's filters were hard to read in the Manage segments list: a filter chip had the colour of every
  second row and vanished on it, and a long filter broke in the middle over two lines. Grey chips now have an
  outline everywhere, and each filter stays in one piece.
- With PostgreSQL, a server that started before its database answered (after a reboot of both, say) stayed in
  error until someone restarted it. It now tries again every 3 seconds, up to 10 times, before it gives up.

### Tests

- `ForgettingTest` (6 server tests) puts the clock in the test's hands: a visitor's code lasts exactly its period
  (an hour, a day, a week) and never comes back, and events older than the retention period are deleted while
  newer ones stay. Hash rotation and the retention purge had no tests.

## [1.7.1] - 2026-12-22

Reports that work on large sites, dialogs that fit a laptop screen, and a tidier look: two corner shapes and one
control height.

**Upgrading from 1.7.0**

- Pull the new image (`1.7.1` or `latest`) or replace the JAR, and restart. There are no database or settings
  changes.
- Tracked sites get the new tracker on their next page load; nothing to change on them.

### Changed

- The goals, funnels, segments and email reports dialogs fit a laptop screen: the form stays in view and only the
  list under it scrolls. A segment's name and description share a row, its filter is one row, and an email
  report's sections are one row.
- The buttons inside those forms are one size, and every dialog's close button has the same name for screen
  readers.
- Dialogs use the screen's full height minus their margin, so the privacy dialog no longer scrolls on a laptop.
- Corners come in two shapes only: a 12 px box (cards, dialogs, text fields, panels) and fully rounded (buttons,
  selects, chips). The 2, 6, 8, 16, 24 and 28 px corners are gone.
- Every button, select and text field is 40 px tall (they were 32, 34, 36, 40 and 50); small buttons stay 28 px.
- The install guide is shorter: Docker on a VPS first, the less common ways to run it folded away, and a prompt to
  paste into an AI agent that installs Mini Numbers on your server and leaves the account for you to create.
- Goal statistics read the events of both periods once, five columns each, instead of every column twice per
  goal.

### Fixed

- Two admins demoting, deactivating or deleting each other at the same moment could both succeed and leave no
  admin. Such changes now happen one at a time, and the second is refused because that admin has just lost the
  right.
- Click areas under 24 px: small buttons (23 px, now 28), the widgets switch (20 px, now 24), the checkboxes in
  export, email reports and the setup page, and the release links in What's new.
- A dashboard section's header had more space under its title than above it; the click area is now even.
- The New project dialog's close button had no name for screen readers.
- An app project's "App versions" card showed the browser globe icon, and its email report form offered
  Referrers, which an app never sends.
- Reports on a large project ran out of memory: with a million events and 256 MB, the dashboard report, goal
  statistics and revenue failed with an error. Events are now read one row at a time and sessions are added up
  as they pass, so memory no longer grows with the number of events or sessions.
- Tracker: when several tabs of a site came back online together, each could send the same queued events, and one
  tab could erase what another had queued meanwhile. A tab now takes the queue before it sends.

### Tests

- `ui-consistency.spec.js` (19 browser tests) opens every dialog at 1280 x 720 and checks that it fits without
  scrolling, is built like the others, and that click areas on the dashboard, login and setup pages are at least
  24 px and evenly padded. It also fails on a corner that is not one of the two shapes and on a control that is
  not 40 px (or 28 px for a small button).

## [1.7.0] - 2026-12-20

Notes on the views chart, a privacy statement to download, a Filter by that narrows the whole report, and 30 bug
fixes from a read of the whole codebase. Revenue, email reports and widgets are now part of every server, and
webhooks are gone.

**Upgrading from 1.6.0**

- Pull the new image (`1.7.0` or `latest`) or replace the JAR, and restart. The `webhooks` and
  `webhook_deliveries` tables are dropped when the server starts; nothing else in the database changes.
- Two numbers are counted differently, so they will not match what 1.6.0 showed for the same period: Unique
  visitors (now visitors with a page view) can read slightly lower, and Average session duration is now measured
  from a session's first event to its last.
- `LABS`, `TRACKER_HEARTBEAT_INTERVAL` and `TRACKER_SPA_ENABLED` in your settings are ignored and can be removed.
- Tracked sites get the new tracker on their next page load; nothing to change on them.

### Added

- **Notes on the views chart.** Mark a release, a campaign or an outage on the day it happened with Add note on
  Views over time. Each note draws a dashed line on its day (or week), shows in that day's tooltip and is listed
  under the chart. Admins add and delete notes; viewers see them.
- **A privacy statement to download.** The privacy chip's dialog has Download privacy statement: a Markdown file
  with a paragraph for your site's privacy policy, written from this server's privacy mode, visitor-code window and
  retention, followed by what is stored, never stored and forgotten, what the tracking code keeps in the browser,
  and what to check before you paste it.

### Changed

- **Revenue, email reports and widgets for everyone.** They were labs, hidden until switched on with `LABS`; now
  every server has them. The Events section shows revenue per currency and which sources brought it, Settings →
  Project has Manage email reports (sent once `SMTP_HOST` and `SMTP_FROM` are set), and a website can switch on
  embeddable widgets, still off for each project until you do.
- **Countries read by name.** Real visits showed two-letter codes (SE, US) in the Countries card, Filter by, the
  country drill-down, Raw events, globe labels and the email report; they now show the country's name. Demo data
  stores codes too, like real visits (demo data made earlier keeps its names until it is made again).
- **The globe on phones and tablets.** One finger now scrolls the page past the globe, as everywhere else on the
  page, and a short hint says to use two fingers; two fingers turn the globe and pinch to zoom. A tap on a place
  still zooms in on it.
- **Filter by narrows the whole report.** Choosing a country, device, browser (an app's version) or operating
  system now narrows every number and chart of the report: views, visitors, sessions, bounce rate, pages, sources
  and the activity grid. Conversions, revenue, the calendar and Real-Time still show all traffic, and the note says
  so. A referrer still narrows only its own chart, because a referrer is stored on a visit's first page view only.
- **A visitor is someone with a page view.** Unique visitors counted anyone who sent any event; it now counts
  visitors with at least one page view in the period, like the views beside it. The number can read slightly lower.
- **Session length is measured, not estimated.** Average session duration was the number of heartbeats times 30
  seconds, which was wrong for a site with another `data-heartbeat-interval`. It is now the time from a session's
  first event to its last. Expect a different number than before.
- **Widgets say which period they count.** "views this month" was the last 30 days; it now reads "views in the
  last 30 days", and the same for 24 hours, 3, 7 and 365 days.
- **Email reports: "Configured", not "Connected".** The label only ever meant the mail settings are present.

### Removed

- **Webhooks**, with their dialog, API and the `webhooks` and `webhook_deliveries` tables, which are dropped when
  the server starts.
- **The `LABS` setting and `GET /admin/labs`.** Nothing is behind a switch any more; a `LABS` line left in your
  settings is ignored.
- **`TRACKER_HEARTBEAT_INTERVAL`, `TRACKER_SPA_ENABLED` and `GET /tracker/config`.** They never had an effect: the
  tracker takes these options from its script tag (`data-heartbeat-interval`, `data-disable-spa`). If you set them,
  they are now ignored.

### Fixed

- **Reports on large sites use far less memory.** A report loaded every event of its period into memory, several
  times over. It now reads only the columns it needs, a batch at a time, and keeps a small summary per session.
- **The globe counts page views.** It counted every event with a location, heartbeats included.
- **Sparklines count empty days.** The small charts on Total page views and Unique visitors skipped hours, days and
  weeks without visits, as Views over time once did.
- **From nothing to something reads "New"**, where it read "▲ 100.0%" whatever the growth.
- **Revenue sources cannot convert at more than 100%.** A purchase in a visit that began before the period divided
  by a session count that left that visit out. The list also no longer fails on a very large number of buying visits.
- **One typo after a lockout does not lock again.** When a 15-minute lockout ended, the failed-attempt count was
  kept, so the next wrong password locked the account at once.
- **A reactivated user's old session stays ended.** Switching an account off and on again let a session from
  before work once more.
- **Paged lists answer.** `?page=&limit=` on the projects, goals, funnels and segments lists failed with a server
  error on every request; they now answer `{data, total, page, limit, totalPages}`, and a `limit` of 0 or a negative
  `page` is corrected instead of failing.
- **Editing a goal is checked like creating one.** An edit could set a blank name or an unknown type.
- **The tracker keeps page views while offline.** Heartbeats filled the 20-event offline queue, so later page
  views were dropped. Heartbeats are no longer queued.
- **A tab opened in the background sends no heartbeats** until it is shown.
- **The Real-Time demo toggle stays on.** The simulated feed was replaced by the real one within 5 seconds.
- **A failed load of goals or funnels says so**, where it read "no goals yet".
- **Setup works better with a screen reader.** Every field has a name, field errors are announced, and the error
  dialog takes the focus, closes with Escape and gives the focus back.
- **A segment's views count page views.** A segment's Views and its top pages counted every event, including the
  heartbeat each open page sends every 30 seconds, scrolls, clicks and custom events, so they read too high. They
  now count page views (screen views for apps); the number of matching events is unchanged.
- **The Real-Time feed shows what people do.** It listed every event, so one open tab filled it with the same page
  every 30 seconds. It now shows page views and custom events, each event with its name and the page it happened on.
- **Card titles in narrow cards.** Three to a row on a mid-size screen, an app's "App versions" wrapped to two
  lines and pushed its chart below its neighbours'. Titles in narrow cards are now a size smaller, so the charts
  start level.
- **Reports show what the server has now.** The dashboard kept each report for 5 minutes in the browser, so Refresh
  and a change of period could show old numbers. It now asks the server every time.
- **A slow report no longer replaces a newer one.** Changing project or period quickly could let the earlier,
  slower answer land last and stay on screen under the wrong heading. When a report fails, the previous project's
  numbers no longer stay behind, and export has nothing stale to export.
- **Settings can no longer rename a project to "Loading...".** When the project list failed to load, Save sent the
  placeholder as the new name.
- **Shares add up to the whole.** Browsers, operating systems, devices, referrers, countries and custom events
  listed the top 10 and showed them as 100%. What the top 10 leave out is now one "Other" row.
- **The activity grid stays inside the period.** A report for an earlier period, such as the previous period in a
  comparison, counted every page view since that period began in its grid and peak times.
- **The activity grid's rows are weekdays.** They read like single dates ("Fri Dec 11") while each adds up every
  Friday in the period.
- **The X icon only for X.** chatgpt.com, dropbox.com and other names that contain "t.co" or "x.com" got it too.
- **A project without visits shows an empty calendar**, not the previous project's, and its Peak day and Peak hour
  read "-" where they kept a loading placeholder.
- **Charts follow the theme.** After switching between light and dark, the activity grid, gauges and sparklines kept
  the old theme's colours until the next report.
- **Setup errors always show.** A problem with a PostgreSQL field, the port or a rate limit was marked on the field
  with no message; the message now appears.
- **Setup's storage and privacy cards work with the keyboard.** Tab reaches them and the arrow keys choose.
- **Setup no longer offers a storage choice Docker would ignore.** With Docker Compose the storage is set in the
  compose file and wins over the setup page, so choosing PostgreSQL there silently stayed on SQLite. The page now
  says which storage the server's settings fix.
- **The setup page has its card again.** Since 1.2.0 the welcome and Create your account screens had lost the
  card's background and border, and the fields their own background, because the page still used style names an
  earlier clean-up had removed. It looks as intended again, in light and dark.

## [1.6.0] - 2026-12-20

City lights, day and night, and countries shaded by visitors on the globe and the flat map. Also, scrolling the
page no longer zooms the globe, a click on a place zooms in on it, and the flat map is bigger.

**Upgrading from 1.5.0**

- Pull the new image (`1.6.0` or `latest`) or replace the JAR, and restart. Nothing else changes: no database or
  settings changes, and tracked sites keep the same tracker.

### Added

- **City lights on the globe.** Cities now show on the globe and the flat map: about ten of the biggest on the
  whole globe, and more as you zoom in. Where it is night they light up, with a warm glow in dark theme. Capitals are
  named, in English. Cities never cover your visitors' places, their labels, or the buttons on the card. The cities
  come from Natural Earth (public domain) and ship with Mini Numbers, so nothing is fetched from elsewhere.
- **Day and night.** The globe and the flat map shade the half of the world where it is night right now, with a
  soft edge of twilight.
- **Countries shaded by visitors.** Countries with visitors are shaded on the globe and the flat map, stronger for
  busier ones, in a neutral grey so your places stay the brightest thing on the map.
- **Click a place to zoom in.** Click a place to fly to it and zoom in; click a clump of places to zoom in on the
  middle of them.
- **Zoom buttons and keys.** + and − buttons on the card zoom in and out. With the globe focused, the arrow keys
  turn it and + and − zoom.
- **New visits flash.** In Real-time, a place that gets a new visit flashes once.

### Changed

- **Scrolling the page no longer zooms the globe.** A plain scroll over the globe now scrolls the dashboard; hold ⌘
  (Ctrl on Windows and Linux) while scrolling, pinch, or use the new buttons to zoom. A short hint says so.
- **A bigger flat map.** The flat map leaves out Antarctica and the far north, so on a wide screen the lands with
  visitors fill more of the card.

### Fixed

- **Labels at the card's edge.** A place's label no longer runs off the top or bottom of the card when zoomed in;
  it moves to another side of its place or waits until there is room.

## [1.5.0] - 2026-12-20

A sharp globe that unfolds into a flat map, an overview that is easier to read at a glance, and a much shorter
What's new. Also, Show more adds rows without drawing the chart again.

**Upgrading from 1.4.1**

- Pull the new image (`1.5.0` or `latest`) or replace the JAR, and restart. Nothing else changes: no database or
  settings changes, and tracked sites keep the same tracker.

### Changed

- **"Views over time" is a line chart** in the style of the stat cards' sparklines: a smooth line with a soft fill,
  faint gridlines and a tooltip with the full date. It shows every hour, day or week of the period, the empty ones
  as zero, where the dot-matrix chart left them out, and its dates no longer end in "12 AM".
- **The date range above the dashboard is larger**, says which period it shows ("Showing the last 7 days") and,
  under it, which period the cards compare against.
- **The change from the previous period** on the stat cards is in smaller type.
- **The privacy dialog is wider**, so its lists fit without scrolling on a laptop screen.
- **Notifications are tinted cards.** Each type (success, error, warning, information) colours the whole card, its
  border and an icon, in place of a coloured stripe on its left edge.
- **Hovering a project in the sidebar** lightens the row and brightens its icon; the coloured stripe and the small
  shift to the right are gone.
- **Real-Time rows** start with a small green dot in place of a green stripe.
- **A sharp new globe that unfolds.** The globe under Geographic distribution is drawn as a map at your screen's
  full resolution, so it stays sharp when you zoom in, and place names and markers keep their size at every zoom
  instead of growing with it. Zoomed in, coastlines and borders get more detail, and the globe stops turning so the
  place you are looking at stays put. **Unfold** turns it into a flat map of the world and back. It no longer needs
  WebGL, and starts with under 200 KB where the old globe loaded a 1.8 MB library and a photo of the Earth.
- **What's new is short.** Each release shows only the summary it opens with; the full notes are one click away on
  GitHub.

### Fixed

- **Show more and Show less** add and remove rows below the ones on screen. They used to draw the whole chart again,
  so every bar grew in once more.
- **A long one-word project name** in the sidebar ends in "…" instead of running under the delete button on hover.
  At rest a name now has the whole row, since the delete button only takes room while it shows.

## [1.4.1] - 2026-12-19

Two fixes: scroll depth is measured correctly on websites, and the User segments card no longer confuses screen
readers on a project without segments.

**Upgrading from 1.4.0**

- Pull the new image (`1.4.1` or `latest`) or replace the JAR, and restart. Nothing else changes. Tracked sites get
  the new tracker without changing their snippet.

### Fixed

- **Scroll depth** was wrong on almost every website. The tracker measured the page against the height of its body
  instead of the browser window, so a page either sent 25, 50, 75 and 100% at the first scroll or never sent any.
  Each depth is now sent when the visitor actually reaches it. Scroll depth recorded before this fix can't be
  trusted; it starts counting correctly once the new tracker is served.
- Screen readers no longer report a broken list in the User segments card of a project without segments: the
  "No segments yet" note was placed inside the list.

## [1.4.0] - 2026-12-19

The changelog inside the dashboard, a Ping test that checks a project's tracker on the spot, and a fix for the
Settings tabs.

**Upgrading from 1.3.0**

- Pull the new image (`1.4.0` or `latest`) or replace the JAR, and restart. `docker-compose.yml` is unchanged and the
  database is not changed.

### Added

- **What's new.** The sidebar shows the version you run; clicking it opens what changed in that version and the
  ones before, newest first, with a link to each release on GitHub. After an upgrade a dot appears next to the
  version until you open it, and for an admin it opens by itself once. Each browser remembers what it has shown.
- **Ping test.** A button in the dashboard header checks that a project's tracker works: it watches for a page view
  (a screen view for an app) and a heartbeat for up to two minutes, and passes at once if the site was visited in
  the last five minutes. For a website it can open the site for you. When nothing arrives, it lists what to check,
  and it warns when your own browser asks not to be tracked, since the tracker then ignores your visits.

### Changed

- The changelog moved from `_docs/CHANGELOG.md` to `CHANGELOG.md` at the root of the repository.

### Fixed

- Switching tabs in Settings no longer leaves the buttons and fields of the tab you left on screen for a moment, over
  the tab you opened.

## [1.3.0] - 2026-12-19

Apps as well as websites: one tracking ID for an app on Android and iOS, a dashboard that speaks in screens and app
versions, and a demo app. Also fixes to referrer counts, the country drill-down and Filter by.

**Upgrading from 1.2.0**

- Pull the new image (`1.3.0` or `latest`) or replace the JAR, and restart. `docker-compose.yml` is unchanged.
- The projects table gains a `kind` column the first time the new version starts. It is added on its own, and every
  existing project becomes a website. Nothing to do.

### Added

- The dashboard opens on the project you looked at last in this browser, in place of an empty page. A project that
  has since been deleted is skipped.
- **New project** asks whether you are tracking a **Website** or an **App**. For an app the domain becomes an
  optional bundle ID or package name, and the tracking code that follows opens on Android, with tabs for iOS and
  Flutter: the file to copy from the sample apps and three lines with your server's address and key filled in.
- **Settings → Connect** shows the tracking code again, for a website and for each app platform. Before, it was shown
  only once, when the project was created.
- **App projects.** A project created as an app, or switched to one in Settings → Project, gets a dashboard that says
  screens (Total screen views, Top screens, First and Last screens), titles the Browsers card **App versions**, and
  leaves out what an app never sends: Traffic Sources, AI assistant referrals, scroll depth, file downloads and
  embeddable widgets. Real-Time, Filter by, goals, segments, the raw events and the export speak of screens and app
  versions too, and an app's revenue leaves out attribution by referrer and campaign, and filtering by referrer.
- **One app on Android and iOS** is one project with one tracking ID: the OS card shows the two platforms side by side,
  and the App versions card each platform's versions.
- **Demo app.** Next to Demo project, a Demo app button creates a sample app with app data: screens, versions such as
  "CornerShop 2.4 · iOS", iOS and Android on phones and tablets, and goals, a funnel and segments of its own. Generate
  demo data on an app project now makes app data.
- The sidebar marks each project with a globe (website) or a phone (app).

### Changed

- **Tracking ID** and **Rotate key** moved from Settings → Project to Settings → Connect, next to the tracking code.
- "What happens next" and the New project dialog say "website or app" in place of "website".
- Long lines in the tracking code wrap at spaces, and break inside a key or address only when they must.
- Traffic from an app shows the app's name, version and platform in the Browsers card ("CornerShop 2.3 · iOS"),
  taken from its User-Agent, in place of a browser guessed from the system part ("Android 14", "Mobile Safari"), with
  the Android or Apple icon. Events recorded before keep what they had.
- The sample apps send their own name and version (Android `versionName`, iOS Marketing Version) in place of a fixed
  `MiniNumbersSample/1.0`, so an app built from them shows its real versions, and on a tablet they say so, so the
  Devices card counts a tablet.
- The legends under the Browsers, OS and Devices gauges show whole names (they were cut at about 13 characters), and
  shorten a name only when it is wider than the card; hovering shows it in full.

### Fixed

- **Filter by** showed no values when a dimension was picked while the dashboard was still loading, and after a
  change of project or period it kept listing the previous numbers, with a chosen value no longer applied to the
  charts. The values now follow each new report, and a chosen value stays applied as long as the report has it.
- Clicking a country showed regions from the 10 most recent page views only, so most countries listed few regions
  or none (one with 35 page views could show an empty list). The regions now count every page view of that country
  in the chosen period, by region, or by city where no region was recorded.
- Referrers, custom events, countries and regions: a row's percentage changed when "Show more" was clicked, because
  it was counted against the rows on screen. It is now the row's share of the whole list, and the bars keep their
  length.
- Time patterns: the hourly heatmap showed no hours under it and no days beside it.
- Page views on addresses containing `@ ~ ( ) , : ;` or `'` (such as `/@alice` or `/wiki/Foo_(bar)`) were refused
  and lost, and so were events and campaign tags with letters outside English, `:`, `/` or `€` (`checkout:done`,
  `spring/sale`, `vår`). Paths now accept every character a browser sends unencoded; event names and campaign tags
  accept any text except control characters and `` < > " ` ``.
- Referrers were counted too often. A single-page site sent the visitor's landing referrer again with every page
  they opened in it, so one visit from a search engine counted as one referral per page; a site with ordinary links
  listed its own pages as referrers. The tracker now sends the referrer once per page load, with the first page view,
  and leaves it out when it is the site itself. Visits already recorded keep their counts.
- The demo funnel showed sessions at its first step only, because no demo visit followed its steps in order. Some
  demo visits now walk it, dropping off along the way, down to a purchase.
- Geographic, Referrers, Browsers and the other lists showed an "Unknown" row counting 0 for visits without a
  location or referrer. It is left out; with no location at all, Geographic says so.

## [1.2.0] - 2026-12-17

A friendlier first run without a setup token, a health check that tells the truth, and dependency updates.

**Upgrading from 1.1.0**

- No database changes. Pull the new image (`1.2.0` or `latest`) or replace the JAR, and restart.
- With Docker Compose, download `docker-compose.yml` again to get the corrected health check.
- `SETUP_TOKEN` no longer does anything; remove it if you set it. An install that already has an account never sees
  the setup again.

### Added

- The first visit to a new install opens with a welcome: what Mini Numbers is, the three things that are about to
  happen, and a **Get started** button.

### Changed

- **The setup token is gone.** Creating the first account takes only a username and a password. In its place the
  setup closes 30 minutes after the server starts, so a forgotten server can't be claimed later; a restart opens it
  again, and the page shows the command. `SETUP_TOKEN` no longer does anything. Installs that are already set up are
  not affected.
- The dialog for a new install without projects lists its steps with numbers, where the empty circles looked like
  boxes to tick, and has one button that starts the first step. It had two, "Skip for now" and "Got it!", that did the
  same thing.
- New project dialog: the first button reads **Next**, the steps are labelled "Step 1 of 2" and "Step 2 of 2", and
  the second step no longer offers a Cancel that cancelled nothing.
- Housekeeping: 24 unused illustration images and their source files are no longer shipped in the app (about
  1.8 MB), styles left over from the old setup wizard and an unused chart function are removed, and the Docker
  image no longer creates an unused `/app/backups` folder.
- Seven dependency updates: Exposed, Logback, GeoIP2, the Gradle wrapper and three GitHub Actions.
- Three more dependency updates: Ktor 3.6.2, the PostgreSQL driver 42.7.15 and the Gradle wrapper 9.9.3.
- Embeddable widgets and email reports (labs) use the dashboard's graphite and coral colours in place of the old
  indigo. The email header is a flat dark band, not a gradient. In the top-pages widget only the leading page's bar
  is coloured. A sparkline with its own `data-color` keeps it.
- Revenue (lab) follows the dashboard's conventions: the change from the previous period reads "▲ 20.0% vs previous
  period" on its own line, the revenue-by-event bars are the same thin bars as the other ranked lists with only the
  leader coloured, and labels are in sentence case ("Avg. order value", "Revenue / visitor").
- Landing page: all 30 dashboard screenshots retaken from the current dashboard with demo data, light and dark.
- Comparison page: the other tools' releases re-checked on 10 December 2026 (Umami 3.5, Matomo 6.0, Rybbit 2.10,
  Liwan 1.9, Plausible's official MCP server for its cloud), a new error-tracking row, and the mobile-apps row
  filled in. A new "What it costs" table lists each tool's hosted entry price, free tier and self-hosting terms.
- Landing page: the top bar and the GitHub card are solid, like the dashboard's surfaces, in place of the frosted
  blur; the smallest corner radius and two text spacings now match the dashboard.
- Design tokens tidied, with no change to how the dashboard looks: the flat `--gradient-*` and `--glass-*` tokens
  are gone (rules use the colour tokens), 28 tokens nothing used are removed, and spacing on the scale uses the
  `--spacing-*` tokens. The default heatmap colour is now called `ember` in the saved preferences; a browser that
  saved it as `blue` keeps its choice.

### Fixed

- Setup screen: the "?" icons only worked as a slow hover tip and not at all on a phone. Their texts are now shown
  under the fields.
- Docker showed the container as `unhealthy` while it was working: the health check sent a `HEAD` request, which
  `/health` refuses. It now fetches the page. Installs with Docker Compose get the fix by downloading
  `docker-compose.yml` again.
- Warning text (the filter warning and `.text-warning`) was a light amber that was hard to read on white in the
  light theme; it now uses the darker warning text colour.
- In the dark theme the sidebar's "New project" button had near-white text on the coral button, too faint to
  read comfortably; it now has the dark text of every other primary button.
- The webhook URL field was a third of the width of its column; it now fills it like the other fields.
- Docs: the dashboard guide said countries and cities are shown on a map; they are shown as a chart or on a
  globe. The roadmap's Dependabot and comparison notes are brought up to date.
- Install guide: the smoke test signs in as `admin` unless `ADMIN_USER` is set; the guide now says so, since the
  first-run screen no longer presets that name.
- API reference (`openapi.yaml`): the widget responses, the paged project list, the labs list, the email report
  fields, the session cookie name, the raw-event fields and the demo-data limits now match what the server sends.
  The docs say "setup screen" for the first-run page, and the install guide notes that Railway, Render and Fly.io
  have not been tried on the platforms themselves.

## [1.1.0] - 2026-11-28

A new look, a one-screen first run, the four labs completed, and sample apps for Android, iOS and Flutter.

**Upgrading from 1.0.0**

- No database changes. Pull the new image (`1.1.0` or `latest`) or replace the JAR, and restart.
- **`/metrics` is no longer public.** A monitoring tool needs `Authorization: Bearer <token>`; set
  `METRICS_TOKEN`. A signed-in admin can still open it.
- **Email reports with `SMTP_STARTTLS=true`** now fail against a mail server that does not offer STARTTLS,
  instead of sending the login unencrypted. Port 465 works now.
- **The revenue API changed shape** (revenue is a lab): it returns `currencies`, one entry per currency.
- **Traffic-spike webhooks** follow a new rule and stay quiet for the first 70 minutes after a start.
- On SQLite, case-insensitive segment matching of non-ASCII letters (å and Å) no longer matches.
- An install that is already configured never sees the new account screen; nothing changes for its users.

### Added

- Browser tests for the first ten minutes of a new install: the wizard through to the first project, signed-out
  pages refused, no self sign-up, deactivated and removed users, several projects with their own keys, and
  preferences that are saved and applied (40 browser tests).
- **Sample apps for Android, iOS and Flutter** in `samples/`: the same small shop app three times, in each
  platform's own toolkit and in the dashboard's look. Each shows screen views, custom events, purchases and
  refunds, outbound links, a heartbeat and an opt-out, with the tracking in one file you can copy.
  `docs/developers.md` has a new section on tracking from an app.
- **Refunds in the revenue lab**: an event with a negative `revenue` is a refund. It is taken off the net revenue
  and shown as its own figure. Amounts above 1,000,000,000 are ignored.
- **`METRICS_TOKEN`**: a monitoring tool can read `/metrics` with `Authorization: Bearer <token>`.
- **Email reports on port 465** connect with TLS from the start.
- **Email reports catch up**: a report whose hour passed while the server was down, or while the mail server
  refused it, is sent at the next hourly check.
- Browser tests for the revenue card, the webhooks dialog and the email reports dialog.

### Changed

- **The first visit is one screen: Create your account.** It asks for a username, a password and the setup
  token, and nothing else. The username is no longer preset to `admin`, a Generate button offers a strong
  password, and the screen shows the command that prints the setup token. Storage, privacy mode, port, allowed
  origins and limits keep their defaults behind "Advanced settings". This replaces the six-step wizard and its
  Quick Setup button; the setup token and everything the server checks are unchanged.
- **Docs brought up to date.** The README, install guide, settings paths (Settings → Project, Preferences,
  Export, Account), first-run steps for Railway, Render and Fly.io, backup and restore commands that work whatever
  the folder is called, `.env.example` options, test counts, and the comparison page (1.0.0, a sample-apps row,
  the current colours, no Google Fonts request). The README screenshots are retaken on a clean database.
- **Settings are four tabs: Project, Preferences, Export and Account.** Each tab fits the dialog without
  scrolling (checked at 1280 by 720 with every lab on), and the dialog keeps one height as the tab changes.
  Webhooks and email reports sit on the Project tab. Save shows only on the tabs that have something to save.
- **Revenue is shown per currency.** Amounts in different currencies are no longer added together, and each is
  shown with its own symbol; a missing currency counts as USD. The revenue API returns `currencies` (one entry
  per currency) instead of single totals, revenue by event and by source has one row per currency, and the CSV
  report has one row per currency. This changes the revenue API's shape (revenue is a lab).
- **Traffic-spike webhooks** compare the last 10 minutes of page views with the average of the previous hour. A
  spike needs at least 20 page views and more than twice that average, fires at most once every 10 minutes, and
  stays quiet for the first 70 minutes after the server starts. Only page views count.
- **Webhook delivery history** older than 30 days is deleted by the cleanup job, which now always runs.
- **`/metrics` needs a signed-in admin or the metrics token**; it was public before.
- **Email reports require STARTTLS when `SMTP_STARTTLS=true`**: a mail server that does not offer it now makes
  the send fail instead of receiving the login unencrypted. The subject says "last 7 days" instead of "7d".
- **Funnel and segment analysis run in the database** instead of reading every event of the period into memory.
  On SQLite, case-insensitive matching of non-ASCII letters (such as å and Å) no longer matches.
- **Landing site, third pass.** Every page ends with the full footer, which now shows the real logo, and starts
  with the same top bar: version badge, then Features, How it works, Setup guide and Contact. The install
  commands live in one picker (`landing.js`) shown on the home page, the setup guide and "How it works"; every
  code panel is the same component with a copy button, and long lines wrap instead of scrolling sideways. The
  privacy section reads top to bottom: the four promises, then how a visitor is counted beside the three modes.
  The revenue snippet sits with the revenue features instead of floating under them. "What's inside" is a plain
  list instead of pills. The comparison table is grouped, leads with what sets Mini Numbers apart, and has
  rows for Android, iOS and Flutter apps that link to the sample apps. The terms page covers labs, third-party parts and the
  coming app support. The privacy-modes and settings tables no longer push a phone screen sideways.
- **The landing page's hero screenshot follows the light/dark switch**, like every other screenshot there.
- **The landing page holds still.** The hero heading is plain text instead of a gradient, a highlighted word in a
  section heading is the plain accent colour, and the hero screenshot, the trust badges and the scroll arrow no
  longer bob up and down. The digits behind the hero are drawn once instead of drifting. The test count says 450.
- **The landing page shows more of the product.** Two new feature tabs, "Pages & sources" (top, entry and exit
  pages, referrers, campaigns) and "Teams & sites" (several sites, admins and viewers, the demo project), each
  with real screenshots. The Charts tab now shows the activity calendar and the heatmap it talks about, and the
  privacy section mentions the chip that says what a server stores.
- **The landing site speaks plainly.** Every page is rewritten: shorter, casual, and open about the tool being
  built by one human with an AI. The setup guide and the home page's install tabs now give the real install
  commands (the compose file and domain on a server, one `docker run` on your own computer, or the release
  JAR), and the privacy policy and terms are in plain words with the MIT licence as the formal version.
- **The landing site makes no third-party requests.** Its icons (Remix Icon 4.6.0, Apache 2.0) are bundled, as
  its fonts already were. Only the 45 icons the pages use are listed in its stylesheet.
- **The landing site can be hosted anywhere by itself**: every path is relative, so it works at a domain's root,
  in a sub-folder or opened from disk, and it needs nothing from the app (`landing/README.md`).
- **One menu on every landing page**, with a light/dark switch that is remembered, instead of a lone "Back to
  home" button on the sub-pages.
- **Landing site, second pass.** The revenue section shows a real screenshot of the dashboard instead of a
  drawn mock-up; step numbers, metric icons and the comparison table's highlighted column use the same tinted
  style as the dashboard; all buttons are pills. About 300 lines of unused styles are removed.
- **Browsers, operating systems and devices are gauges**: the shares as rounded segments of an open arc, the
  total in its opening, and a centred legend with each item's icon and percentage. They replace the doughnuts;
  the bar and radar views of those cards are unchanged.
- **A tidier top bar.** Raw events and the time range are pills, the theme switch and Settings are round icon
  buttons of the same height (the theme switch shows the current theme's icon instead of a sliding knob), and
  the date range and filter sit under it as a plain row instead of a boxed bar. On a phone the controls wrap
  under the project name, which no longer sits under the menu button.
- **A new typeface, Plus Jakarta Sans**, across the dashboard, login page, setup wizard and landing site, bundled
  with the app (SIL Open Font License) so no page calls a font service. Chart labels and tooltips use it too.
- **"Views over time" is a dot-matrix chart**: one column of dots per day or hour, the tallest in the accent
  with a dashed guide to the axis; hovering a column moves the accent and shows its value.
- **The landing page shows real screenshots of the dashboard** in its hero and in each of the seven feature
  tabs, in the light or dark version to match the page's theme. They replace hand-drawn mock-ups and seven
  illustrations that were missing from the site.
- **The landing pages share the dashboard's new look.** Same graphite surfaces and coral accent in both themes,
  a dark hero in place of the amber band, pill buttons, and the bundled Inter typeface. Their colours and sizes
  now come from one file (`landing/variables.css`) and the pages carry no inline styles. The text is unchanged.
- **A new look for the dashboard, login page and setup wizard.** Neutral graphite surfaces in place of the
  brown-tinted ones, one coral accent in place of amber mixed with indigo, flat cards with hairline borders and
  rounder corners, pill-shaped buttons, sentence-case labels, and numbers in the text colour with a small tinted
  icon badge per card. Sections sit directly on the page instead of being a card around cards. Bars are grey
  with only the leading one in the accent, badges are tinted pills, and checkboxes take the accent. The
  dashboard now loads the bundled Inter typeface, as the login page and wizard already did. Both themes are
  redone and pass the WCAG AA contrast checks. The default heatmap colour is now the accent ("Ember"); green,
  purple and orange are unchanged.
- **The dashboard, login page and setup wizard take every colour, size and shadow from one place**
  (`css/variables.css`, with `css/themes.css` for the dark theme), instead of values scattered over the
  stylesheets, the pages and the scripts. Nothing is meant to look different. A few sizes moved by less than a
  pixel onto the common scale (13.6px and 14.4px text is now 14px, 12.8px is 13px, 17.6px is 18px), and all code
  and keys use the same monospace font.

### Fixed

- Sample apps: the three now send byte-for-byte equivalent requests (whole-number revenue as `12`, not `12.0`;
  properties keys sorted; a content length in Flutter), log failures the same way, use the same timeouts and
  the same spacing and type sizes, and the iOS app returns to the product list when Shop is tapped again.
- Under a stat card's number, "vs previous period (… previously)" broke into three cramped columns on narrow
  cards; a part that does not fit now moves to the next line whole.
- Install guide: Option 5 now says Ubuntu 24.04 (Caddy and Java 21 are not in 22.04's package lists), `TZ` is
  described as a real environment variable (it is not read from `.env`), the setup token is mentioned where the
  wizard needs it, and references to versions before 1.0.0 are gone.
- The setup wizard's hint for allowed origins said they control which sites may send data; they only limit which
  sites may call the admin API from a browser.
- A segment's result is shown in a panel under the segment cards (views, unique visitors, bounce rate, top
  pages, Re-run and Close) instead of a short-lived toast.
- A webhook retry that was still waiting no longer goes out after the webhook is paused or deleted.
- Webhook addresses in the link-local range (169.254.0.0/16, fe80::/10) are refused when saved and before each
  delivery. Localhost and private networks are still allowed.
- The webhook dialog no longer says that 4xx responses are not retried, and gives the real retry timing.
- **The activity calendar put days in the wrong squares.** Days ran across the rows instead of down the weeks,
  so the Mon/Wed/Fri labels did not match and some squares sat in the label column. Each day now has its own
  week column and weekday row, the first row is Sunday, and month names sit above the week a month starts in.
- Landing site: the contact page linked to GitHub Discussions, which is not enabled (404); questions now go
  to a new issue. The script for a widget demo that no longer exists is removed.
- Landing site: the home page said the tracker is 1.3 KB minified and that there are 417 tests; it now says
  2 KB gzipped and 419. The "Star on GitHub" button had an oversized icon; the highlighted word in a section
  heading was invisible in the light theme; the button at the end of "How it works" had text in the button's
  own colour; and the cards on the contact page were underlined like text links.

## [1.0.0] - 2026-11-22

The first public release of Mini Numbers. It includes the security fixes from the audit of 2026-11-14.

**Upgrading an install made before this release**

- The database is upgraded by itself at start. Use the image tag `1.0.0` or `latest`.
- **The setup wizard now asks for a setup token** on a fresh install. It is printed in the server log at start
  (`docker compose logs mini-numbers | grep "Setup token"`), or set your own with `SETUP_TOKEN`. Installs that are
  already configured are not affected.
- **Signing out now also ends that user's API tokens.** A script that uses `/api/token` with the same account
  as someone who signs out of the dashboard has to request a new token.
- **Counts can drop a little:** crawlers that announce themselves are no longer stored.
- Sites pick up the new tracker by themselves. Referrers and outbound/download addresses are stored without their
  query string from then on.
- **Widgets (lab) are now off for every project until you switch them on**, in Settings → Project information →
  **Embeddable widgets**. If you have `LABS=widgets` and widgets on your pages, they show nothing after the
  upgrade until you do.
- **Funnels and segments are on for everyone.** Remove `funnels` and `segments` from `LABS` if you had them there;
  left in, they are ignored with a warning in the log.
- One database change, applied by itself at start: a `widgets_enabled` column on `projects`.

### Added

- **Funnels and visitor segments are standard features**, no longer labs: they show in **Conversions** on every
  server without a `LABS` setting.
- **Segments can be edited.** The pencil in **Manage segments** loads a segment into the form; saving
  replaces its name, description and filters (`PUT /admin/projects/{id}/segments/{segmentId}`).
- **Funnels can be edited.** The pencil in **Manage funnels** loads a funnel into the form; saving replaces
  its name and steps (`PUT /admin/projects/{id}/funnels/{funnelId}`).

### Changed

- **Funnel bars now show each step as a share of the visits that entered the funnel**, so the first step
  is always 100%. Before, they were a share of every visit to the site, which made a funnel starting on a quiet
  page look empty. `conversionRate` in the funnel analysis response changes the same way; `totalSessions` still
  counts every session of the period.

### Security

- **Widgets (lab) no longer answer to the tracking ID alone.** The ID is in every tracked page's HTML, so with the
  lab on, anyone could read any project's visitor and page-view numbers. Each project now has its own switch, off
  by default (`GET|PUT /admin/projects/{id}/widgets`); only an admin can change it.

- **Large request bodies could crash the server.** A handful of 60 MB posts to `/collect` or `/api/login` (no login
  needed) exhausted the memory and left the server running but unresponsive. Bodies over 64 KB are now refused
  with 413 before they are read.
- **A failed start reopened the setup wizard's save.** When the server could not start with its configuration
  (database unreachable, for example), anyone could post a new configuration and replace `SERVER_SALT`, which
  allowed forging an admin sign-in after the next restart. Saving is now refused as soon as a configuration
  exists. To change one, edit `.env` or the environment and restart.
- **The first visitor to a fresh install could claim it.** The wizard's save now needs the setup token.
- **Anyone could lock the admin out** with five wrong passwords, again and again. The 15-minute lock now applies to
  the address the wrong passwords came from, not to the account for everyone.
- **API tokens outlived a password change and a sign-out** by up to 15 minutes (refresh tokens outlived a sign-out
  until they expired). Both now end every token of that user.
- `/health` and the start page no longer show why a start failed; the reason is in the server log.

### Fixed

- **Visitor addresses appeared in the server log** when a rate limit was hit, against the promise that IP addresses
  are never written anywhere. The warning now names the limit only.
- The tracker sent the full address of clicked outbound links and downloads, and the full referrer, query strings
  included (they can carry tokens or search terms). Only the address up to the path is sent now. A referrer that is
  not a web address (an Android app, for example) no longer makes the server reject the page view.
- `/collect` accepted any text as a link target or as custom-event properties. The target must be a web address and
  properties a JSON object.
- Crawlers that announce themselves in their User-Agent were counted as visitors.
- Segments: **OR between two filters was ignored** (the dialog stored it on the wrong filter, so every
  segment behaved as AND); a project without segments had no way to create the first one, because the card with
  the **Manage segments** button was hidden; after switching projects one click could create a segment several
  times; a refused save closed the dialog; a failed delete was reported as done. Names over 100 characters now
  get a clear message instead of a database error.
- Funnels: **the drop-off and average time between two steps were shown one step too early**, so the first
  gap always read "0% drop-off" and the last gap's figures never appeared; removing a step left a hole in the
  numbering ("Step 1, Step 2, Step 4"); a failed delete went unreported; a step with a blank name or match value
  could be saved through the API, and over-long names or match values gave a database error instead of a message.
  One session is now "1 session".
- Revenue (lab): **totals stopped at 21,474,836.47**, whatever was sold beyond that; an amount written as `1e3`
  counted as 1, `"12abc"` as 12, and a `revenue` nested inside another property was counted too (only a top-level
  number or numeric string counts now; negative amounts are still left out); in **revenue by source** two
  purchases in one visit counted as one transaction, so the column did not add up to the total.
- **After renaming a project the sidebar kept the old name, and after rotating its key Settings could show the
  old key again**, until the page was reloaded. Both now show at once.
- Widgets (lab): **the embed from the docs left its placeholder empty.** `data-target` was read as a CSS selector,
  so the documented `data-target="visitors-now"` matched nothing and the widget was added after the script
  instead. It now takes an element id or a selector.
- Webhooks (lab): a webhook could be created through the API with no events or unknown ones (it then never
  fired), and an address that was malformed or longer than 1,024 characters was stored or gave a database error.
  These are now refused with a message.
- Email reports (lab): **a mail server that stopped answering held the sender for ever**, so no later report went
  out until a restart; sending now gives up after 15 seconds. A recipient such as `@`, a list of addresses or
  `Name <address>` was accepted and then failed (or went to several people) at send time, and an update could set
  a schedule that never fires; both are now refused.
- CSV exports: a cell that starts with `=`, `+`, `-` or `@` is now prefixed with an apostrophe, so a spreadsheet
  does not run it as a formula.
- When the wizard's configuration does not start (wrong database password, for example) nothing is saved and
  the wizard can be submitted again; before, the half-working configuration stayed.
- `src/main/.claude/settings.local.json` (local tool settings) is no longer tracked.
