---
title: Using the dashboard
layout: default
nav_order: 4
---

# Using the dashboard

Pick a project in the sidebar. The bar at the top sets what you're looking at:

- **Time range** — the last 24 hours, 3 days, 7 days, 30 days or year. Most numbers are compared with the
  period before.
- **Filter by** — narrow the whole report to one country, device, browser or operating system: the totals and
  every chart then count only those visits. Conversions, revenue, the calendar and Real-Time still show all
  traffic, and a note says so. A referrer narrows only its own chart. **Clear** removes the filter. The filter
  stays when you change the period or project, as long as the new numbers have that value.
- **Privacy chip** — shows this server's privacy mode and when visitors are forgotten; click it for the
  full list of what is and isn't stored. **Download privacy statement** there saves a paragraph for your site's
  privacy policy, written from your server's settings, with the details under it.

The version of Mini Numbers you run is in the footer at the bottom of the page. Click **What's new** next to it to read what
changed in this version and the ones before; each version links to its release notes on GitHub. After the server is
upgraded, a dot appears next to the version until you open it, and for an admin it opens by itself once.

The page is split into eight sections. Each can be collapsed.

| Section | What it shows |
|---------|---------------|
| **Overview** | Page views, unique visitors, sessions, bounce rate, average session length, conversion rate and visits from AI assistants, each with the change from the previous period; a line chart of views over time, with your notes (Add note marks a release or a campaign on its day) |
| **Content & Pages** | Top pages, entry pages, exit pages, how far people scroll (25/50/75/100%), outbound links and file downloads |
| **Traffic Sources** | Referrers and UTM sources, mediums and campaigns |
| **Audience & Technology** | Countries and cities as a chart or on a globe, browsers, operating systems and devices as gauges (switch a card to bars or a radar if you prefer). Browsers are one row per browser (every Chrome version and Chrome Mobile count as Chrome), and a last **Bots** row says how many page views came from bots, which are not counted anywhere else |
| **Time Patterns** | Busiest day, peak hour, top month, an hour-by-day heatmap and a 365-day activity calendar |
| **Events** | Your custom events, and net revenue and refunds per currency, revenue per event and revenue by source and campaign |
| **Real-Time** | Visitors on the site in the last five minutes, as they arrive |
| **Conversions** | Conversion goals, funnels and visitor segments |

For an **app** project the same dashboard speaks of screens: Total screen views, Top screens, First and Last screens,
and **App versions** where a website has Browsers: the name and version at the start of the app's User-Agent, with its
platform ("CornerShop 2.3 · iOS"). Real-Time, Filter by, goals, segments, the raw events and the export use the same
words. Traffic Sources, AI assistant referrals, scroll depth, file downloads, revenue attribution and filtering by
referrer are left out, because an app never sends a referrer. Visitors can read low for an app: a visitor is told apart by
address and User-Agent, so phones on one network running the same app version on the same model count as one. An app
on Android and iOS is one project with one tracking ID; the OS card shows the two side by side. Choose Website or App when you create the project, or change it
later in Settings → Project.

## Goals, funnels and segments

In **Conversions**, each card has a **Manage** button:

- **Goal** — a page someone reaches (`/thank-you`) or an event they trigger (`signup`). Shows how many
  visitors convert.
- **Funnel** — a list of steps (pages or events). Shows how many visitors make it through each step and where
  they drop off, as a share of those who reached the first step. **Manage funnels** creates, edits (pencil) and deletes them.
- **Segment** — a saved filter, for example "mobile visitors from Germany", combining conditions with AND/OR.
  **Manage segments** creates, edits (pencil) and deletes them; **Analyze** shows the views, visitors and bounce
  rate of the matching visits for the selected period.

## Ping test

**Ping test** in the header checks that a project's tracker reaches your server. It watches for up to two minutes for
a page view (a screen view for an app) and a heartbeat, the signal sent every 30 seconds while a page is open that
measures time on page. For a website, **Open** in the dialog opens the site in a new tab; for an app, open the app.
If the site was visited in the last five minutes, the test passes straight away. When nothing arrives, it lists what
to check. A browser with Global Privacy Control or Do Not Track turned on is not counted by the tracker, so test
from another browser or your phone.

## Raw events

**Raw events** in the header lists every recorded event with its details, and can export them as CSV.

## Settings

**Settings** (the round gear button in the header) has five tabs:

- **Project** — name, domain (or an app's bundle ID), and whether the project tracks a **Website** or an **App** (see
  above). A website also has **Embeddable widgets**, which lets your pages show this project's numbers (see
  [Widgets](developers#widgets)); it is off until you switch it on. **Manage email reports** sets up daily, weekly or
  monthly summaries (needs the [SMTP settings](configuration#email-reports)).
- **Connect** — the **Tracking ID** (the project key) with **Rotate key** to issue a new one (the old key stops
  working), and the tracking code again: the line for a website, and for Android, iOS and Flutter the file to copy
  from the sample apps and three lines with this server's address and the project's key filled in.
- **Preferences** — 12/24-hour time, date format and heatmap colours.
- **Export** — tick what to include (views, pages, referrers, campaigns, technology, locations, events,
  revenue, raw events) and download one CSV file.
- **Account** — who you're signed in as, and **Change password** (this signs you out on every device; sign in
  again with the new password). Admins also get **Manage users**:
  - **Add a user** with a username and a role. Mini Numbers generates their password and shows it once: copy it
    and give it to them; they can change it here afterwards.
  - Change a user's role: **admin** can change everything, **viewer** sees every number but can't change anything.
  - **Deactivate** a user (signed out at once, can't sign in until reactivated) or remove them.

  You can't change your own role or remove yourself, so there is always one admin left.
  Forgot your password? See [Troubleshooting](troubleshooting#i-cant-stay-signed-in).

## Demo data

**Generate demo data** fills the demo project with up to 3,000 sample visits over a period you choose, so you can
explore every chart before real traffic arrives. It is only offered on the demo project, so sample visits never
mix with a real site's numbers. **Demo project** in the sidebar creates a separate project
with demo data, goals, a funnel and segments ready-made. **Demo app** does the same for an app, with screens, app
versions on iOS and Android, phones and tablets, and no referrers.

## Light and dark

The sun/moon button switches themes; by default the dashboard follows your system setting.
