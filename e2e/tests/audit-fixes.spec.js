// @ts-check
// Bugs from the December 2026 audit that only show in a browser. Each test names the audit's number.
const { test, expect } = require('@playwright/test');
const { loginViaApi, createProject } = require('../helpers');

const WIZARD = `http://localhost:${Number(process.env.E2E_PORT || '8080') + 1}`;

// One sign-in for the whole file: the full run sits close to the limit of 20 sign-ins a minute
let cookies = [];
test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext();
  await loginViaApi(context.request);
  cookies = (await context.storageState()).cookies;
  await context.close();
});

/** Create a project (with demo data unless count is 0) and open it in the dashboard, signed in. */
async function openProject(page, name, count = 300) {
  await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
  await page.context().addCookies(cookies);
  const project = await createProject(page.request, name);
  if (count) {
    const demo = await page.request.post(`/admin/projects/${project.id}/demo-data`, { data: { count, timeScope: 7 } });
    expect(demo.status()).toBe(200);
  }
  await page.goto('/admin-panel');
  await page.locator('.project-menu__item', { hasText: name }).click();
  await expect.poll(() => page.evaluate(() => Dashboard.state.currentProjectId)).toBe(project.id);
  return project;
}
const views = (page) => page.locator('#total-views').innerText().then(t => Number(t.replace(/\D/g, '')));

test.describe('audit fixes', () => {
  test('#3 a report is fetched again, not read from a 5-minute copy', async ({ page }) => {
    const project = await openProject(page, `Fresh ${Date.now()}`, 0);
    await expect(page.locator('#total-views')).toHaveText('0');
    const demo = await page.request.post(`/admin/projects/${project.id}/demo-data`, { data: { count: 200, timeScope: 1 } });
    expect(demo.status()).toBe(200);
    // The server keeps its own copy for 30 seconds; this is about the browser's, so ask the server past it
    await expect.poll(async () => {
      await page.evaluate(() => Dashboard.refreshReport());
      await page.waitForTimeout(500);
      return views(page);
    }, { timeout: 45_000, intervals: [5_000] }).toBeGreaterThan(0);
  });

  test('#6 a slow answer for an earlier period does not overwrite the newer one', async ({ page }) => {
    await openProject(page, `Race ${Date.now()}`);
    await expect.poll(() => views(page)).toBeGreaterThan(0);
    // Hold the 365d answer back until the 24h one has been drawn, and make it recognisable
    let release;
    const held = new Promise(resolve => { release = resolve; });
    await page.route('**/report/comparison?filter=365d', async route => {
      const response = await route.fetch();
      const body = await response.json();
      body.current.totalViews = 987654;
      await held;
      await route.fulfill({ response, json: body });
    });
    // The period selector waits 300 ms before asking, so let the 365d request leave before choosing 24h
    const asked365 = page.waitForRequest(r => r.url().includes('filter=365d'));
    await page.selectOption('#time-filter', '365d');
    await asked365;
    const answered24 = page.waitForResponse(r => r.url().includes('filter=24h'));
    await page.selectOption('#time-filter', '24h');
    await answered24;
    // The figure counts up when drawn, so compare with what the 24h answer held
    const total24 = await page.evaluate(() => Dashboard.state.data.current.totalViews);
    await expect.poll(() => views(page)).toBe(total24);
    const answered = page.waitForResponse(r => r.url().includes('filter=365d'));
    release();
    await answered;
    await page.waitForTimeout(1500);
    expect(await page.evaluate(() => Dashboard.state.data.current.totalViews), 'the 24h report is still the one held').toBe(total24);
    expect(await views(page), 'and the one shown').toBe(total24);
  });

  test('#5 Settings does not rename the project to "Loading..." when the project list fails', async ({ page }) => {
    const name = `Keep my name ${Date.now()}`;
    const project = await openProject(page, name, 0);
    await page.evaluate(() => Utils.cache.clear('/admin/projects'));
    await page.route('**/admin/projects', route => (route.request().method() === 'GET' ? route.abort() : route.continue()));
    await page.click('#open-settings-btn');
    await expect(page.locator('#settings-modal')).toHaveClass(/show/);
    await expect(page.locator('#setting-project-name')).toHaveValue('');
    await page.unroute('**/admin/projects');
    await page.click('#save-settings');
    await page.waitForTimeout(800);
    const projects = await (await page.request.get('/admin/projects')).json();
    expect(projects.find(p => p.id === project.id).name).toBe(name);
  });

  test('#15 only t.co and x.com get the X icon', async ({ page }) => {
    await openProject(page, `Icons ${Date.now()}`, 0);
    const icon = (name) => page.evaluate(n => Utils.icons.referrer(n), name);
    for (const host of ['t.co', 'https://t.co/abc', 'x.com', 'mobile.x.com', 'twitter.com']) {
      expect(await icon(host), host).toBe('ri-twitter-x-line');
    }
    for (const host of ['chatgpt.com', 'dropbox.com', 'https://chatgpt.com/c/1']) {
      expect(await icon(host), host).not.toBe('ri-twitter-x-line');
    }
    expect(await icon('reddit.com')).toBe('ri-reddit-line');
    expect(await icon('pinterest.com')).toBe('ri-pinterest-line');
  });

  test('#25 #26 a project without visits shows no leftover calendar and no loading skeletons', async ({ page }) => {
    await openProject(page, `Busy ${Date.now()}`);
    await expect(page.locator('#contribution-calendar [data-date]').first()).toBeAttached();
    const empty = await createProject(page.request, `Quiet ${Date.now()}`);
    await page.evaluate(async () => { Utils.cache.clear('/admin/projects'); await Dashboard.loadProjects(); });
    await page.locator('.project-menu__item', { hasText: empty.name }).click();
    await expect.poll(() => page.evaluate(() => Dashboard.state.currentProjectId)).toBe(empty.id);
    await expect(page.locator('#total-views')).toHaveText('0');
    await expect(page.locator('#contribution-calendar')).toContainText('No activity recorded yet');
    await expect(page.locator('#contribution-calendar [data-date]')).toHaveCount(0);
    await expect(page.locator('#peak-day-value')).toHaveText('-');
    await expect(page.locator('#peak-hour-value')).toHaveText('-');
    await expect(page.locator('.stat-card__value .skeleton')).toHaveCount(0);
  });

  test('#16 Filter by narrows the whole report, and a referrer only its own chart', async ({ page }) => {
    await openProject(page, `Filter ${Date.now()}`);
    await expect.poll(() => views(page)).toBeGreaterThan(0);
    const all = await page.evaluate(() => Dashboard.state.data.current.totalViews);
    await page.selectOption('#filter-dimension', 'country');
    // "Other" sums the rest of a list and is not a value to filter by
    await expect(page.locator('#filter-value option', { hasText: /^Other \(/ })).toHaveCount(0);
    const option = page.locator('#filter-value option').nth(1);
    const [country, count] = [await option.getAttribute('value'), Number((await option.innerText()).match(/\((\d+)\)/)[1])];
    await page.selectOption('#filter-value', country);
    await expect(page.locator('.filter-warning')).toContainText(/Showing only .+\. Conversions, revenue, the calendar and Real-Time still show all traffic\./);
    await expect.poll(() => page.evaluate(() => Dashboard.state.data.current.totalViews)).toBe(count);
    expect(count).toBeLessThan(all);
    await expect.poll(() => views(page)).toBe(count);
    expect(await page.evaluate(() => Dashboard.state.data.current.countries)).toEqual([{ label: country, value: count }]);
    // The other values stay on offer, and the choice survives a change of period
    expect(await page.locator('#filter-value option').count()).toBeGreaterThan(2);
    await page.selectOption('#time-filter', '30d');
    await expect.poll(() => page.evaluate(() => Dashboard.state.data.current.countries.length)).toBe(1);
    await expect(page.locator('#filter-value')).toHaveValue(country);

    await page.click('#clear-filter');
    await expect.poll(() => page.evaluate(() => Dashboard.state.data.current.countries.length)).toBeGreaterThan(1);
    await expect(page.locator('.filter-warning')).toBeHidden();

    await page.selectOption('#filter-dimension', 'referrer');
    await page.selectOption('#filter-value', { index: 1 });
    await expect(page.locator('.filter-warning')).toContainText(/Only the referrer chart is narrowed to .+\. Every other number shows all traffic\./);
  });

  test('#13 #17 sparklines count empty days as zero, and growth from nothing reads "New"', async ({ page }) => {
    const project = await openProject(page, `Sparse ${Date.now()}`, 0);
    // Views today only: the 7-day sparkline still has a point for each day, and the previous period had nothing
    const demo = await page.request.post(`/admin/projects/${project.id}/demo-data`, { data: { count: 40, timeScope: 1 } });
    expect(demo.status()).toBe(200);
    await expect.poll(async () => {
      await page.evaluate(() => Dashboard.refreshReport());
      await page.waitForTimeout(500);
      return views(page);
    }, { timeout: 45_000, intervals: [5_000] }).toBeGreaterThan(0);
    const points = await page.evaluate(() => ChartManager.instances['sparkline-views'].data.datasets[0].data);
    expect(points.length).toBeGreaterThanOrEqual(7);
    expect(points.filter(v => v === 0).length).toBeGreaterThanOrEqual(5);
    await expect(page.locator('#views-comparison')).toContainText('New');
    await expect(page.locator('#views-comparison')).not.toContainText('100.0%');
  });

  test('#32 the Real-Time demo toggle keeps its simulated feed', async ({ page }) => {
    await openProject(page, `Live ${Date.now()}`, 0);
    let liveCalls = 0;
    await page.route('**/live', route => { liveCalls++; return route.continue(); });
    await page.evaluate(() => {
      Dashboard.state.realtimeDemo = true;
      Dashboard.renderSimulatedLiveFeed(12);
    });
    const feed = await page.locator('#live-feed').innerHTML();
    liveCalls = 0;
    await page.waitForTimeout(6000); // one tick of the 5-second timer
    expect(liveCalls).toBe(0);
    expect(await page.locator('#live-feed').innerHTML()).toBe(feed);
  });

  test('#34 setup fields have names and the error dialog takes and returns the focus', async ({ page }) => {
    await page.goto(`${WIZARD}/`);
    await page.click('#btn-get-started');
    await page.locator('#advanced-settings summary').click();
    const unnamed = await page.evaluate(() => [...document.querySelectorAll('#setup-form input, form input')]
      .filter(i => i.type !== 'hidden' && !i.labels?.length && !i.getAttribute('aria-label')).map(i => i.name || i.id));
    expect(unnamed).toEqual([]);
    await page.locator('#btn-regenerate-salt').focus();
    await page.evaluate(() => SetupWizard.showError('Something went wrong'));
    await expect(page.getByRole('alertdialog', { name: 'Setup failed' })).toBeVisible();
    await expect(page.locator('#error-close')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('#error-modal')).toBeHidden();
    await expect(page.locator('#btn-regenerate-salt')).toBeFocused();
  });

  test('#21 #23 the setup page\'s storage and privacy cards can be chosen with the keyboard', async ({ page }) => {
    await page.goto(`${WIZARD}/`);
    await page.click('#btn-get-started');
    await page.locator('#advanced-settings summary').click();
    // The test server's environment does not set DB_TYPE, so the choice is offered
    await expect(page.locator('#storage-cards')).toBeVisible();
    await expect(page.locator('#storage-fixed-note')).toBeHidden();
    const sqlite = page.locator('input[name="dbType"][value="SQLITE"]');
    await sqlite.focus();
    await expect(sqlite).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('input[name="dbType"][value="POSTGRESQL"]')).toBeChecked();
    await expect(page.locator('#postgresql-fields')).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await expect(sqlite).toBeChecked();
  });
});
