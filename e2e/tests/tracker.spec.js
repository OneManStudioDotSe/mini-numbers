// @ts-check
const { test, expect } = require('@playwright/test');
const { loginViaApi, createProject, rawEvents, serveTrackedSite, waitForEvents } = require('../helpers');

test.describe('tracker.js on a tracked site', () => {
  // One signed-in API session for the whole file: the credential endpoints allow 20 logins per IP per minute
  let api;
  let project;
  test.beforeAll(async ({ playwright }) => {
    api = await playwright.request.newContext({ baseURL: `http://localhost:${process.env.E2E_PORT || '8080'}` });
    await loginViaApi(api);
  });
  test.afterAll(async () => { await api.dispose(); });
  test.beforeEach(async () => {
    project = await createProject(api);
  });

  test('records the initial pageview with the right path and referrer', async ({ page }) => {
    await serveTrackedSite(page, project.apiKey);
    await page.goto('http://tracked.test/pricing?utm_source=newsletter&utm_campaign=oct');
    const events = await waitForEvents(api, project.id, e => e.some(x => x.eventType === 'pageview'));
    const pv = events.find(x => x.eventType === 'pageview');
    expect(pv.path).toBe('/pricing');
    expect(pv.utmSource).toBe('newsletter');
    expect(pv.utmCampaign).toBe('oct');
    expect(pv.sessionId).toMatch(/^[0-9a-f]{32}$/);
  });

  test('the snippet exactly as the dashboard shows it sends events to the Mini Numbers server', async ({ page }) => {
    // The site (tracked.test) and Mini Numbers live on different origins, as on any real install
    await serveTrackedSite(page, project.apiKey, '', { snippetAsShown: true });
    await page.goto('http://tracked.test/welcome');
    const events = await waitForEvents(api, project.id, e => e.some(x => x.eventType === 'pageview'));
    expect(events.find(x => x.eventType === 'pageview')?.path).toBe('/welcome');
  });

  test('tracks SPA navigations through the History API and custom events with properties', async ({ page }) => {
    await serveTrackedSite(page, project.apiKey);
    await page.goto('http://tracked.test/');
    await page.evaluate(() => history.pushState({}, '', '/checkout'));
    await page.evaluate(() => window.MiniNumbers.track('purchase', { revenue: 42.5, currency: 'EUR' }));
    const events = await waitForEvents(api, project.id, e =>
      e.some(x => x.path === '/checkout' && x.eventType === 'pageview') && e.some(x => x.eventType === 'custom'));
    const custom = events.find(x => x.eventType === 'custom');
    expect(custom.eventName).toBe('purchase');
    expect(JSON.parse(custom.properties)).toEqual({ revenue: 42.5, currency: 'EUR' });
    expect(events.filter(x => x.eventType === 'pageview').map(x => x.path).sort()).toEqual(['/', '/checkout']);
  });

  test('sends the referrer once, with the first page view, and never the site itself', async ({ page }) => {
    await serveTrackedSite(page, project.apiKey, '<a id="next" href="/about">About</a>');
    // A visitor arrives from a search engine, opens one more screen in the app, then follows a link on the site
    await page.goto('http://tracked.test/pricing', { referer: 'https://search.example.com/results?q=mini' });
    await page.evaluate(() => history.pushState({}, '', '/checkout'));
    await page.click('#next');
    const events = await waitForEvents(api, project.id, e => e.some(x => x.path === '/about' && x.eventType === 'pageview'));
    const referrerOf = path => events.find(x => x.path === path && x.eventType === 'pageview')?.referrer ?? null;
    expect(referrerOf('/pricing')).toBe('https://search.example.com/results');
    expect(referrerOf('/checkout')).toBeNull();
    expect(referrerOf('/about')).toBeNull();
    expect(events.filter(x => x.referrer).length).toBe(1);
  });

  test('sends heartbeats while visible and uses the same session id', async ({ page }) => {
    await serveTrackedSite(page, project.apiKey);
    await page.goto('http://tracked.test/');
    const events = await waitForEvents(api, project.id, e => e.some(x => x.eventType === 'heartbeat'), 40);
    const sessions = new Set(events.map(x => x.sessionId));
    expect(events.some(x => x.eventType === 'heartbeat')).toBe(true);
    expect(sessions.size).toBe(1);
  });

  test('queues events while offline and drains the queue when back online', async ({ page, context }) => {
    await serveTrackedSite(page, project.apiKey);
    await page.goto('http://tracked.test/');
    await waitForEvents(api, project.id, e => e.length >= 1);
    await context.setOffline(true);
    await page.evaluate(() => window.MiniNumbers.track('offline_click'));
    await page.waitForFunction(() => (JSON.parse(localStorage.getItem('mn_queue') || '[]')).length >= 1);
    const queued = await page.evaluate(() => JSON.parse(localStorage.getItem('mn_queue')));
    expect(queued[0].eventName).toBe('offline_click');
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    const events = await waitForEvents(api, project.id, e => e.some(x => x.eventName === 'offline_click'), 40);
    expect(events.some(x => x.eventName === 'offline_click')).toBe(true);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('mn_queue'))).toBeNull();
  });

  test('two tabs coming back online send a queued event once, not once each', async ({ page, context }) => {
    await serveTrackedSite(page, project.apiKey);
    await page.goto('http://tracked.test/');
    const second = await context.newPage();
    await serveTrackedSite(second, project.apiKey);
    await second.goto('http://tracked.test/');
    await waitForEvents(api, project.id, e => e.filter(x => x.eventType === 'pageview').length >= 2);
    await context.setOffline(true);
    await page.evaluate(() => window.MiniNumbers.track('offline_once'));
    await page.waitForFunction(() => (JSON.parse(localStorage.getItem('mn_queue') || '[]')).length >= 1);
    await context.setOffline(false);
    // The browser tells every tab of the site at the same moment
    await Promise.all([page, second].map(tab => tab.evaluate(() => window.dispatchEvent(new Event('online')))));
    await waitForEvents(api, project.id, e => e.some(x => x.eventName === 'offline_once'), 40);
    await page.waitForTimeout(1500); // time for a second copy to arrive, if one was sent
    const events = await rawEvents(api, project.id);
    expect(events.filter(x => x.eventName === 'offline_once')).toHaveLength(1);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('mn_queue'))).toBeNull();
    await second.close();
  });

  test('heartbeats are not kept while offline, so they cannot fill the queue ahead of page views (audit #30)', async ({ page, context }) => {
    await serveTrackedSite(page, project.apiKey);
    await page.goto('http://tracked.test/');
    await waitForEvents(api, project.id, e => e.some(x => x.eventType === 'pageview'));
    await context.setOffline(true);
    await page.waitForTimeout(5000); // two heartbeats at the test's 2-second interval
    await page.evaluate(() => MiniNumbers.track('offline-click'));
    const queued = await page.evaluate(() => JSON.parse(localStorage.getItem('mn_queue') || '[]').map(e => e.type));
    expect(queued).toEqual(['custom']);
    await context.setOffline(false);
  });

  test('a tab opened in the background sends no heartbeat until it is shown (audit #31)', async ({ page }) => {
    await page.addInitScript(() => {
      window.__hidden = true;
      Object.defineProperty(document, 'hidden', { get: () => window.__hidden });
    });
    await serveTrackedSite(page, project.apiKey);
    await page.goto('http://tracked.test/');
    await waitForEvents(api, project.id, e => e.some(x => x.eventType === 'pageview'));
    await page.waitForTimeout(5000);
    expect((await rawEvents(api, project.id)).filter(x => x.eventType === 'heartbeat')).toHaveLength(0);
    await page.evaluate(() => { window.__hidden = false; document.dispatchEvent(new Event('visibilitychange')); });
    const events = await waitForEvents(api, project.id, e => e.some(x => x.eventType === 'heartbeat'), 40);
    expect(events.some(x => x.eventType === 'heartbeat')).toBe(true);
  });

  test('a downloaded file is named as written, not percent-encoded', async ({ page }) => {
    await serveTrackedSite(page, project.apiKey, '<a id="dl" href="/files/report%202026.pdf">pdf</a>');
    await page.route('http://tracked.test/files/**', r => r.fulfill({ status: 200, body: 'pdf' }));
    await page.goto('http://tracked.test/');
    await page.click('#dl');
    const events = await waitForEvents(api, project.id, e => e.some(x => x.eventName === 'report 2026.pdf' || x.eventName === 'report%202026.pdf'));
    expect(events.find(x => x.eventType === 'download' && x.eventName.startsWith('report')).eventName).toBe('report 2026.pdf');
  });

  test('detects outbound links and file downloads', async ({ page }) => {
    await serveTrackedSite(page, project.apiKey,
      '<a id="out" href="https://other.example.com/x?token=secret#part">out</a> <a id="dl" href="/files/report.pdf?sig=abc">pdf</a>');
    await page.route('https://other.example.com/**', r => r.fulfill({ status: 200, body: 'ok' }));
    await page.route('http://tracked.test/files/**', r => r.fulfill({ status: 200, body: 'pdf' }));
    await page.goto('http://tracked.test/');
    await page.click('#out');
    await page.goBack().catch(() => {});
    await page.goto('http://tracked.test/');
    await page.click('#dl');
    const events = await waitForEvents(api, project.id, e =>
      e.some(x => x.eventType === 'outbound') && e.some(x => x.eventType === 'download'));
    expect(events.find(x => x.eventType === 'outbound').eventName).toBe('other.example.com');
    expect(events.find(x => x.eventType === 'download').eventName).toBe('report.pdf');
    // Query strings and fragments can carry tokens, so they never leave the visitor's browser
    expect(events.find(x => x.eventType === 'outbound').targetUrl).toBe('https://other.example.com/x');
    expect(events.find(x => x.eventType === 'download').targetUrl).toBe('http://tracked.test/files/report.pdf');
  });

  // In a standards-mode page body.clientHeight is the whole page, not the window: when margins make the page a little
  // taller than the body, the scroll maths fired every threshold at the first scroll, and without them it never fired one
  for (const [label, css] of [['the default margins', ''], ['no margins', '<style>body, h1 { margin: 0 }</style>']]) {
    test(`reports scroll depth as each quarter of the page is reached, with ${label}`, async ({ page }) => {
      await serveTrackedSite(page, project.apiKey, css);
      await page.goto('http://tracked.test/');
      await waitForEvents(api, project.id, e => e.some(x => x.eventType === 'pageview'));
      const depths = async () => (await rawEvents(api, project.id))
        .filter(x => x.eventType === 'scroll').map(x => x.scrollDepth).sort((a, b) => a - b);

      await page.evaluate(() => window.scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * 0.3));
      await waitForEvents(api, project.id, e => e.some(x => x.eventType === 'scroll'));
      await page.waitForTimeout(500); // room for any further thresholds, which must not arrive
      expect(await depths()).toEqual([25]);

      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      // Each threshold is its own request and they can land in any order: wait for all four, not only the last
      await waitForEvents(api, project.id, e => e.filter(x => x.eventType === 'scroll').length >= 4);
      expect(await depths()).toEqual([25, 50, 75, 100]);
    });
  }

  for (const [signal, init] of [
    ['Global Privacy Control', () => Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true })],
    ['Do Not Track', () => Object.defineProperty(Navigator.prototype, 'doNotTrack', { get: () => '1' })],
  ]) {
    test(`does not count a visitor whose browser sends ${signal}`, async ({ page }) => {
      await page.addInitScript(init);
      const collects = [];
      page.on('request', r => { if (new URL(r.url()).pathname === '/collect') collects.push(r.url()); });
      await serveTrackedSite(page, project.apiKey);
      await page.goto('http://tracked.test/private');
      await page.evaluate(() => window.MiniNumbers.track('ignored')); // still callable, does nothing
      await page.waitForTimeout(3000); // longer than the 2 s heartbeat used here
      expect(collects).toEqual([]);
    });
  }

  test('counts privacy-signal visitors when the site opts out of honouring them', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true }));
    await serveTrackedSite(page, project.apiKey, '', { scriptAttrs: 'data-respect-privacy-signals="false"' });
    await page.goto('http://tracked.test/counted');
    const events = await waitForEvents(api, project.id, e => e.some(x => x.eventType === 'pageview'));
    expect(events.find(x => x.eventType === 'pageview')?.path).toBe('/counted');
  });
});
