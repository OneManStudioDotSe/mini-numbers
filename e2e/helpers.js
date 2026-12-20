// @ts-check
const { test, expect } = require('@playwright/test');

const ADMIN = { username: 'admin', password: 'E2e-password-123' };

/** Where the Mini Numbers server under test runs (started by playwright.config.js). */
const SERVER = `http://localhost:${process.env.E2E_PORT || '8080'}`;

/** Log in through the real login page and wait for the dashboard. */
async function loginViaUi(page) {
  await page.goto('/login');
  await page.fill('#username', ADMIN.username);
  await page.fill('#password', ADMIN.password);
  // The server allows 20 sign-ins per address per minute and the suite makes more: when one is
  // refused for that reason, wait the minute out (more attempts would only keep it refused) and
  // sign in again on a fresh page.
  const answered = () => page.waitForResponse(r => r.url().endsWith('/api/login') && r.request().method() === 'POST');
  let response = answered();
  await page.click('#login-btn');
  if ((await response).status() === 429) {
    test.info().setTimeout(test.info().timeout + 75_000);
    await page.waitForTimeout(62_000);
    await page.goto('/login');
    await page.fill('#username', ADMIN.username);
    await page.fill('#password', ADMIN.password);
    response = answered();
    await page.click('#login-btn');
    expect((await response).status(), 'sign-in after waiting out the limit').toBe(200);
  }
  await page.waitForURL(/admin-panel/);
}

/** Log in on the API request context shared by the page (same cookie jar); the admin unless other credentials are given. */
async function loginViaApi(request, credentials = ADMIN) {
  let r = await request.post('/api/login', { data: credentials });
  if (r.status() === 429) {
    // The server allows 20 sign-ins per address per minute and the suite makes more: wait the minute out
    test.info().setTimeout(test.info().timeout + 70_000);
    await expect.poll(async () => (r = await request.post('/api/login', { data: credentials })).status(),
      { timeout: 65_000, intervals: [5_000] }).not.toBe(429);
  }
  expect(r.status(), 'API login').toBe(200);
}

/** Create a project via the API and return { id, name, apiKey }. */
async function createProject(request, name = `e2e ${Date.now()}`) {
  const created = await request.post('/admin/projects', { data: { name, domain: 'tracked.test' } });
  expect(created.status(), 'create project').toBe(201);
  const listed = await (await request.get('/admin/projects')).json();
  const projects = Array.isArray(listed) ? listed : (listed.items || listed.data || []);
  const project = projects.find(p => p.name === name);
  expect(project, 'project appears in the list').toBeTruthy();
  return project;
}

/** Fetch raw events for a project (newest first). */
async function rawEvents(request, projectId) {
  const r = await request.get(`/admin/projects/${projectId}/events?page=0&limit=50`);
  expect(r.status()).toBe(200);
  return (await r.json()).events;
}

/**
 * A fake tracked site served from a real origin via request interception, so the
 * tracker runs exactly as it would on a customer's page (document.currentScript,
 * sendBeacon, sessionStorage, History API). See playwright.config.js for why Chrome's
 * local-network-access check is disabled for these runs.
 */
async function serveTrackedSite(page, apiKey, extraHtml = '', { snippetAsShown = false, scriptAttrs = '' } = {}) {
  // snippetAsShown: the exact one-line snippet the dashboard hands out, with no extra attributes
  const script = snippetAsShown
    ? `<script async src="${SERVER}/tracker/tracker.min.js" data-project-key="${apiKey}"></script>`
    : `<script defer src="${SERVER}/tracker/tracker.min.js"
      data-project-key="${apiKey}" data-api-endpoint="${SERVER}/collect"
      data-heartbeat-interval="2000" ${scriptAttrs}></script>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Tracked site</title>
    ${script}</head>
    <body><h1>Tracked</h1>${extraHtml}<div style="height:3000px"></div></body></html>`;
  page.on('console', m => { if (m.type() === 'error' && !/ERR_INTERNET_DISCONNECTED/.test(m.text())) console.log(`[tracked page console] ${m.text()}`); });
  page.on('requestfailed', r => {
    const reason = r.failure()?.errorText;
    if (reason !== 'net::ERR_INTERNET_DISCONNECTED') console.log(`[tracked page request failed] ${r.url()} ${reason}`);
  });
  await page.route('http://tracked.test/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: html }));
}

async function waitForEvents(request, projectId, predicate, attempts = 20) {
  for (let i = 0; i < attempts; i++) {
    const events = await rawEvents(request, projectId);
    if (predicate(events)) return events;
    await new Promise(r => setTimeout(r, 250));
  }
  return rawEvents(request, projectId);
}

module.exports = { ADMIN, SERVER, loginViaUi, loginViaApi, createProject, rawEvents, serveTrackedSite, waitForEvents };
