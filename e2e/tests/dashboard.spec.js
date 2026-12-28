// @ts-check
const { test, expect } = require('@playwright/test');
const { loginViaUi, loginViaApi, createProject, serveTrackedSite, waitForEvents } = require('../helpers');

test.describe('dashboard', () => {
  // The demo data's countries: stored as ISO codes, as GeoIP stores real visits, and shown by name
  const COUNTRY_NAMES = { US: 'United States', GB: 'United Kingdom', CA: 'Canada', DE: 'Germany', FR: 'France',
    ES: 'Spain', IT: 'Italy', AU: 'Australia', JP: 'Japan', BR: 'Brazil' };

  test('creates a project through the UI; the snippet it shows really collects', async ({ page }) => {
    // On an empty database the onboarding dialog opens first and would cover the button
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaUi(page);
    const request = page.request; // same cookie jar as the logged-in page
    await page.click('#new-project-btn');
    await expect(page.locator('#create-project-modal')).toHaveClass(/show/);
    const name = `UI project ${Date.now()}`;
    await page.fill('#project-name', name);
    await page.fill('#project-domain', 'ui.example.com');
    await page.click('#confirm-create-project');
    await expect(page.locator('#create-step-2')).toBeVisible();
    await expect(page.locator('#create-connect-code-website')).toContainText('tracker.min.js');
    const shownKey = (await page.locator('#generated-api-key-final').innerText()).trim();
    expect(shownKey).toMatch(/^[0-9a-f]{32}$/);

    // The key in the dialog must be the one the server stored (audit item C2)
    const projects = await (await request.get('/admin/projects')).json();
    const project = projects.find(p => p.name === name);
    expect(project.apiKey, 'dialog key equals stored key').toBe(shownKey);

    // "Go to dashboard" selects the new project
    await page.click('#confirm-create-project');
    await expect(page.locator('#create-project-modal')).not.toHaveClass(/show/);
    await expect.poll(() => page.evaluate(() => Dashboard.state.currentProjectId)).toBe(project.id);

    // A page carrying the shown snippet records a pageview
    await serveTrackedSite(page, shownKey, '', { snippetAsShown: true });
    await page.goto('http://tracked.test/welcome');
    const events = await waitForEvents(request, project.id, e => e.some(x => x.eventType === 'pageview'));
    expect(events.some(x => x.eventType === 'pageview' && x.path === '/welcome')).toBe(true);
  });

  test('renaming a project and rotating its key in Settings show at once, without a reload', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const project = await createProject(page.request, `rename me ${Date.now()}`);
    const stored = async () => (await (await page.request.get('/admin/projects')).json()).find(p => p.id === project.id);
    await page.goto('/admin-panel');
    await page.locator('.project-menu__item', { hasText: project.name }).click();

    await page.click('#open-settings-btn');
    await expect(page.locator('#setting-project-domain')).toHaveValue('tracked.test');
    const renamed = `renamed ${Date.now()}`;
    await page.fill('#setting-project-name', renamed);
    await page.click('#save-settings');
    await expect(page.locator('.project-menu__item', { hasText: renamed })).toBeVisible();
    await expect(page.locator('.project-menu__item', { hasText: project.name })).toHaveCount(0);

    await page.click('#open-settings-btn');
    await page.click('#settings-tab-code'); // the key lives on the Connect tab
    page.once('dialog', dialog => dialog.accept());
    await page.click('#rotate-project-api-key');
    await expect(page.locator('.toast').last()).toContainText('API key rotated');
    const rotated = (await stored()).apiKey;
    expect(rotated).not.toBe(project.apiKey);
    // Closing and reopening Settings must not bring the old key back
    await page.click('#close-settings');
    await page.click('#open-settings-btn');
    await expect(page.locator('#setting-project-api-key')).toHaveText(rotated);
    // The tracking code in Settings carries the new key too
    await expect(page.locator('#settings-connect-code-website')).toContainText(rotated);
  });

  test('an app project needs no domain, and its tracking code is shown for Android, iOS and Flutter, then again in Settings', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaUi(page);
    const origin = await page.evaluate(() => location.origin);
    await page.click('#new-project-btn');
    await page.click('#create-kind [data-kind="app"]');
    await expect(page.locator('#create-kind [data-kind="app"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#create-step-label')).toHaveText('Step 1 of 2: your app');
    await expect(page.locator('#project-domain-label')).toHaveText(/Bundle ID or package name/);
    const name = `App project ${Date.now()}`;
    await page.fill('#project-name', name);
    // A bundle ID is checked as one, not as a domain: spaces are refused, underscores are fine
    await page.fill('#project-domain', 'com.example shop');
    await page.click('#confirm-create-project');
    await expect(page.locator('#project-domain-error')).not.toBeEmpty();
    await expect(page.locator('#create-step-2')).toBeHidden();
    await page.fill('#project-domain', 'com.example.corner_shop');
    await expect(page.locator('#project-domain-error')).toBeEmpty();
    // ...and it may be left out
    await page.fill('#project-domain', '');
    await page.click('#confirm-create-project');

    // Step 2 opens on Android, with this server's address and the new key filled in
    await expect(page.locator('#create-step-2')).toBeVisible();
    const key = (await page.locator('#generated-api-key-final').innerText()).trim();
    await expect(page.locator('#create-connect-tab-android')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#create-connect-code-android')).toBeVisible();
    await expect(page.locator('#create-connect-code-android')).toContainText(`MiniNumbers.configure("${origin}", "${key}")`);
    await expect(page.locator('#create-connect-code-website')).toBeHidden();
    await page.click('#create-connect-tab-ios');
    await expect(page.locator('#create-connect-code-ios')).toBeVisible();
    await expect(page.locator('#create-connect-code-ios')).toContainText(`projectKey: "${key}"`);
    await expect(page.locator('#create-connect-code-android')).toBeHidden();
    await expect(page.locator('#create-connect-panel-ios a[href$="ios/CornerShop/MiniNumbers.swift"]')).toBeVisible();

    const projects = await (await page.request.get('/admin/projects')).json();
    expect(projects.find(p => p.name === name).domain, 'no bundle ID given, none stored').toBe('');
    expect(projects.find(p => p.name === name).kind, 'the choice in step 1 is stored').toBe('app');
    await page.click('#confirm-create-project');
    await expect(page.locator('.stat-card small').first()).toHaveText('Total screen views');

    // Settings shows the key and the same code again on its own tab, opened on Android for an app
    await page.click('#open-settings-btn');
    await page.click('#settings-tab-code');
    await expect(page.locator('#save-settings')).toBeHidden(); // nothing to save there
    await expect(page.locator('#setting-project-api-key')).toHaveText(key);
    await expect(page.locator('#settings-connect-code-android')).toBeVisible();
    await expect(page.locator('#settings-connect-code-android')).toContainText(key);
    await page.click('#settings-connect-tab-flutter');
    await expect(page.locator('#settings-connect-code-flutter')).toContainText(`tracker.configure('${origin}', '${key}');`);
    // The open inner tab hides with its outer one
    await page.click('#settings-tab-preferences');
    await expect(page.locator('#settings-connect-code-flutter')).toBeHidden();
  });

  test('an app project\'s dashboard says screens and hides what only a website sends; Settings switches it back', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const stamp = Date.now();
    const site = await createProject(page.request, `Site ${stamp}`);
    expect((await page.request.post('/admin/projects', { data: { name: `App ${stamp}`, domain: 'com.example.shop', kind: 'app' } })).status()).toBe(201);
    const app = (await (await page.request.get('/admin/projects')).json()).find(p => p.name === `App ${stamp}`);
    await page.goto('/admin-panel');

    const firstStat = page.locator('.stat-card small').first();
    const traffic = page.locator('[data-section="traffic"]');
    const aiCard = page.locator('.stat-card[aria-label="AI assistant referrals"]');
    const browsersTitle = page.locator('.chart-card__title', { has: page.locator('i.ri-global-line') }).first();
    const expectApp = async () => {
      await expect(firstStat).toHaveText('Total screen views');
      await expect(page.locator('.stat-card').first()).toHaveAttribute('aria-label', 'Total screen views');
      await expect(traffic).toBeHidden();
      await expect(aiCard).toBeHidden();
      await expect(page.locator('[data-section="content"] h2')).toHaveText('Screens');
      await expect(browsersTitle).toHaveText('App versions');
    };
    const expectWebsite = async () => {
      await expect(firstStat).toHaveText('Total page views');
      await expect(traffic).toBeVisible();
      await expect(aiCard).toBeVisible();
      await expect(page.locator('[data-section="content"] h2')).toHaveText('Content & Pages');
      await expect(browsersTitle).toHaveText('Browsers');
    };

    await page.locator('.project-menu__item', { hasText: app.name }).click();
    await expectApp();
    await page.locator('.project-menu__item', { hasText: site.name }).click();
    await expectWebsite();
    await page.locator('.project-menu__item', { hasText: app.name }).click();
    await expectApp();

    // Settings knows it is an app: the switch, the field's name, no widgets, and Connect opens on Android
    await page.click('#open-settings-btn');
    await expect(page.locator('#setting-project-kind [data-kind="app"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('label', { has: page.locator('~ #setting-project-domain') })).toHaveText('Bundle ID (read-only)');
    await expect(page.locator('#setting-project-widgets')).toBeHidden();
    await page.click('#settings-tab-code');
    await expect(page.locator('#settings-connect-tab-android')).toHaveAttribute('aria-selected', 'true');

    // Switching it to a website changes the dashboard at once, and is stored
    await page.click('#settings-tab-project');
    await page.click('#setting-project-kind [data-kind="website"]');
    await page.click('#save-settings');
    await expectWebsite();
    const stored = (await (await page.request.get('/admin/projects')).json()).find(p => p.id === app.id);
    expect(stored.kind).toBe('website');
  });

  test('one app on Android and iOS with one tracking ID: versions per platform, and every module speaks of the app', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const stamp = Date.now();
    const site = await createProject(page.request, `Site ${stamp}`);
    expect((await page.request.post('/admin/projects', { data: { name: `App ${stamp}`, domain: '', kind: 'app' } })).status()).toBe(201);
    const app = (await (await page.request.get('/admin/projects')).json()).find(p => p.name === `App ${stamp}`);
    // The same build on both platforms, sent the way the sample apps send it, with one key
    for (const [session, ua] of [
      ['a'.repeat(32), 'CornerShop/1.0 (Linux; Android 15; Pixel 8a) Mobile'],
      ['b'.repeat(32), 'CornerShop/1.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) Mobile'],
    ]) {
      const send = data => page.request.post('/collect', {
        headers: { 'X-Project-Key': app.apiKey, 'User-Agent': ua }, data: { sessionId: session, ...data },
      });
      for (const path of ['/shop', '/shop/mug']) expect((await send({ path, type: 'pageview' })).status()).toBe(202);
      await send({ path: '/shop/mug', type: 'custom', eventName: 'purchase', properties: '{"currency":"EUR","revenue":12}' });
    }
    await page.goto('/admin-panel');
    await page.locator('.project-menu__item', { hasText: app.name }).click();
    await page.click('[aria-controls="section-audience-content"]');

    const legend = card => page.locator('.card', { has: page.locator(card) }).locator('.icon-legend__item');
    await expect(legend('#chart-browsers')).toHaveCount(2);
    await expect(legend('#chart-browsers').filter({ hasText: 'CornerShop 1.0 · Android' }).locator('i.ri-android-line')).toHaveCount(1);
    await expect(legend('#chart-browsers').filter({ hasText: 'CornerShop 1.0 · iOS' }).locator('i.ri-apple-line')).toHaveCount(1);
    for (const os of ['Android', 'iOS']) await expect(legend('#chart-os').filter({ hasText: os })).toHaveCount(1);
    // Without a location there is no country row, not an "Unknown" row counting 0
    const geo = page.locator('.card', { has: page.locator('#geo-title') });
    await expect(geo).toContainText('No geographic data');
    await expect(geo).not.toContainText('Unknown');

    // Real-Time, Events and the revenue lab speak of the app, and leave out referrers and campaigns
    await expect(page.locator('[data-section="realtime"] .dashboard-section__title p')).toHaveText(/in your app/);
    await expect(page.locator('[data-section="events"] .dashboard-section__title p')).not.toContainText('referrers');
    await page.click('[aria-controls="section-events-content"]');
    await expect(page.locator('#revenue-total')).toBeVisible();
    await expect(page.locator('#revenue-attribution-body')).toBeHidden();

    // Filters, goals, segments, the raw events and the export offer what an app has
    const filter = page.locator('#filter-dimension');
    await expect(filter.locator('option[value="browser"]')).toHaveText('App version');
    await expect(filter.locator('option[value="referrer"]')).toBeDisabled();
    await expect(page.locator('#goal-type option[value="url"]')).toHaveText('Screen');
    await page.click('[aria-controls="section-conversions-content"]');
    await page.click('#manage-segments-btn');
    await page.click('#add-segment-filter-btn');
    const field = page.locator('#segment-filters-container [data-filter="field"]').first();
    await expect(field.locator('option[value="browser"]')).toHaveText('App version');
    await expect(field.locator('option[value="path"]')).toHaveText('Screen');
    await expect(field.locator('option[value="referrer"]')).toBeDisabled();
    await page.click('#close-segments-modal');
    await expect(page.locator('#raw-events-table th')).toHaveText(['Timestamp', 'Type', 'Screen', 'Location', 'App version', 'Device', 'Duration']);
    await expect(page.locator('.export-section-cb[value="views-visitors"]').locator('..')).toHaveText('Screen views & visitors');
    await expect(page.locator('.export-section-cb[value="tech"]').locator('..')).toHaveText('App versions / OS / Devices');
    for (const value of ['referrers', 'utm-campaigns', 'revenue']) {
      await expect(page.locator(`.export-section-cb[value="${value}"]`).locator('..')).toHaveAttribute('data-web-only', '');
    }

    // A website gets its own words back
    await page.locator('.project-menu__item', { hasText: site.name }).click();
    await expect(filter.locator('option[value="browser"]')).toHaveText('Browser');
    await expect(filter.locator('option[value="referrer"]')).toBeEnabled();
    await expect(page.locator('#raw-events-table th').nth(2)).toHaveText('Path');
    await expect(page.locator('[data-section="realtime"] .dashboard-section__title p')).toHaveText(/on your site/);
  });

  test('the Demo app button opens an app with app data, and the sidebar marks apps and websites', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const site = await createProject(page.request, `Site beside the demo app ${Date.now()}`);
    await page.goto('/admin-panel');
    await page.click('#demo-app-btn');
    await expect(page.locator('#active-title')).toHaveText('Demo app');
    await expect(page.locator('html')).toHaveAttribute('data-project-kind', 'app');
    await expect(page.locator('#generate-demo-btn')).toBeVisible();
    await expect(page.locator('#demo-app-btn')).toBeHidden();

    // App versions with their platform, the two platforms, phones and tablets; no browser, no desktop
    await page.click('[aria-controls="section-audience-content"]');
    const legend = card => page.locator('.card', { has: page.locator(card) }).locator('.icon-legend__item');
    await expect(legend('#chart-browsers').first()).toBeVisible();
    for (const label of await legend('#chart-browsers').allInnerTexts()) expect(label).toMatch(/^CornerShop 2\.\d · (iOS|Android)/);
    for (const label of await legend('#chart-os').allInnerTexts()) expect(label).toMatch(/^(iOS|Android)/);
    for (const label of await legend('#chart-devices').allInnerTexts()) expect(label).toMatch(/^(Mobile|Tablet)/);

    // Three to a row on a mid-size screen, "App versions" takes a smaller title instead of wrapping, so the three charts
    // start level
    await page.setViewportSize({ width: 1280, height: 900 });
    const row = page.locator('.grid', { has: page.locator('#chart-browsers') });
    await expect(row.locator('[data-app-text="App versions"]')).toHaveText('App versions');
    await expect.poll(() => row.locator('.chart-card__header').evaluateAll(headers =>
      [...new Set(headers.map(h => Math.round(h.getBoundingClientRect().height)))].length)).toBe(1);
    const title = await row.locator('[data-app-text="App versions"]').evaluate(el => {
      const style = getComputedStyle(el);
      return { lines: Math.round(el.getBoundingClientRect().height / parseFloat(style.lineHeight)), size: style.fontSize };
    });
    expect(title).toEqual({ lines: 1, size: '16px' });
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect.poll(() => row.locator('[data-app-text="App versions"]').evaluate(el => getComputedStyle(el).fontSize)).toBe('20px');

    // The sidebar marks each project as a website or an app
    const item = name => page.locator('.project-menu__item', { hasText: name });
    await expect(item('Demo app').locator('.project-menu__kind.ri-smartphone-line')).toHaveCount(1);

    // An app is told why its visitors can read low, and its revenue guide shows the app's own call
    await expect(page.locator('p[data-app-text^="High-level"]')).toContainText('can count as one visitor');
    const guide = page.locator('#revenue-guide-content');
    const shown = sel => guide.locator(sel).first().evaluate(el => getComputedStyle(el).display !== 'none');
    await expect(guide.locator('pre[data-app-only]')).toContainText('MiniNumbers.purchase(12.0, "EUR")');
    expect(await shown('pre[data-app-only]')).toBe(true);
    expect(await shown('pre[data-web-only]')).toBe(false);
    await expect(item(site.name).locator('.project-menu__kind.ri-global-line')).toHaveCount(1);
  });

  test('settings are tabs, and no tab needs scrolling', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const project = await createProject(page.request, `settings tabs ${Date.now()}`);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/admin-panel');
    await page.locator('.project-menu__item', { hasText: project.name }).click();
    await page.click('#open-settings-btn');
    const tabRow = page.locator('#settings-modal .tabs').first();
    expect(await tabRow.evaluate(el => el.scrollWidth - el.clientWidth), 'every tab fits in the row').toBeLessThanOrEqual(0);

    const shown = { project: '#setting-project-name', code: '#settings-connect-code-website', preferences: '#setting-time-format', export: '#download-report-btn', account: '#change-password-btn' };
    for (const [tab, control] of Object.entries(shown)) {
      await page.click(`#settings-tab-${tab}`);
      await expect(page.locator(`#settings-tab-${tab}`)).toHaveAttribute('aria-selected', 'true');
      await expect(page.locator(control)).toBeVisible();
      for (const other of Object.values(shown).filter(c => c !== control)) await expect(page.locator(other)).toBeHidden();
      const body = page.locator('#settings-modal .modal-body');
      expect(await body.evaluate(el => el.scrollHeight - el.clientHeight), `${tab} tab scrolls`).toBeLessThanOrEqual(0);
    }
    // The tab you leave goes at once: none of its controls stays drawn over the tab you open
    for (const tab of ['code', 'preferences', 'export', 'project', 'account']) {
      const lingering = await page.evaluate(name => {
        document.getElementById(`settings-tab-${name}`).click();
        return [...document.querySelectorAll('#settings-modal [data-settings-panel]:not(.active) :is(button, input, select, a, pre)')]
          .filter(el => getComputedStyle(el).visibility === 'visible')
          .map(el => el.id || el.textContent.trim().slice(0, 30));
      }, tab);
      expect(lingering, `controls still showing on switching to ${tab}`).toEqual([]);
    }
    // Save belongs to the tabs that have something to save
    await expect(page.locator('#save-settings')).toBeHidden();
    await page.click('#settings-tab-preferences');
    await expect(page.locator('#save-settings')).toBeVisible();
  });

  test('the Ping test says tracking works once a page view and a heartbeat arrive from the site', async ({ page, context }) => {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const project = await createProject(page.request, `ping ${Date.now()}`);
    await page.goto('/admin-panel');
    await page.locator('.project-menu__item', { hasText: project.name }).click();
    await page.click('#ping-test-btn');
    const modal = page.locator('#ping-test-modal');
    await expect(modal).toHaveClass(/show/);
    await expect(page.locator('#ping-test-pageview')).toHaveAttribute('data-state', 'waiting');
    await expect(page.locator('#ping-test-pageview')).toContainText('Waiting for one');
    await expect(page.locator('#ping-test-status')).toHaveText(/Listening/);
    await expect(page.locator('#ping-test-open-site')).toHaveAttribute('href', 'https://tracked.test');
    await expect(page.locator('#ping-test-privacy')).toBeHidden();

    // The site is opened next to the dashboard; its tracker sends a page view, then a heartbeat every 2 seconds
    const site = await context.newPage();
    await serveTrackedSite(site, project.apiKey);
    await site.goto('http://tracked.test/pricing');
    await expect(page.locator('#ping-test-pageview')).toHaveAttribute('data-state', 'pass', { timeout: 15_000 });
    await expect(page.locator('#ping-test-pageview')).toContainText('/pricing');
    await expect(page.locator('#ping-test-heartbeat')).toHaveAttribute('data-state', 'pass', { timeout: 15_000 });
    await expect(page.locator('#ping-test-status')).toHaveText(/Tracking works/);
    await expect(page.locator('#ping-test-help')).toBeHidden();
    await expect(page.locator('#ping-test-again')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(modal).not.toHaveClass(/show/);
    await expect(page.locator('#ping-test-btn')).toBeFocused();
  });

  test('when nothing arrives the Ping test says what to check, and warns a browser that asks not to be tracked', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('mini-numbers-onboarding-dismissed', 'true');
      Object.defineProperty(navigator, 'globalPrivacyControl', { get: () => true });
    });
    await loginViaApi(page.request);
    const project = await createProject(page.request, `ping silent ${Date.now()}`);
    await page.goto('/admin-panel');
    await page.locator('.project-menu__item', { hasText: project.name }).click();
    await page.evaluate(() => { PingTest.WAIT_MS = 3000; }); // two minutes in the dashboard
    await page.click('#ping-test-btn');
    await expect(page.locator('#ping-test-privacy')).toBeVisible();
    await expect(page.locator('#ping-test-status')).toHaveText('Nothing arrived in 2 minutes.', { timeout: 10_000 });
    await expect(page.locator('#ping-test-pageview')).toHaveAttribute('data-state', 'fail');
    await expect(page.locator('#ping-test-heartbeat')).toHaveAttribute('data-state', 'fail');
    await expect(page.locator('#ping-test-help')).toBeVisible();
    await expect(page.locator('#ping-test-hints')).toContainText('/tracker/tracker.min.js');
    await expect(page.locator('#ping-test-again')).toBeVisible();

    // Run again starts over, and closing stops it
    await page.click('#ping-test-again');
    await expect(page.locator('#ping-test-pageview')).toHaveAttribute('data-state', 'waiting');
    await expect(page.locator('#ping-test-help')).toBeHidden();
    await page.click('#ping-test-close');
    await expect(page.locator('#ping-test-modal')).not.toHaveClass(/show/);
  });

  test('the activity calendar puts each day in the row of its weekday', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const project = await createProject(page.request, `calendar ${Date.now()}`);
    await page.request.post(`/admin/projects/${project.id}/demo-data`, { data: { count: 200, timeScope: 30 } });
    await page.goto('/admin-panel');
    await page.locator('.project-menu__item', { hasText: project.name }).click();
    await page.locator('[data-section="time-patterns"] .dashboard-section__header').click();
    await expect(page.locator('.contribution-cell').first()).toBeAttached({ timeout: 15_000 });

    const cells = await page.locator('.contribution-cell').evaluateAll(els => els.map(e => {
      const cs = getComputedStyle(e);
      const [y, m, d] = e.dataset.date.split('-').map(Number);
      return { date: e.dataset.date, weekday: new Date(y, m - 1, d).getDay(), row: Number(cs.gridRowStart), column: Number(cs.gridColumnStart) };
    }));
    expect(cells.length).toBeGreaterThan(360);
    // Row 1 holds the month names and column 1 the day names; Sunday is the first row of days
    for (const c of cells) expect(c.row, `${c.date} row`).toBe(c.weekday + 2);
    expect(Math.min(...cells.map(c => c.column)), 'no day sits in the label column').toBeGreaterThanOrEqual(2);
    // A new column starts on each Sunday, and nowhere else
    for (let i = 1; i < cells.length; i++) {
      expect(cells[i].column - cells[i - 1].column, `${cells[i].date} column step`).toBe(cells[i].weekday === 0 ? 1 : 0);
    }
  });

  test('showing more rows keeps each bar\'s percentage; the hourly heatmap labels its hours and days', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const project = await createProject(page.request, `shares ${Date.now()}`);
    await page.request.post(`/admin/projects/${project.id}/demo-data`, { data: { count: 1500, timeScope: 30 } });
    await page.goto('/admin-panel');
    await page.locator('.project-menu__item', { hasText: project.name }).click();
    await expect(page.locator('#chart-referrers ~ .icon-bar-chart, #chart-referrers + .icon-bar-chart').first()).toBeAttached({ timeout: 15_000 });

    const shares = (chart) => page.locator(`#${chart}`).locator('xpath=..').locator('.icon-bar-chart__item:visible .icon-bar-chart__pct').allInnerTexts();
    for (const [chart, section] of [['chart-referrers', 'traffic'], ['chart-custom-events', 'events']]) {
      await page.locator(`[data-section="${section}"] .dashboard-section__header`).click();
      const card = page.locator(`#${chart}`).locator('xpath=../..');
      await expect(card.locator('.show-more-btn')).toBeVisible();
      const before = await shares(chart);
      expect(before.length, `${chart} shows 5 rows first`).toBe(5);
      await card.locator('.show-more-btn').click();
      const after = await shares(chart);
      expect(after.length, `${chart} shows more rows`).toBeGreaterThan(5);
      expect(after.slice(0, 5), `${chart} keeps its percentages`).toEqual(before);
      const sum = after.reduce((total, p) => total + parseFloat(p), 0);
      expect(Math.abs(sum - 100), `${chart} adds up to 100% when all rows show`).toBeLessThan(0.5);
    }

    await page.locator('[data-section="time-patterns"] .dashboard-section__header').click();
    const labels = (axis) => page.evaluate(a => Chart.getChart('chart-heatmap').scales[a].ticks.map(t => t.label).filter(Boolean), axis);
    await expect.poll(() => labels('x')).toEqual(Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}:00`));
    const days = await labels('y');
    expect(days.map(d => d.slice(0, 3))).toEqual(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
  });

  // Showing more used to destroy the chart and build a new one, so every bar grew in again
  test('Show more and Show less add and remove rows without drawing the chart again', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const project = await createProject(page.request, `show more ${Date.now()}`);
    await page.request.post(`/admin/projects/${project.id}/demo-data`, { data: { count: 1500, timeScope: 30 } });
    await page.goto('/admin-panel');
    await page.locator('.project-menu__item', { hasText: project.name }).click();

    // A canvas chart keeps its Chart.js instance and only changes its rows
    await page.locator('[data-section="content"] .dashboard-section__header').click();
    const pagesBtn = page.locator('#chart-pages').locator('xpath=../..').locator('.show-more-btn');
    await expect(pagesBtn).toBeVisible({ timeout: 15_000 });
    await page.evaluate(() => { Chart.getChart('chart-pages').$kept = true; });
    const pages = () => page.evaluate(() => {
      const chart = Chart.getChart('chart-pages');
      return { kept: chart.$kept === true, rows: chart.data.labels.length, fits: chart.height === chart.canvas.parentElement.clientHeight };
    });
    await pagesBtn.click();
    const more = await pages();
    expect(more.kept, 'the same chart after Show more').toBe(true);
    expect(more.rows).toBeGreaterThan(5);
    expect(more.fits, 'the chart takes the taller card at once').toBe(true);
    await expect(pagesBtn).toHaveText('Show less');
    await pagesBtn.click();
    expect(await pages()).toEqual({ kept: true, rows: 5, fits: true });

    // An icon list keeps its element and only shows or hides the rows after the fifth
    await page.locator('[data-section="traffic"] .dashboard-section__header').click();
    const list = page.locator('#chart-referrers').locator('xpath=..').locator('.icon-bar-chart');
    const listBtn = page.locator('#chart-referrers').locator('xpath=../..').locator('.show-more-btn');
    await expect(listBtn).toBeVisible();
    await list.evaluate(el => { el.$kept = true; });
    const rows = () => list.locator('.icon-bar-chart__item:visible').count();
    expect(await rows()).toBe(5);
    await listBtn.click();
    expect(await list.evaluate(el => el.$kept === true), 'the same list after Show more').toBe(true);
    expect(await rows()).toBeGreaterThan(5);
    await listBtn.click();
    expect(await list.evaluate(el => el.$kept === true), 'the same list after Show less').toBe(true);
    expect(await rows()).toBe(5);
  });

  // A one-word name too long for the sidebar ran past its box, under the delete button that appears on hover
  test('a long one-word project name stays clear of the delete button', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const name = `OneManStudioDotSeAnalytics${Date.now()}`;
    await createProject(page.request, name);
    await page.goto('/admin-panel');
    const item = page.locator('.project-menu__item', { hasText: name });
    await item.hover();
    const layout = await item.evaluate(el => {
      const name = el.querySelector('.project-menu__name');
      return {
        nameEnd: name.getBoundingClientRect().right,
        deleteStart: el.querySelector('.project-menu__delete').getBoundingClientRect().left,
        clipped: getComputedStyle(name).overflowX !== 'visible',
      };
    });
    expect(layout.nameEnd, 'the name ends before the delete button').toBeLessThanOrEqual(layout.deleteStart);
    expect(layout.clipped, 'nothing of the name is drawn past its end').toBe(true);
  });

  // A name of several words wrapped onto more lines, and onto one more when hovering made room for the delete button
  test('project rows keep one height, at rest and on hover', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const t = Date.now();
    const short = `Hub ${t}`;
    const long = `Weekend Board Games Hub Stats ${t}`;
    await createProject(page.request, short);
    await createProject(page.request, long);
    await page.goto('/admin-panel');
    const height = name => page.locator('.project-menu__item', { hasText: name })
      .evaluate(el => Math.round(el.getBoundingClientRect().height));
    const rest = await height(short);
    expect(await height(long), 'a long name at rest').toBe(rest);
    await page.locator('.project-menu__item', { hasText: long }).hover();
    expect(await height(long), 'a long name on hover').toBe(rest);
  });

  // Rows of cards placed by their top edge: [2, 2] is two rows of two
  const rowsOf = grid => grid.evaluate(g => {
    const tops = {};
    for (const c of g.children) if (c.offsetParent) tops[Math.round(c.getBoundingClientRect().top)] = (tops[Math.round(c.getBoundingClientRect().top)] || 0) + 1;
    return Object.values(tops);
  });

  // At 1024 px the title shrank to nothing, the settings button was cut off, the number cards fell into 3 + 1 and
  // 2 + 1, and every closed section took 110 px or more
  test('fits a laptop screen: whole title and controls, even rows of numbers, one-line closed sections', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const project = await createProject(page.request, `Laptop ${Date.now()}`);
    expect((await page.request.post(`/admin/projects/${project.id}/demo-data`, { data: { count: 100, timeScope: 7 } })).status()).toBe(200);
    await page.goto('/admin-panel');
    await page.locator('.project-menu__item', { hasText: project.name }).click();
    await expect(page.locator('#total-views')).not.toHaveText(/^(0|-|)$/, { timeout: 15_000 });
    // The header as a demo project has it, with Generate demo data too (only those names show it, and a project of
    // that name here would hide the sidebar's demo buttons from the other tests)
    await page.evaluate(() => { document.getElementById('generate-demo-btn').style.display = 'flex'; });

    const fit = await page.evaluate(() => ({
      title: document.querySelector('#active-title').getBoundingClientRect().width,
      settings: document.querySelector('#open-settings-btn').getBoundingClientRect().right,
      page: document.documentElement.scrollWidth,
      screen: innerWidth,
    }));
    expect(fit.title, 'the project name has room').toBeGreaterThan(150);
    expect(fit.settings, 'the settings button is on screen').toBeLessThanOrEqual(fit.screen);
    expect(fit.page, 'no sideways scrolling').toBeLessThanOrEqual(fit.screen);

    expect(await rowsOf(page.locator('[aria-label="Key metrics"]')), 'four cards: two rows of two').toEqual([2, 2]);
    expect(await rowsOf(page.locator('[aria-label="Extended metrics"]')), 'three cards: one row').toEqual([3]);

    const closed = page.locator('.dashboard-section[data-expanded="false"]');
    expect(await closed.count(), 'some sections start closed').toBeGreaterThan(0);
    for (const height of await closed.evaluateAll(all => all.map(s => s.getBoundingClientRect().height))) {
      expect(height, 'a closed section is a title and one line').toBeLessThan(90);
    }
  });

  // On a phone a bar list cut names at 80 px ("add_to_cart"), and a card with nothing to show stayed blank beside
  // its neighbour
  test('on a phone: whole names in a bar list, a line in an empty card, number cards two to a row', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const project = await createProject(page.request, `Phone ${Date.now()}`);
    const send = data => page.request.post('/collect', { headers: { 'X-Project-Key': project.apiKey }, data: { sessionId: 'phone-layout', path: '/', ...data } });
    for (const data of [{ type: 'pageview' }, { type: 'custom', eventName: 'newsletter_subscribe' },
      { type: 'outbound', eventName: 'outbound', targetUrl: 'https://partner.example.org/offer' }]) {
      const sent = await send(data);
      expect(sent.status(), await sent.text()).toBe(202);
    }
    await page.goto('/admin-panel');
    await page.evaluate(name => [...document.querySelectorAll('.project-menu__item')].find(e => e.dataset.name === name).click(), project.name);
    await expect(page.locator('#total-views')).toHaveText('1', { timeout: 15_000 });
    for (const inside of ['#outbound-section', '#chart-custom-events']) {
      const section = page.locator('.dashboard-section', { has: page.locator(inside) });
      if (await section.getAttribute('data-expanded') === 'false') await section.locator('.dashboard-section__header').click();
    }

    const downloads = page.locator('.chart-card', { has: page.locator('#chart-file-downloads') });
    await expect(downloads.locator('.chart-card__empty')).toHaveText('No file downloads in this period.');
    await expect(page.locator('#chart-file-downloads')).toBeHidden();

    const name = page.locator('.icon-bar-chart__name', { hasText: 'newsletter_subscribe' });
    await expect(name).toBeVisible();
    expect(await name.evaluate(el => el.scrollWidth - el.clientWidth), 'the whole name shows').toBeLessThanOrEqual(1);

    expect(await rowsOf(page.locator('[aria-label="Key metrics"]')), 'four cards: two rows of two').toEqual([2, 2]);
  });

  test('renders demo data, opens Raw events as an accessible dialog, and works in both themes', async ({ page, request }, testInfo) => {
    await loginViaApi(page.request);
    const project = await createProject(page.request);
    const demo = await page.request.post(`/admin/projects/${project.id}/demo-data`, { data: { count: 200, timeScope: 7 } });
    expect(demo.status()).toBe(200);

    await page.goto('/admin-panel');
    await page.locator('.project-menu__item', { hasText: project.name }).click();
    await expect(page.locator('#view-raw-events-btn')).toBeVisible();
    await expect(page.locator('#total-views')).not.toHaveText(/^(0|-|)$/, { timeout: 15_000 });

    // AI assistant referrals card (demo data includes assistant referrers)
    await expect(page.locator('#ai-referrals')).toHaveText(/^[0-9,]+$/, { timeout: 15_000 });
    await expect(page.locator('#ai-referrals-detail')).toContainText(/% of referred visits|No visits from/);

    // Privacy posture chip opens an accessible dialog with the three lists
    const chip = page.locator('#privacy-chip');
    await expect(chip).toContainText(/Standard · visitors forgotten after 1 day/);
    await chip.click();
    const privacyModal = page.locator('#privacy-modal');
    await expect(privacyModal).toHaveClass(/show/);
    await expect(privacyModal).toHaveAttribute('role', 'dialog');
    await expect(page.locator('#privacy-stored li')).toHaveCount(6);
    await expect(page.locator('#privacy-never li').first()).toContainText('IP address');
    await expect(page.locator('#privacy-forgotten')).toContainText('rotates every 1 day');
    await page.screenshot({ path: 'screenshots/privacy-modal.png' });
    await page.keyboard.press('Escape');
    await expect(privacyModal).not.toHaveClass(/show/);
    await expect(chip).toBeFocused();

    for (const theme of ['light', 'dark']) {
      const current = await page.evaluate(() => document.documentElement.getAttribute('data-theme') || 'light');
      if (current !== theme) await page.click('#theme-toggle');
      await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute('data-theme') || 'light')).toBe(theme);
      await page.screenshot({ path: testInfo.outputPath(`dashboard-${theme}.png`), fullPage: true });
      await page.screenshot({ path: `screenshots/dashboard-${theme}.png`, fullPage: true });
    }

    const trigger = page.locator('#view-raw-events-btn');
    await trigger.click();
    const modal = page.locator('#raw-events-modal');
    await expect(modal).toHaveClass(/show/);
    await expect(modal).toHaveAttribute('role', 'dialog');
    await expect(modal).toHaveAttribute('aria-modal', 'true');
    await expect(page.locator('#raw-events-tbody tr').first()).not.toContainText(/Loading|No events/);

    // Focus stays inside the dialog while tabbing
    for (let i = 0; i < 15; i++) {
      await page.keyboard.press('Tab');
      const inside = await page.evaluate(() => document.getElementById('raw-events-modal').contains(document.activeElement));
      expect(inside, `focus escaped the dialog on Tab #${i + 1}`).toBe(true);
    }
    await page.screenshot({ path: 'screenshots/raw-events-dark.png' });
    await page.keyboard.press('Escape');
    await expect(modal).not.toHaveClass(/show/);
    await expect(trigger).toBeFocused();
  });

  test('collapses the sidebar behind a menu button on a phone viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginViaUi(page);
    const sidebar = page.locator('#sidebar');
    await expect(page.locator('#menu-toggle')).toBeVisible();
    await expect(sidebar).not.toHaveClass(/open/);
    await expect(sidebar).not.toBeInViewport();
    await page.click('#menu-toggle');
    await expect(sidebar).toHaveClass(/open/);
    await expect(sidebar).toBeInViewport();
    await expect(page.locator('html')).toHaveJSProperty('scrollWidth', 390);
  });

  test('revenue, email reports and widgets come with every server, without a setting; webhooks are gone', async ({ page }) => {
    await loginViaApi(page.request);
    const project = await createProject(page.request);
    await page.request.post(`/admin/projects/${project.id}/demo-data`, { data: { count: 100, timeScope: 7 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));

    await page.goto('/admin-panel');
    await page.locator('.project-menu__item', { hasText: project.name }).click();
    await expect(page.locator('#total-views')).not.toHaveText(/^(0|-|)$/, { timeout: 15_000 });
    await expect(page.locator('[data-section="events"] h2')).toHaveText('Events & Revenue');
    await expect(page.locator('#revenue-section')).toBeAttached();
    await page.click('#open-settings-btn');
    await expect(page.locator('#manage-email-reports-btn')).toBeVisible();
    await expect(page.locator('#setting-project-widgets')).toBeAttached();
    await expect(page.locator('#manage-webhooks-btn')).toHaveCount(0);

    for (const path of ['revenue', 'email-reports', 'widgets']) {
      expect((await page.request.get(`/admin/projects/${project.id}/${path}`)).status(), path).toBe(200);
    }
    expect((await page.request.get(`/admin/projects/${project.id}/webhooks`)).status()).toBe(404);
    expect((await page.request.get('/admin/labs')).status()).toBe(404);
    expect(errors).toEqual([]);
  });

  test('Browsers: one row per browser, then the bots that were turned away; each card only as tall as its content', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const project = await createProject(page.request, `browsers ${Date.now()}`);
    const visits = [
      ['chrome-desktop', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36'],
      ['chrome-phone', 'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36'],
      ['chrome-older', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36'],
      ['safari-phone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1'],
      // A script's browser and a crawler: turned away, only counted
      ['headless', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/159.0.0.0 Safari/537.36'],
      ['crawler', 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'],
    ];
    for (const [session, agent] of visits) {
      const r = await page.request.post(`/collect?key=${project.apiKey}`, {
        headers: { 'User-Agent': agent, 'Content-Type': 'text/plain' },
        data: JSON.stringify({ path: '/', sessionId: session.padEnd(16, '-'), type: 'pageview' }),
      });
      expect(r.status(), session).toBe(202);
    }

    await page.goto('/admin-panel');
    await page.locator('.project-menu__item', { hasText: project.name }).click();
    // The loaded report's number: the card counts up to it, passing through the smaller ones
    const views = () => page.evaluate(() => Dashboard.state.data?.current?.totalViews);
    await expect.poll(views).toBe(4);
    await page.locator('[data-section="audience"] .dashboard-section__header').click();
    const card = page.locator('.chart-card', { has: page.locator('#chart-browsers') });
    await card.locator('.view-toggle__btn[data-view="bar"]').click();
    await expect(card.locator('.icon-bar-chart__name')).toHaveText(['Chrome', 'Safari', 'Bots']);
    expect(await card.locator('.icon-bar-chart__item').evaluateAll(rows => rows.map(r => r.dataset.value))).toEqual(['3', '1', '2']);
    await expect(card.locator('.icon-bar-chart__item').last().locator('i')).toHaveClass(/ri-robot-2-line/);

    // Filter by offers whole browsers, and no bots: there is nothing stored about them to narrow to
    await page.selectOption('#filter-dimension', 'browser');
    await expect.poll(() => page.$$eval('#filter-value option', os => os.slice(1).map(o => o.textContent))).toEqual(['Chrome (3)', 'Safari (1)']);
    await page.selectOption('#filter-value', 'Chrome');
    await expect.poll(views).toBe(3);
    await expect(card.locator('.icon-bar-chart__name')).toHaveText(['Chrome']);
    await page.selectOption('#filter-dimension', '');

    // The three cards share a row, but none is stretched to a taller neighbour: no empty space under the content
    await expect(card.locator('.icon-bar-chart__name')).toHaveText(['Chrome', 'Safari', 'Bots']);
    const emptyBelow = await page.$$eval('[data-section="audience"] .chart-card:has(.view-toggle)', cards => cards.map(c => {
      const last = c.lastElementChild.getBoundingClientRect().bottom;
      return Math.round(c.getBoundingClientRect().bottom - last - parseFloat(getComputedStyle(c).paddingBottom));
    }));
    for (const gap of emptyBelow) expect(gap).toBeLessThanOrEqual(2);
  });

  test('filter values, the country drill-down and the globe follow the data', async ({ page }) => {
    await loginViaApi(page.request);
    const project = await createProject(page.request);
    await page.request.post(`/admin/projects/${project.id}/demo-data`, { data: { count: 300, timeScope: 7 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('/admin-panel');
    await page.locator('.project-menu__item', { hasText: project.name }).click();
    await expect(page.locator('#total-views')).not.toHaveText(/^(0|-|)$/, { timeout: 15_000 });

    // "Filter by" values carry their counts
    await page.selectOption('#filter-dimension', 'browser');
    await expect.poll(() => page.locator('#filter-value option').count()).toBeGreaterThan(1);
    const options = await page.$$eval('#filter-value option', os => os.slice(1).map(o => o.textContent));
    for (const o of options) expect(o).toMatch(/\(\d+\)$/);
    // Countries filter by their code and read as names
    await page.selectOption('#filter-dimension', 'country');
    await expect.poll(() => page.locator('#filter-value option').count()).toBeGreaterThan(1);
    const countryOptions = await page.$$eval('#filter-value option', os => os.slice(1).map(o => [o.value, o.textContent]));
    for (const [code, text] of countryOptions) expect(text).toMatch(new RegExp(`^${COUNTRY_NAMES[code]} \\(\\d+\\)$`));
    await page.selectOption('#filter-dimension', '');

    // While drilled into a country, a period change still updates the other charts
    const points = () => page.evaluate(() => Object.values(Chart.instances).find(c => c.canvas.closest('#chart-timeseries') || c.canvas.id === 'chart-timeseries')?.data.labels.length);
    const report24h = () => page.waitForResponse(r => r.url().includes('/report/comparison') && r.url().includes('filter=24h'));
    const country = await page.evaluate(() => Dashboard.state.data.current.countries[0].label);
    await page.evaluate(c => Dashboard.drillDownToCountry(c), country);
    await expect(page.locator('#geo-title')).toHaveText(`Regions in ${COUNTRY_NAMES[country]}`);
    await Promise.all([report24h(), page.selectOption('#time-filter', '24h')]);
    // One point an hour, empty hours included: the last 24 and the current one
    await expect.poll(points).toBe(25);
    await expect(page.locator('#geo-title')).toHaveText(`Regions in ${COUNTRY_NAMES[country]}`);

    // The globe loads its pinned scripts (a wrong integrity hash would refuse them) and its map, and draws
    await page.locator('#geo-back-btn').dispatchEvent('click');
    await page.locator('#geo-view-toggle [data-view="globe"]').dispatchEvent('click');
    await expect.poll(() => page.evaluate(() => typeof window.d3?.geoOrthographicRaw), { timeout: 20_000 }).toBe('function');
    await expect.poll(() => page.evaluate(() => GlobeManager.lastFrame?.mode)).toBe('globe');
    expect(errors).toEqual([]);
  });

  // The globe once had its own ranges (5 minutes to a day), kept the last picture when a range had no visits and
  // drew made-up cities on a demo project, so it never agreed with the bars next to it
  test('the globe shows the same period and the same countries as the bars, and an empty range is an empty globe', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const project = await createProject(page.request, `globe period ${Date.now()}`);
    await page.request.post(`/admin/projects/${project.id}/demo-data`, { data: { count: 400, timeScope: 30 } });
    await page.goto('/admin-panel');
    await page.locator('.project-menu__item', { hasText: project.name }).click();
    await expect(page.locator('#total-views')).not.toHaveText(/^(0|-|)$/, { timeout: 15_000 });
    await page.click('[aria-controls="section-audience-content"]');
    const globeFor = (part) => page.waitForResponse(r => r.url().includes(`/projects/${project.id}/globe`) && r.url().includes(part));
    const [first] = await Promise.all([globeFor('range=period&filter=7d'), page.locator('#geo-view-toggle [data-view="globe"]').click()]);
    await expect.poll(() => page.evaluate(() => GlobeManager.lastFrame?.mode), { timeout: 20_000 }).toBe('globe');

    // Page views per country on the globe, against the bars' numbers for the same period
    const perCountry = (places) => Object.fromEntries(Object.entries(places.reduce((sum, p) => ({ ...sum, [p.country]: (sum[p.country] || 0) + p.count }), {})).sort());
    const bars = () => page.evaluate(() => Object.fromEntries(Dashboard.state.data.current.countries.map(c => [c.label, c.value]).sort()));
    const drawn = () => page.evaluate(() => GlobeManager.data.map(p => ({ country: p.country, count: p.count })));
    expect(perCountry((await first.json()).visitors)).toEqual(await bars());
    await expect.poll(async () => perCountry(await drawn())).toEqual(await bars());
    await expect(page.locator('#globe-range-period')).toHaveText('Last 7 days');
    await expect(page.locator('#globe-range-period')).toHaveClass(/active/);

    // A new period at the top: the globe asks again and carries its name
    const [month] = await Promise.all([globeFor('range=period&filter=30d'), page.selectOption('#time-filter', '30d')]);
    const monthPlaces = (await month.json()).visitors;
    await expect(page.locator('#globe-range-period')).toHaveText('Last 30 days');
    await expect.poll(async () => perCountry(await drawn())).toEqual(perCountry(monthPlaces));
    expect(perCountry(monthPlaces)).toEqual(await bars());
    expect(monthPlaces.reduce((n, p) => n + p.count, 0)).toBeGreaterThan((await first.json()).visitors.reduce((n, p) => n + p.count, 0));

    // Filter by a country: only that country is on the globe
    const country = Object.keys(await bars())[0];
    await page.selectOption('#filter-dimension', 'country');
    const [narrowed] = await Promise.all([globeFor(`dimension=country&value=${country}`), page.selectOption('#filter-value', country)]);
    expect(Object.keys(perCountry((await narrowed.json()).visitors))).toEqual([country]);
    await expect.poll(async () => Object.keys(perCountry(await drawn()))).toEqual([country]);
    await page.selectOption('#filter-dimension', '');

    // Live is the last 5 minutes. The demo visits are older, so the globe is empty: no leftovers, no made-up cities
    const [live] = await Promise.all([globeFor('range=realtime'), page.locator('.globe-range-btn[data-range="realtime"]').click()]);
    expect((await live.json()).visitors).toEqual([]);
    await expect.poll(drawn).toEqual([]);
    await expect(page.locator('#globe-canvas canvas')).toHaveAttribute('aria-label', /no visitors in this period/);
    // and back
    await page.locator('#globe-range-period').click();
    await expect.poll(async () => (await drawn()).length).toBeGreaterThan(0);

    // The live counter and feed say the same: nobody right now, also on a project named like the demo one
    await page.evaluate(() => { Dashboard.state.currentProjectName = 'Demo project'; return Promise.all([Dashboard.updateRealtimeCount(), Dashboard.updateLiveFeed()]); });
    await expect(page.locator('#realtime-number')).toHaveText('0');
    await expect(page.locator('#live-feed')).toHaveText('No recent activity');
  });

  // The old WebGL globe drew labels and columns in the scene, so zooming in blew them up and blurred the photo
  test('the globe stays sharp and readable when zoomed, and unfolds into a flat map and back', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const project = await createProject(page.request, `globe ${Date.now()}`);
    await page.request.post(`/admin/projects/${project.id}/demo-data`, { data: { count: 50, timeScope: 7 } });
    await page.goto('/admin-panel');
    await page.locator('.project-menu__item', { hasText: project.name }).click();
    await page.click('[aria-controls="section-audience-content"]');
    await page.locator('#geo-view-toggle [data-view="globe"]').click();
    await expect.poll(() => page.evaluate(() => GlobeManager.lastFrame?.mode), { timeout: 20_000 }).toBe('globe');

    // Two places in Europe, the globe turned to face them and held still
    await page.evaluate(() => {
      GlobeManager.stopPolling(); // so live data cannot replace them
      GlobeManager.update([
        { lat: 51.5074, lng: -0.1278, city: 'London', country: 'United Kingdom', count: 8 },
        { lat: 48.8566, lng: 2.3522, city: 'Paris', country: 'France', count: 9 },
      ]);
      GlobeManager.lookAt(1, 50);
    });
    const frame = () => page.evaluate(() => GlobeManager.lastFrame);
    await expect.poll(async () => (await frame()).labels.length).toBe(2);

    // Drawn at the screen's real resolution
    const canvas = await page.locator('#globe-canvas canvas').evaluate(c => ({ w: c.width, cw: c.clientWidth, h: c.height, ch: c.clientHeight, dpr: devicePixelRatio }));
    expect(canvas.w).toBe(Math.round(canvas.cw * canvas.dpr));
    expect(canvas.h).toBe(Math.round(canvas.ch * canvas.dpr));
    await expect(page.locator('#globe-canvas canvas')).toHaveAttribute('aria-label', /Paris 9, London 8/);

    // Zooming in spreads the places apart but leaves markers and labels at the same size
    await page.locator('#globe-canvas canvas').scrollIntoViewIfNeeded();
    const before = await frame();
    const box = await page.locator('#globe-canvas canvas').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.keyboard.down('Control'); // a plain scroll moves the page
    for (let i = 0; i < 7; i++) await page.mouse.wheel(0, -100);
    await page.keyboard.up('Control');
    await expect.poll(async () => (await frame()).zoom).toBeGreaterThan(3.5);
    // Once still, the detailed coastlines and borders replace the coarse ones
    expect(before.map).toBe('coarse');
    await expect.poll(async () => (await frame()).map).toBe('fine');
    const after = await frame();
    const spread = f => Math.hypot(f.markers[0].x - f.markers[1].x, f.markers[0].y - f.markers[1].y);
    expect(spread(after)).toBeGreaterThan(spread(before) * 3);
    expect(after.markers.map(m => m.r)).toEqual(before.markers.map(m => m.r));
    expect(after.labels.map(l => l.size)).toEqual(before.labels.map(l => l.size));

    // Unfold into a flat map, with the hint, and fold back
    const unfold = page.locator('#globe-unfold-btn');
    await expect(unfold).toHaveText('Unfold');
    await expect(unfold).toHaveAttribute('title', /Flat-earthers/);
    await unfold.click();
    await expect.poll(async () => (await frame()).alpha).toBe(1);
    expect((await frame()).mode).toBe('flat');
    await expect(page.locator('#globe-flat-pill')).toHaveText('Flat-earth mode');
    await expect(unfold).toHaveText('Fold back');
    await unfold.click();
    await expect.poll(async () => (await frame()).alpha).toBe(0);
    expect((await frame()).mode).toBe('globe');
    await expect(page.locator('#globe-flat-pill')).toBeHidden();
  });

  test('cities light up as you zoom in, without covering visitor places or the buttons', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const project = await createProject(page.request, `globe cities ${Date.now()}`);
    await page.request.post(`/admin/projects/${project.id}/demo-data`, { data: { count: 50, timeScope: 7 } });
    await page.goto('/admin-panel');
    await page.locator('.project-menu__item', { hasText: project.name }).click();
    await page.click('[aria-controls="section-audience-content"]');
    await page.locator('#geo-view-toggle [data-view="globe"]').click();
    await expect.poll(() => page.evaluate(() => GlobeManager.lastFrame?.mode), { timeout: 20_000 }).toBe('globe');
    await page.evaluate(() => {
      GlobeManager.stopPolling();
      GlobeManager.update([
        { lat: 51.5074, lng: -0.1278, city: 'London', country: 'United Kingdom', count: 8 },
        { lat: 48.8566, lng: 2.3522, city: 'Paris', country: 'France', count: 9 },
        { lat: 52.52, lng: 13.405, city: 'Berlin', country: 'Germany', count: 6 },
      ]);
      GlobeManager.lookAt(10, 48);
    });
    const frame = () => page.evaluate(() => GlobeManager.lastFrame);
    await expect.poll(async () => (await frame()).labels.length).toBe(3);

    // Whole globe: a few of the biggest cities, and only capitals carry a name
    const whole = await frame();
    expect(whole.cities.length).toBeGreaterThan(2);
    expect(whole.cities.length).toBeLessThan(30);
    const capitals = await page.evaluate(() => GlobeManager.cities.filter(c => c[4] === 1).map(c => c[0]));
    // English names, not local spellings
    const names = await page.evaluate(() => GlobeManager.cities.map(c => c[0]));
    expect(names).toContain('Copenhagen');
    expect(names).not.toContain('København');
    expect(names.filter(n => /\s{2}/.test(n)), 'no double spaces').toEqual([]);
    const named = whole.cities.filter(c => c.label).map(c => c.name);
    expect(named.length).toBeGreaterThan(0);
    for (const name of named) expect(capitals, `${name} is named, so it is a capital`).toContain(name);

    // Zoomed in on Europe: many more
    await page.evaluate(() => { GlobeManager.setZoom(5); GlobeManager.lookAt(10, 48); });
    await expect.poll(async () => (await frame()).cities.length).toBeGreaterThan(20);
    const zoomed = await frame();

    // Nothing of a city covers a visitor marker or label, the range selector or the Unfold button
    const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
    const ui = await page.evaluate(() => {
      const c = GlobeManager.canvas.getBoundingClientRect();
      return ['#globe-range-selector', '#globe-zoom', '#globe-unfold-btn'].map(s => {
        const r = document.querySelector(s).getBoundingClientRect();
        return { name: s, x: r.left - c.left, y: r.top - c.top, w: r.width, h: r.height };
      });
    });
    const visitors = [
      ...zoomed.markers.map(m => ({ name: m.key, x: m.x - m.r, y: m.y - m.r, w: 2 * m.r, h: 2 * m.r })),
      ...zoomed.labels.map(l => ({ name: l.text, x: l.x, y: l.y, w: l.w, h: l.size + 4 })),
    ];
    for (const city of zoomed.cities) {
      const boxes = [{ x: city.x - 3, y: city.y - 3, w: 6, h: 6 }, ...(city.label ? [city.label] : [])];
      for (const box of boxes) {
        for (const other of [...visitors, ...ui]) expect(overlap(box, other), `${city.name} against ${other.name}`).toBe(false);
      }
    }
    // Visitor labels keep clear of the buttons too
    for (const label of visitors.slice(zoomed.markers.length)) {
      for (const button of ui) expect(overlap(label, button), `${label.name} against ${button.name}`).toBe(false);
    }
  });

  // Halfway, the view reaches past the far side; the outline used to jump across the card and fill only a band
  test('halfway through unfolding, the ocean fills the whole map', async ({ page }) => {
    await page.clock.setFixedTime(new Date(`${new Date().toISOString().slice(0, 10)}T14:00:00Z`)); // daylight there
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const project = await createProject(page.request, `globe half ${Date.now()}`);
    await page.request.post(`/admin/projects/${project.id}/demo-data`, { data: { count: 50, timeScope: 7 } });
    await page.goto('/admin-panel');
    await page.locator('.project-menu__item', { hasText: project.name }).click();
    await page.click('[aria-controls="section-audience-content"]');
    await page.locator('#geo-view-toggle [data-view="globe"]').click();
    await expect.poll(() => page.evaluate(() => GlobeManager.lastFrame?.mode), { timeout: 20_000 }).toBe('globe');
    await page.evaluate(() => {
      GlobeManager.stopPolling();
      GlobeManager.update([]);
      clearTimeout(GlobeManager.idleTimer);
      GlobeManager.spinning = false;
      GlobeManager.view = { alpha: 0.5, zoom: 1, panY: 0, rotate: [-10, -5] };
      GlobeManager.requestDraw();
    });
    await expect.poll(() => page.evaluate(() => GlobeManager.lastFrame.mode)).toBe('unfolding');
    // Open sea in the middle of a graticule cell, north and south of where the band ended
    const pixels = await page.evaluate(() => [[-35, 45], [-25, -45]].map(([lng, lat]) => {
      const [x, y] = GlobeManager.projection([lng, lat]);
      const dpr = GlobeManager.size.dpr;
      return [...GlobeManager.canvas.getContext('2d').getImageData(Math.round(x * dpr), Math.round(y * dpr), 1, 1).data];
    }));
    const ocean = await page.evaluate(() => Utils.token('--globe-ocean').match(/\w\w/g).map(h => parseInt(h, 16)));
    for (const [r, g, b, a] of pixels) {
      expect(a, 'drawn, not see-through').toBe(255);
      expect(Math.max(Math.abs(r - ocean[0]), Math.abs(g - ocean[1]), Math.abs(b - ocean[2])), 'the ocean colour').toBeLessThanOrEqual(3);
    }
  });

  // A new project with demo visits and its globe open, showing the given places instead of the live ones
  async function openGlobe(page, name, places) {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const project = await createProject(page.request, `${name} ${Date.now()}`);
    await page.request.post(`/admin/projects/${project.id}/demo-data`, { data: { count: 50, timeScope: 7 } });
    await page.goto('/admin-panel');
    await page.locator('.project-menu__item', { hasText: project.name }).click();
    await page.click('[aria-controls="section-audience-content"]');
    await page.locator('#geo-view-toggle [data-view="globe"]').click();
    await expect.poll(() => page.evaluate(() => GlobeManager.lastFrame?.mode), { timeout: 20_000 }).toBe('globe');
    await page.evaluate((places) => { GlobeManager.stopPolling(); GlobeManager.update(places); }, places);
    await page.locator('#globe-canvas canvas').scrollIntoViewIfNeeded();
    return () => page.evaluate(() => GlobeManager.lastFrame);
  }

  const PLACES = {
    london: { lat: 51.5074, lng: -0.1278, city: 'London', country: 'GB', count: 8 },
    paris: { lat: 48.8566, lng: 2.3522, city: 'Paris', country: 'FR', count: 9 },
    nairobi: { lat: -1.2921, lng: 36.8219, city: 'Nairobi', country: 'KE', count: 3 },
    lima: { lat: -12.0464, lng: -77.0428, city: 'Lima', country: 'PE', count: 1 },
  };
  const at = (date, time) => new Date(`${date.toISOString().slice(0, 10)}T${time}Z`);

  test('a plain scroll moves the page past the globe; Ctrl + scroll, the buttons and the keys zoom and turn it', async ({ page }) => {
    const frame = await openGlobe(page, 'globe zoom', [PLACES.london, PLACES.paris]);
    const canvas = page.locator('#globe-canvas canvas');
    const box = await canvas.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);

    // A plain scroll scrolls the page, leaves the zoom alone and says how to zoom
    await page.mouse.wheel(0, 200);
    await expect.poll(async () => (await canvas.boundingBox()).y).toBeLessThan(box.y);
    expect((await frame()).zoom).toBe(1);
    await expect(page.locator('#globe-hint')).toHaveText(/^Hold (⌘|Ctrl) and scroll to zoom$/);
    await expect(page.locator('#globe-hint')).toBeHidden({ timeout: 3000 });

    // With Ctrl held (what a trackpad pinch sends) the scroll zooms
    const moved = await canvas.boundingBox();
    await page.mouse.move(moved.x + moved.width / 2, moved.y + moved.height / 2);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -500);
    await page.keyboard.up('Control');
    await expect.poll(async () => (await frame()).zoom).toBeGreaterThan(2);
    const zoom = (await frame()).zoom;

    // The buttons
    await page.click('#globe-zoom-in');
    await expect.poll(async () => (await frame()).zoom).toBeCloseTo(zoom * 1.5, 5);
    await page.click('#globe-zoom-out');
    await expect.poll(async () => (await frame()).zoom).toBeCloseTo(zoom, 5);

    // The keys, once the globe has focus
    await expect(canvas).toHaveAttribute('tabindex', '0');
    await expect(canvas).toHaveAttribute('aria-label', /Arrow keys turn it; plus and minus zoom\.$/);
    await canvas.focus();
    const [lng, lat] = (await frame()).rotate;
    await page.keyboard.press('ArrowRight');
    await expect.poll(async () => (await frame()).rotate[0]).toBeCloseTo(lng - 10 / zoom, 5);
    await page.keyboard.press('ArrowUp');
    await expect.poll(async () => (await frame()).rotate[1]).toBeCloseTo(lat - 10 / zoom, 5);
    await page.keyboard.press('+');
    await expect.poll(async () => (await frame()).zoom).toBeCloseTo(zoom * 1.25, 5);
    await page.keyboard.press('-');
    await expect.poll(async () => (await frame()).zoom).toBeCloseTo(zoom, 5);
  });

  test('on a touch screen one finger scrolls the page past the globe, two fingers turn and pinch it, a tap zooms on a place', async ({ browser }) => {
    // GitHub's Linux runner ignores Chrome's synthetic touch scroll (the page does not move at all), so this runs
    // only where a real compositor handles it
    test.skip(!!process.env.CI, 'synthetic touch gestures do not scroll in headless Chrome on the CI runner');
    const context = await browser.newContext({ hasTouch: true, viewport: { width: 1024, height: 768 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const frame = await openGlobe(page, 'globe touch', [PLACES.london, PLACES.paris]);
    const canvas = page.locator('#globe-canvas canvas');
    await expect(canvas).toHaveCSS('touch-action', 'pan-x pan-y');
    const cdp = await context.newCDPSession(page);
    const box = await canvas.boundingBox();
    const middle = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
    const before = await frame();

    // One finger: the page scrolls, the globe stays put and says how to move it
    await cdp.send('Input.synthesizeScrollGesture', { ...middle, yDistance: -250, gestureSourceType: 'touch', speed: 1200 });
    await expect.poll(async () => (await canvas.boundingBox()).y).toBeLessThan(box.y - 100);
    expect((await frame()).rotate).toEqual(before.rotate);
    expect((await frame()).zoom).toBe(1);
    await expect(page.locator('#globe-hint')).toHaveText('Use two fingers to move the globe');

    // Two fingers moving together turn it, without scrolling the page
    const moved = await canvas.boundingBox();
    const cx = Math.round(moved.x + moved.width / 2);
    const cy = Math.round(moved.y + moved.height / 2);
    const fingers = (dx) => [{ x: cx - 40 + dx, y: cy, id: 1 }, { x: cx + 40 + dx, y: cy, id: 2 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(0) });
    for (let dx = 10; dx <= 80; dx += 10) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(dx) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(async () => (await frame()).rotate[0]).toBeGreaterThan(before.rotate[0] + 10);
    expect((await canvas.boundingBox()).y).toBeCloseTo(moved.y, 0);

    // Pinching out zooms in
    await cdp.send('Input.synthesizePinchGesture', { x: cx, y: cy, scaleFactor: 2, gestureSourceType: 'touch' });
    await expect.poll(async () => (await frame()).zoom).toBeGreaterThan(1.5);

    // A tap on a place still zooms in on it
    await page.evaluate(() => { GlobeManager.view.zoom = 1; GlobeManager.view.rotate = [0, -50]; GlobeManager.requestDraw(); });
    await expect.poll(async () => (await frame()).zoom).toBe(1);
    const paris = (await frame()).markers.find((m) => m.key === 'Paris');
    const now = await canvas.boundingBox();
    await page.touchscreen.tap(now.x + paris.x, now.y + paris.y);
    await expect.poll(async () => (await frame()).zoom).toBeGreaterThan(1.5);
    await context.close();
  });

  test('visitor labels and city names stay inside the card at any zoom', async ({ page }) => {
    const europe = [
      ['Glasgow', 55.8642, -4.2518, 11], ['Manchester', 53.4808, -2.2426, 7], ['Hamburg', 53.5511, 9.9937, 7],
      ['Munich', 48.1351, 11.582, 17], ['Rome', 41.9028, 12.4964, 16], ['Naples', 40.8518, 14.2681, 14],
      ['Seville', 37.3891, -5.9845, 8], ['Zaragoza', 41.6488, -0.8891, 4], ['Lisbon', 38.7223, -9.1393, 5],
      ['Oslo', 59.9139, 10.7522, 6], ['Athens', 37.9838, 23.7275, 7], ['Warsaw', 52.2297, 21.0122, 5],
    ].map(([city, lat, lng, count]) => ({ city, lat, lng, count, country: '' }));
    const frame = await openGlobe(page, 'globe edges', [PLACES.london, PLACES.paris, ...europe]);
    const inside = async (view) => {
      const f = await frame();
      const { w, h } = await page.evaluate(() => GlobeManager.size);
      const boxes = [
        ...f.labels.map(l => ({ name: l.text, x: l.x, y: l.y, w: l.w, h: l.size + 4 })),
        ...f.cities.filter(c => c.label).map(c => ({ name: c.name, ...c.label })),
      ];
      expect(boxes.length, `${view}: something is named`).toBeGreaterThan(0);
      for (const b of boxes) {
        expect(b.x >= 0 && b.y >= 0 && b.x + b.w <= w + 0.5 && b.y + b.h <= h + 0.5, `${view}: ${b.name} at ${b.x},${b.y}`).toBe(true);
      }
    };
    await page.evaluate(() => GlobeManager.lookAt(12, 48));
    await expect.poll(async () => (await frame()).labels.length).toBeGreaterThan(0);
    await inside('whole globe');
    // Zoomed in so that Glasgow and Seville sit at the card's top and bottom edges
    await page.evaluate(() => { GlobeManager.setZoom(6.8); GlobeManager.lookAt(12, 48); });
    await expect.poll(async () => (await frame()).zoom).toBe(6.8);
    await inside('zoomed on Europe');
    await page.evaluate(() => { GlobeManager.setZoom(1); });
    await page.click('#globe-unfold-btn');
    await expect.poll(async () => (await frame()).mode).toBe('flat');
    await inside('flat');
  });

  test('clicking a place zooms in on it, or on the middle of a clump, on the globe and the flat map', async ({ page }) => {
    const frame = await openGlobe(page, 'globe click', [PLACES.london, PLACES.paris, PLACES.nairobi]);
    const box = await page.locator('#globe-canvas canvas').boundingBox();
    const clickPlace = async (key) => {
      const m = (await frame()).markers.find(marker => marker.key === key);
      await page.mouse.click(box.x + m.x, box.y + m.y);
    };
    const facing = async () => { const [lng, lat] = (await frame()).rotate; return [((-lng % 360) + 540) % 360 - 180, -lat]; };
    // Wait for a frame drawn after each turn, or a click aims at where a place was
    await page.evaluate(() => GlobeManager.lookAt(10, 25));
    await expect.poll(async () => (await facing()).map(Math.round)).toEqual([10, 25]);
    await expect.poll(async () => (await frame()).markers.length).toBe(3);

    // London and Paris are a few pixels apart on the whole globe: a click on either zooms to between them
    await clickPlace('London');
    await expect.poll(async () => (await frame()).zoom).toBeCloseTo(2.5, 5);
    await expect.poll(async () => (await facing()).map(v => Math.round(v * 10) / 10)).toEqual([1.1, 50.2]);

    // Nairobi stands alone: a click zooms in on it
    await page.evaluate(() => GlobeManager.lookAt(30, 5));
    await expect.poll(async () => (await facing()).map(Math.round)).toEqual([30, 5]);
    await expect.poll(async () => (await frame()).markers.some(m => m.key === 'Nairobi')).toBe(true);
    await clickPlace('Nairobi');
    await expect.poll(async () => (await frame()).zoom).toBeCloseTo(5, 5);
    await expect.poll(async () => (await facing()).map(v => Math.round(v * 10) / 10)).toEqual([36.8, -1.3]);

    // On the flat map the place moves to the middle of the card
    await page.evaluate(() => GlobeManager.setZoom(1));
    await page.click('#globe-unfold-btn');
    await expect.poll(async () => (await frame()).mode).toBe('flat');
    await clickPlace('Nairobi');
    await expect.poll(async () => (await frame()).zoom).toBeCloseTo(2, 5);
    await expect.poll(() => page.evaluate(() => {
      const [x, y] = GlobeManager.projection([36.8219, -1.2921]);
      return Math.hypot(x - GlobeManager.size.w / 2, y - GlobeManager.size.h / 2);
    })).toBeLessThan(1);
  });

  test('the flat map leaves out Antarctica and fills the card', async ({ page }) => {
    const frame = await openGlobe(page, 'globe crop', [PLACES.london]);
    await page.click('#globe-unfold-btn');
    await expect.poll(async () => (await frame()).mode).toBe('flat');
    const fit = await page.evaluate(() => {
      const p = GlobeManager.projection;
      const { w, h } = GlobeManager.size;
      return { w, h, left: p([-179.9, 0])[0], right: p([179.9, 0])[0], top: p([0, 84])[1], bottom: p([0, -58])[1] };
    });
    // From 58° south to 84° north, edge to edge, inside the card's 12 px margin and touching it on one side
    expect(fit.left).toBeGreaterThan(11.5);
    expect(fit.right).toBeLessThan(fit.w - 11.5);
    expect(fit.top).toBeGreaterThan(11.5);
    expect(fit.bottom).toBeLessThan(fit.h - 11.5);
    expect(Math.min(fit.left - 12, fit.w - 12 - fit.right, fit.top - 12, fit.h - 12 - fit.bottom)).toBeLessThan(1);
    // and centred
    expect(Math.abs((fit.top + fit.bottom) / 2 - fit.h / 2)).toBeLessThan(1);
  });

  const pixelAt = (page, lng, lat) => page.evaluate(([lng, lat]) => {
    const [x, y] = GlobeManager.projection([lng, lat]);
    const dpr = GlobeManager.size.dpr;
    return [...GlobeManager.canvas.getContext('2d').getImageData(Math.round(x * dpr), Math.round(y * dpr), 1, 1).data];
  }, [lng, lat]);
  const tokenRgb = (page, name) => page.evaluate((name) => Utils.token(name).match(/\w\w/g).map(h => parseInt(h, 16)), name);
  const distance = (a, b) => Math.max(...[0, 1, 2].map(i => Math.abs(a[i] - b[i])));

  test('countries with visitors are shaded, busier ones stronger', async ({ page }) => {
    await page.clock.setFixedTime(at(new Date(), '18:00:00')); // the Americas in daylight, whatever the season
    const frame = await openGlobe(page, 'globe countries', [
      { lat: 40.7128, lng: -74.006, city: 'New York', country: 'US', count: 40 },
      { lat: 59.3293, lng: 18.0686, city: 'Stockholm', country: 'Sweden', count: 10 }, // demo visits name the country
      { lat: -23.5505, lng: -46.6333, city: 'São Paulo', country: 'BR', count: 1 },
    ]);
    await page.click('#globe-unfold-btn');
    await expect.poll(async () => (await frame()).mode).toBe('flat');
    expect(Object.fromEntries((await frame()).countries)).toEqual({ 840: 40, 752: 10, '076': 1 });

    const land = await tokenRgb(page, '--globe-land');
    const shade = async (lng, lat) => distance(await pixelAt(page, lng, lat), land);
    const [unitedStates, brazil, canada] = [await shade(-98.5, 38.5), await shade(-50, -10), await shade(-110, 56)];
    expect(canada, 'a country without visitors keeps the land colour').toBeLessThanOrEqual(3);
    expect(brazil, 'one visit: a light shade').toBeGreaterThan(canada + 5);
    expect(unitedStates, 'the busiest country: the strongest shade').toBeGreaterThan(brazil + 10);
  });

  test('the side of the Earth where it is night is shaded, and its cities are lit', async ({ page }) => {
    await page.clock.setFixedTime(at(new Date(), '14:00:00')); // the sun over the Atlantic, night over the Pacific
    const frame = await openGlobe(page, 'globe night', []);

    // The sun at the 2026 solstices, to within a degree
    const [june, december] = await page.evaluate(() => [
      GlobeManager.sunPosition(new Date('2026-06-21T12:00:00Z')), GlobeManager.sunPosition(new Date('2026-12-21T12:00:00Z')),
    ]);
    expect(june[1]).toBeCloseTo(23.44, 0);
    expect(Math.abs(june[0])).toBeLessThan(1.5);
    expect(december[1]).toBeCloseTo(-23.44, 0);
    expect(Math.abs(december[0])).toBeLessThan(1.5);

    await page.click('#globe-unfold-btn');
    await expect.poll(async () => (await frame()).mode).toBe('flat');
    expect(await page.evaluate(() => [GlobeManager.isNight(155, 5), GlobeManager.isNight(-35, 5)])).toEqual([true, false]);
    // Open sea in the Atlantic (day) keeps the ocean colour; in the western Pacific (night) it is darker
    const ocean = await tokenRgb(page, '--globe-ocean');
    const sum = (p) => p[0] + p[1] + p[2];
    const day = await pixelAt(page, -35, 5);
    const night = await pixelAt(page, 155, 5);
    expect(distance(day, ocean)).toBeLessThanOrEqual(3);
    expect(sum(night)).toBeLessThan(sum(ocean) - 30);
    // Cities in the dark are lit, the others are not
    const cities = (await frame()).cities;
    expect(cities.some(c => c.lit)).toBe(true);
    expect(cities.some(c => !c.lit)).toBe(true);
  });

  test('in real-time, a place with a new visit flashes once', async ({ page }) => {
    const frame = await openGlobe(page, 'globe flash', []);
    const key = (p) => `${p.lat},${p.lng}`;
    await page.evaluate((places) => {
      GlobeManager.currentRange = 'realtime';
      GlobeManager.previous = null;
      GlobeManager.flashes.clear();
      GlobeManager.update([places.london, places.paris]);
      GlobeManager.lookAt(0, 30);
    }, PLACES);
    expect(await page.evaluate(() => GlobeManager.flashes.size), 'nothing flashes at the start').toBe(0);

    // London gets another visit and Lima its first; Paris stays the same
    await page.evaluate((places) => GlobeManager.update([{ ...places.london, count: 9 }, places.paris, places.lima]), PLACES);
    await expect.poll(async () => (await frame()).flashes.sort()).toEqual([key(PLACES.london), key(PLACES.lima)].sort());
    // once
    await expect.poll(async () => (await frame()).flashes, { timeout: 4000 }).toEqual([]);
  });

  test('with reduced motion the globe holds still and unfolds at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const project = await createProject(page.request, `globe still ${Date.now()}`);
    await page.request.post(`/admin/projects/${project.id}/demo-data`, { data: { count: 50, timeScope: 7 } });
    await page.goto('/admin-panel');
    await page.locator('.project-menu__item', { hasText: project.name }).click();
    await page.click('[aria-controls="section-audience-content"]');
    await page.locator('#geo-view-toggle [data-view="globe"]').click();
    await expect.poll(() => page.evaluate(() => GlobeManager.lastFrame?.mode), { timeout: 20_000 }).toBe('globe');
    const rotation = () => page.evaluate(() => GlobeManager.lastFrame.rotate.join());
    const start = await rotation();
    await page.waitForTimeout(800);
    expect(await rotation(), 'no auto-rotation').toBe(start);
    await page.locator('#globe-unfold-btn').click();
    expect(await page.evaluate(() => GlobeManager.lastFrame.alpha), 'unfolded in one step').toBe(1);
    // and new visits don't flash
    const flashes = await page.evaluate(() => {
      GlobeManager.currentRange = 'realtime';
      GlobeManager.previous = null;
      GlobeManager.update([{ lat: 51.5, lng: -0.1, city: 'London', country: 'GB', count: 1 }]);
      GlobeManager.update([{ lat: 51.5, lng: -0.1, city: 'London', country: 'GB', count: 2 }]);
      return GlobeManager.flashes.size;
    });
    expect(flashes).toBe(0);
  });

  test('clicking a country lists all of its page views by region, not only the latest visits', async ({ page }) => {
    await loginViaApi(page.request);
    const project = await createProject(page.request, `Regions ${Date.now()}`);
    await page.request.post(`/admin/projects/${project.id}/demo-data`, { data: { count: 400, timeScope: 7 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('/admin-panel');
    await page.locator('.project-menu__item', { hasText: project.name }).click();
    // The report itself, not the loading placeholder in the views card
    await expect.poll(() => page.evaluate(() => Dashboard.state.data.current?.countries?.length ?? 0), { timeout: 15_000 }).toBeGreaterThan(4);
    await page.click('[aria-controls="section-audience-content"]');

    const geo = page.locator('.card', { has: page.locator('#geo-title') });
    const countries = await page.evaluate(() => Dashboard.state.data.current.countries);
    // Every demo page view has a region, so a country's regions add up to its page views
    for (const country of countries.slice(0, 5)) {
      const row = geo.locator(`.icon-bar-chart__item[data-label="${country.label}"]`);
      await expect(row.locator('.icon-bar-chart__name')).toHaveText(COUNTRY_NAMES[country.label]);
      await row.click();
      await expect(page.locator('#geo-title')).toHaveText(`Regions in ${COUNTRY_NAMES[country.label]}`);
      const more = geo.getByRole('button', { name: /Show \d+ more/ });
      if (await more.count()) await more.click();
      const regions = await geo.locator('.icon-bar-chart__item').evaluateAll(items => items.map(i => Number(i.dataset.value)));
      expect(regions.length, country.label).toBeGreaterThan(0);
      expect(regions.reduce((sum, v) => sum + v, 0), country.label).toBe(country.value);
      await page.click('#geo-back-btn');
      await expect(page.locator('#geo-title')).toHaveText('Geographic distribution');
    }
    expect(errors).toEqual([]);
  });

  test('Filter by lists the values of the report on screen, and keeps a chosen value only while the report has it', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const stamp = Date.now();
    const site = await createProject(page.request, `Filter site ${stamp}`);
    await page.request.post(`/admin/projects/${site.id}/demo-data`, { data: { count: 300, timeScope: 20 } });
    expect((await page.request.post('/admin/projects', { data: { name: `Filter app ${stamp}`, domain: 'com.example.filter', kind: 'app' } })).status()).toBe(201);
    const app = (await (await page.request.get('/admin/projects')).json()).find(p => p.name === `Filter app ${stamp}`);
    await page.request.post(`/admin/projects/${app.id}/demo-data`, { data: { count: 300, timeScope: 20 } });

    const reportOf = (id, filter) => page.waitForResponse(r => r.url().includes(`/projects/${id}/report/comparison?filter=${filter}`));
    const values = () => page.$$eval('#filter-value option', os => os.slice(1).map(o => o.textContent));
    const listed = report => report.browsers.map(b => `${b.label} (${b.value})`);
    const shown = () => page.evaluate(() => Chart.getChart(document.getElementById('chart-browsers'))?.data.labels ?? []);

    // "Browser" chosen while the report is still on its way: its values appear once it arrives
    await page.goto('/admin-panel');
    let release;
    const held = new Promise(r => { release = r; });
    await page.route('**/report/comparison**', async route => { await held; await route.continue(); });
    const first = reportOf(site.id, '7d');
    await page.locator('.project-menu__item', { hasText: site.name }).click();
    await page.selectOption('#filter-dimension', 'browser');
    release();
    const week = (await (await first).json()).current;
    await page.unroute('**/report/comparison**');
    await expect.poll(values).toEqual(listed(week));

    // A chosen value stays chosen for another period, with that period's numbers
    const top = week.browsers[0].label;
    await page.selectOption('#filter-value', top);
    await expect.poll(shown).toEqual([top]);
    const thirty = reportOf(site.id, '30d');
    await page.selectOption('#time-filter', '30d');
    // The report is narrowed to that browser on the server, and brings the values of all traffic to choose from
    const month = await (await thirty).json();
    expect(month.current.browsers.map(b => b.label)).toEqual([top]);
    await expect.poll(values).toEqual(listed(month.filterOptions));
    expect(await page.inputValue('#filter-value')).toBe(top);
    await expect.poll(shown).toEqual([top]);
    await expect(page.locator('.filter-warning')).toBeVisible();

    // Another project without that value: its own values are listed, and nothing is filtered
    const appReport = reportOf(app.id, '30d');
    await page.locator('.project-menu__item', { hasText: app.name }).click();
    const versions = (await (await appReport).json()).filterOptions;
    await expect.poll(values).toEqual(listed(versions));
    expect(await page.inputValue('#filter-dimension')).toBe('browser');
    expect(await page.inputValue('#filter-value')).toBe('');
    await expect(page.locator('.filter-warning')).toBeHidden();
    await expect.poll(shown).toEqual(versions.browsers.map(b => b.label));
  });

  test('the page ends in a footer: the version and What\'s new, who made it, and the project on GitHub', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const { version } = await (await page.request.get('/health')).json();
    await page.goto('/admin-panel');

    const footer = page.locator('main footer.page-footer');
    await expect(footer.locator('#whats-new-btn')).toContainText(`v${version} · What's new`);
    await expect(page.locator('#sidebar #whats-new-btn')).toHaveCount(0);
    // A screen reader also hears that the link opens a new tab
    await expect(footer).toContainText(/Created by Sotiris Falieris \(opens in a new tab\) \| 2026/);
    const site = footer.getByRole('link', { name: /Sotiris Falieris/ });
    await expect(site).toHaveAttribute('href', 'https://falieris.com');
    await expect(site).toHaveAttribute('target', '_blank');
    const github = footer.getByRole('link', { name: /GitHub/ });
    await expect(github).toHaveAttribute('href', 'https://github.com/OneManStudioDotSe/mini-numbers');
    await expect(github).toHaveAttribute('target', '_blank');

    // No project chosen, so the page is short: the footer still sits at the bottom of the screen
    await expect(page.locator('#active-title')).toHaveText('Select a project');
    const viewport = page.viewportSize();
    const box = await footer.boundingBox();
    expect(box.y).toBeGreaterThan(viewport.height / 2);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  });

  test("the footer shows the running version, and What's new lists its release and the ones before it", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const { version } = await (await page.request.get('/health')).json();
    const changelog = await (await page.request.get('/admin-panel/CHANGELOG.md')).text();
    const released = [...changelog.matchAll(/^## \[(\d+\.\d+\.\d+)\]/gm)].map(m => m[1]);
    expect(released).toContain(version);

    await page.goto('/admin-panel');
    const button = page.locator('#whats-new-btn');
    await expect(button).toContainText(`v${version}`);
    await button.click();
    const modal = page.locator('#whats-new-modal');
    await expect(modal).toHaveClass(/show/);
    await expect(modal).toHaveAttribute('role', 'dialog');

    // The running version first, then the older ones; nothing unreleased
    const releases = modal.locator('.whats-new__release');
    await expect(releases.locator('h3')).toHaveText(released.slice(released.indexOf(version)));
    await expect(releases.first().locator('.whats-new__installed')).toHaveText('Installed');
    await expect(releases.nth(1).locator('.whats-new__installed')).toHaveCount(0);
    await expect(modal).not.toContainText('Unreleased');
    // Each version links to its release on GitHub
    await expect(releases.first().locator('h3 a')).toHaveAttribute('href', `https://github.com/OneManStudioDotSe/mini-numbers/releases/tag/v${version}`);
    await expect(releases.first().locator('h3 a')).toHaveAttribute('target', '_blank');

    // Only the highlights: each release shows the summary it opens with, not its upgrade steps or full lists
    const summaries = released.slice(released.indexOf(version)).map(v => {
      const after = changelog.split(new RegExp(`^## \\[${v.replace(/\./g, '\\.')}\\].*$`, 'm'))[1];
      return after.trim().split(/\n\s*\n/)[0].replace(/\s*\n\s*/g, ' ');
    });
    await expect(releases.locator('p')).toHaveText(summaries);
    await expect(releases.locator('h4, ul, li')).toHaveCount(0);
    await expect(modal).not.toContainText('Upgrading from');
    expect(await modal.locator('.modal-body').innerText()).not.toMatch(/\*\*|^- |^#|``/m);

    await expect(modal.getByRole('link', { name: 'Full changelog on GitHub' }))
      .toHaveAttribute('href', 'https://github.com/OneManStudioDotSe/mini-numbers/blob/main/CHANGELOG.md');
    await page.keyboard.press('Escape');
    await expect(modal).not.toHaveClass(/show/);
    await expect(button).toBeFocused();

    // Opened again after scrolling, it starts at the top
    await button.click();
    await modal.locator('.modal-body').evaluate(el => { el.scrollTop = el.scrollHeight; });
    await page.keyboard.press('Escape');
    await button.click();
    await expect.poll(() => modal.locator('.modal-body').evaluate(el => el.scrollTop)).toBe(0);
  });

  test("after an upgrade What's new gets a dot, and opens once by itself for an admin but never for a viewer", async ({ page, browser, request }) => {
    const seen = () => page.evaluate(() => localStorage.getItem('mini-numbers-seen-version'));
    const dot = page.locator('#whats-new-dot');
    const modal = page.locator('#whats-new-modal');
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const { version } = await (await page.request.get('/health')).json();

    // A browser that never saw a version: it notes this one, with no dot and nothing opening
    await page.goto('/admin-panel');
    await expect(page.locator('#whats-new-btn')).toContainText(`v${version}`);
    await expect.poll(seen).toBe(version);
    await expect(dot).toBeHidden();
    await expect(modal).not.toHaveClass(/show/);

    // An admin who last saw an older version: the panel opens by itself at the running release, once
    await page.evaluate(() => localStorage.setItem('mini-numbers-seen-version', '0.9.0'));
    await page.reload();
    await expect(modal).toHaveClass(/show/);
    await expect(modal.locator('.whats-new__release h3').first()).toHaveText(version);
    await expect.poll(seen).toBe(version);
    await page.keyboard.press('Escape');
    await expect(dot).toBeHidden();
    await page.reload();
    await expect(page.locator('#whats-new-btn')).toBeVisible();
    await page.waitForTimeout(500);
    await expect(modal).not.toHaveClass(/show/);

    // A viewer who last saw an older version: only the dot, until they open the panel
    await loginViaApi(request);
    const username = `viewer${Date.now()}`;
    expect((await request.post('/admin/users', { data: { username, password: 'Viewer-pass-123', role: 'viewer' } })).status()).toBe(201);
    const context = await browser.newContext();
    const viewer = await context.newPage();
    await viewer.addInitScript(() => {
      localStorage.setItem('mini-numbers-onboarding-dismissed', 'true');
      if (!sessionStorage.getItem('seeded')) {
        localStorage.setItem('mini-numbers-seen-version', '0.9.0');
        sessionStorage.setItem('seeded', '1');
      }
    });
    // Through the API, which waits out the sign-in limit the whole suite comes close to
    await loginViaApi(viewer.request, { username, password: 'Viewer-pass-123' });
    await viewer.goto('/admin-panel');
    const viewerDot = viewer.locator('#whats-new-dot');
    await expect(viewerDot).toBeVisible();
    await expect(viewer.locator('#whats-new-btn')).toHaveAccessibleName(/new version/);
    await viewer.waitForTimeout(500);
    await expect(viewer.locator('#whats-new-modal')).not.toHaveClass(/show/);
    await viewer.click('#whats-new-btn');
    await expect(viewer.locator('#whats-new-modal')).toHaveClass(/show/);
    await expect(viewerDot).toBeHidden();
    expect(await viewer.evaluate(() => localStorage.getItem('mini-numbers-seen-version'))).toBe(version);
    await viewer.keyboard.press('Escape');
    await viewer.reload();
    await expect(viewer.locator('#whats-new-btn')).toBeVisible();
    await expect(viewerDot).toBeHidden();
    await context.close();
  });

  test('switching projects leaves nothing of the previous project behind', async ({ page, browser }) => {
    await loginViaApi(page.request);
    const full = await createProject(page.request, `full ${Date.now()}`);
    await page.request.post(`/admin/projects/${full.id}/demo-data`, { data: { count: 300, timeScope: 7 } });
    const empty = await createProject(page.request, `empty ${Date.now()}`);

    // What each card shows: its visible text and which of its charts hold data
    const snapshot = p => p.evaluate(() => {
      const charts = {};
      for (const c of Object.values(Chart.instances)) {
        const id = c.canvas.id || c.canvas.closest('[id]')?.id;
        if (document.body.contains(c.canvas)) charts[id] = c.data.datasets.some(d => (d.data || []).length > 0);
      }
      const cards = {};
      document.querySelectorAll('#dashboard-content .card').forEach((card, i) => {
        if (card.closest('#section-realtime-content')) return; // live feed changes by itself
        cards[card.id || `card-${i}`] = card.offsetParent === null ? '(hidden)' : card.innerText.replace(/\s+/g, ' ').trim();
      });
      return { cards, charts };
    });
    const open = async (p, project) => {
      await p.locator('.project-menu__item', { hasText: project.name }).click();
      await p.waitForLoadState('networkidle');
      await p.waitForTimeout(1200);
    };
    const expand = p => p.evaluate(() => document.querySelectorAll('.dashboard-section[data-expanded="false"] .dashboard-section__header').forEach(h => h.click()));
    const fresh = async project => {
      const ctx = await browser.newContext({ storageState: await page.context().storageState() });
      const p = await ctx.newPage();
      await p.goto('/admin-panel'); await expand(p); await open(p, project);
      const shot = await snapshot(p); await ctx.close(); return shot;
    };
    const emptyFresh = await fresh(empty);
    const fullFresh = await fresh(full);

    await page.goto('/admin-panel');
    await expand(page);
    await open(page, full);
    await open(page, empty);
    expect(await snapshot(page), 'empty project after the full one').toEqual(emptyFresh);
    await open(page, full);
    expect(await snapshot(page), 'full project after the empty one').toEqual(fullFresh);

    // Another period and back renders the same as before
    await page.selectOption('#time-filter', '24h'); await page.waitForLoadState('networkidle');
    await page.selectOption('#time-filter', '7d'); await page.waitForLoadState('networkidle'); await page.waitForTimeout(1200);
    expect(await snapshot(page), 'full project after a period change').toEqual(fullFresh);
  });
});
