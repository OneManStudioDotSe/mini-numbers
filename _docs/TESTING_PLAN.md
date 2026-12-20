# Mini Numbers - Testing plan

> Much of this list is automated. `./gradlew test` (416 JVM tests, SQLite locally and PostgreSQL in CI) covers the API,
> privacy modes, RBAC, JWT, caching, collection rules, the labs switch and the demo-data limits;
> `cd e2e && npx playwright test` (41 browser tests) covers login/sign-out, a viewer's dashboard, the first-run account
> screen on an unconfigured server, project creation, the demo dashboard with the Raw events and privacy dialogs
> in both themes, labs that are off leaving no trace, filters, the country drill-down and the globe, switching
> projects without leftovers, the phone-width sidebar, CSV export, escaping, the real tracker on a cross-site page
> (the dashboard's snippet as-is, page views, SPA, custom events, heartbeats, offline queue, outbound links and
> downloads, Global Privacy Control and Do Not Track) and axe WCAG 2 A/AA scans in both themes. A live server is
> checked with `scripts/smoke.sh` (see `_docs/GO-LIVE.md`). The checklist below remains for what still needs a
> human: visual judgement, other browsers, email rendering, and the items marked *(manual)*.
>
> Webhooks, email reports, revenue and widgets are labs, off by default (`LABS`); test their
> sections with the lab switched on.

## Browser matrix

| Browser          | Windows | macOS | Linux | iOS | Android |
|------------------|---------|-------|-------|-----|---------|
| Chrome (latest)  | Yes     | Yes   | Yes   | -   | Yes     |
| Firefox (latest) | Yes     | Yes   | Yes   | -   | -       |
| Safari (latest)  | -       | Yes   | -     | Yes | -       |
| Edge (latest)    | Yes     | -     | -     | -   | -       |

## Device breakpoints

| Device        | Width         | Priority |
|---------------|---------------|----------|
| Desktop       | 1440px+       | High     |
| Small Desktop | 1024px-1440px | High     |
| Tablet        | 768px-1024px  | Medium   |
| Mobile        | 320px-767px   | Medium   |

## Test scenarios

### Authentication

- [ ] Login with valid credentials
- [ ] Login with invalid credentials (verify error message)
- [ ] Login with brute force protection (5+ failed attempts, verify lockout)
- [ ] Session persistence across page refresh
- [ ] Sign out clears session and redirects to login

### First-run setup

- [ ] The "Create your account" screen displays correctly, with Advanced settings collapsed
- [ ] Salt generation (under Advanced settings) produces a valid 128-char hex string
- [ ] Configuration saves and initializes services without restart
- [ ] Setup redirects to login after completion

### Project management

- [ ] Create project with valid name and domain
- [ ] API key is generated and displayed
- [ ] API key can be copied to clipboard
- [ ] Select project loads dashboard data
- [ ] Delete project removes all associated data
- [ ] Delete button appears on hover over sidebar project items
- [ ] Delete confirmation modal shows project name and warning
- [ ] Empty state shows when no projects exist

### Dashboard

- [ ] All stat cards display correct values
- [ ] Sparklines render for views and visitors
- [ ] Comparison metrics show percentage change
- [ ] Time filter switching updates all data
- [ ] Date range display updates correctly
- [ ] Filter bar shows date range and filter controls in a unified row

### Charts & visualizations

- [ ] Top Pages bar chart renders with data
- [ ] Referrers bar chart renders with data
- [ ] Browsers gauge/bar/radar toggle works and persists
- [ ] OS gauge/bar/radar toggle works and persists
- [ ] Devices gauge/bar/radar toggle works and persists
- [ ] Countries bar chart renders with data
- [ ] Countries globe view renders and keeps working after switching project
- [ ] Country drill-down shows cities
- [ ] Views-over-time line chart renders, with every hour, day or week of the period
- [ ] Activity heatmap renders with peak highlighting
- [ ] Contribution calendar renders 365 days
- [ ] Custom events section appears only when events exist
- [ ] Custom events summary cards show total count and top event
- [ ] Custom events breakdown list shows all events with progress bars
- [ ] Show more/less button works on bar charts with >5 entries
- [ ] Activity heatmap shows actual dates next to day names
- [ ] Empty states show when no data exists for each chart

### Data export

- [ ] Settings → Export downloads one CSV with the ticked sections; Raw events exports its own CSV
- [ ] Full report export includes all sections
- [ ] Raw events export with pagination
- [ ] Exported CSV files are valid and parseable

### Conversion goals

- [ ] Create URL-based goal
- [ ] Create event-based goal
- [ ] Toggle goal active/inactive
- [ ] Delete goal
- [ ] Goal stats display conversion rates

### Funnels

- [ ] Create funnel with 2+ steps
- [ ] Funnel visualization shows drop-off percentages
- [ ] Edit funnel
- [ ] Delete funnel

### User segments

- [ ] Create segment with single filter
- [ ] Create segment with multiple AND/OR filters
- [ ] Segment analysis returns filtered data
- [ ] Edit segment
- [ ] Delete segment

### Live feed

- [ ] Live feed updates every 5 seconds
- [ ] Live feed shows visitor path, location, and time
- [ ] Live feed stops when project is deselected

### Settings

- [ ] Time format toggle (12h/24h) applies to all timestamps
- [ ] Date format changes apply
- [ ] Heatmap color scheme changes apply to both activity heatmap and contribution calendar
- [ ] Project rename works
- [ ] API key display and copy

### Onboarding

- [ ] Onboarding modal shows on first login with no projects
- [ ] Onboarding dismissal persists across sessions
- [ ] Checklist steps update based on project state

### Theme

- [ ] Light/dark toggle works
- [ ] Theme persists across sessions
- [ ] All charts and maps respect theme colors
- [ ] System `prefers-color-scheme` works on first visit

## Responsive layout testing

- [ ] Sidebar collapses on mobile (<640px)
- [ ] Mobile menu toggle shows/hides sidebar
- [ ] Stat cards stack vertically on mobile
- [ ] Charts resize correctly
- [ ] Tables scroll horizontally on small screens
- [ ] Modals are usable on mobile

## Accessibility testing

- [ ] Tab navigation through all interactive elements
- [ ] Enter/Space activates buttons and links
- [ ] Skip-to-content link works
- [ ] ARIA labels present on all form controls
- [ ] Screen reader can navigate dashboard sections
- [ ] Color contrast meets WCAG AA (4.5:1 for text) — checked by `a11y.spec.js` in both themes
- [ ] Focus indicators are visible
- [ ] A list holds only list items: an empty or loading message sits outside `role="list"` — checked by
      `a11y.spec.js` on a new project without segments

## Performance checks

- [ ] Initial page load < 3 seconds
- [ ] Time to interactive < 5 seconds
- [ ] API response times < 500ms for cached queries
- [ ] No memory leaks during extended use (live feed)
- [ ] Chart rendering < 200ms per chart
