// @ts-check
const { test, expect } = require('@playwright/test');
const { loginViaApi, createProject } = require('../helpers');

/** A local date as YYYY-MM-DD, `back` days ago */
const day = (back = 0) => {
  const d = new Date();
  d.setDate(d.getDate() - back);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** The notes the views chart drew: [{ index, texts }] */
const drawnNotes = (page) => page.evaluate(() =>
  (ChartManager.instances['chart-timeseries']?.$notes || []).map(({ index, texts }) => ({ index, texts })));

async function openProject(page, project) {
  await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
  await page.goto('/admin-panel');
  await page.locator('.project-menu__item', { hasText: project.name }).click();
  await expect(page.locator('#chart-timeseries')).toBeVisible();
}

test.describe('annotations', () => {
  test('a note added on the views chart marks its day, shows in the tooltip and the list, and can be deleted', async ({ page }, testInfo) => {
    await loginViaApi(page.request);
    const project = await createProject(page.request, `notes ${Date.now()}`);
    const view = await page.request.post(`/collect?key=${project.apiKey}`, {
      headers: { 'Content-Type': 'text/plain' },
      data: JSON.stringify({ path: '/', sessionId: 'notes-1', type: 'pageview' }),
    });
    expect(view.status()).toBe(202);
    // One note three days ago, and one from before the 7-day period, which neither the chart nor the list shows
    for (const [date, text] of [[day(3), 'Newsletter went out'], [day(40), 'Too old for this period']]) {
      expect((await page.request.post(`/admin/projects/${project.id}/annotations`, { data: { date, text } })).status()).toBe(201);
    }

    await openProject(page, project);
    const list = page.locator('#chart-notes');
    await expect(list.locator('.chart-note')).toHaveCount(1);
    await expect(list).toContainText('Newsletter went out');
    await expect.poll(() => drawnNotes(page)).toEqual([{ index: 4, texts: ['Newsletter went out'] }]);

    // Add one for today through the form; the day is filled in
    await page.click('#add-note-btn');
    await expect(page.locator('#note-form')).toBeVisible();
    await expect(page.locator('#note-date')).toHaveValue(day(0));
    await page.fill('#note-text', 'New pricing page');
    await page.click('#note-form button[type="submit"]');
    await expect(page.locator('#note-form')).toBeHidden();
    await expect(list.locator('.chart-note')).toHaveCount(2);
    await expect(list.locator('.chart-note').last()).toContainText('New pricing page');
    await expect.poll(() => drawnNotes(page)).toEqual([
      { index: 4, texts: ['Newsletter went out'] },
      { index: 7, texts: ['New pricing page'] },
    ]);
    // The tooltip of that day lists the note under the views
    const tooltipLines = await page.evaluate(() =>
      ChartManager.instances['chart-timeseries'].options.plugins.tooltip.callbacks.afterBody([{ dataIndex: 7 }]));
    expect(tooltipLines).toEqual(['Note: New pricing page']);

    for (const theme of ['light', 'dark']) {
      await page.evaluate((t) => {
        document.documentElement.setAttribute('data-theme', t);
        ChartManager.updateTheme();
      }, theme);
      const card = page.locator('.chart-card', { has: page.locator('#chart-timeseries') });
      await card.scrollIntoViewIfNeeded();
      if (theme === 'dark') await page.click('#add-note-btn'); // the open form, in one theme
      await card.screenshot({ path: testInfo.outputPath(`notes-${theme}.png`) });
      if (theme === 'dark') await page.click('#note-cancel');
    }

    // Delete the newsletter note from the list
    await list.locator('.chart-note', { hasText: 'Newsletter went out' }).getByRole('button', { name: /Delete the note/ }).click();
    await expect(list.locator('.chart-note')).toHaveCount(1);
    await expect.poll(() => drawnNotes(page)).toEqual([{ index: 7, texts: ['New pricing page'] }]);
    const left = await (await page.request.get(`/admin/projects/${project.id}/annotations`)).json();
    expect(left.map((n) => n.text)).toEqual(['Too old for this period', 'New pricing page']);
  });

  test('on the last 24 hours, yesterday\'s note sits at the first hour shown, and the list matches the chart', async ({ page }) => {
    await loginViaApi(page.request);
    const project = await createProject(page.request, `notes 24h ${Date.now()}`);
    await page.request.post(`/collect?key=${project.apiKey}`, {
      headers: { 'Content-Type': 'text/plain' },
      data: JSON.stringify({ path: '/', sessionId: 'notes-3', type: 'pageview' }),
    });
    for (const [date, text] of [[day(1), 'Yesterday'], [day(2), 'Two days ago']]) {
      expect((await page.request.post(`/admin/projects/${project.id}/annotations`, { data: { date, text } })).status()).toBe(201);
    }
    await openProject(page, project);
    await expect(page.locator('#chart-notes .chart-note')).toHaveCount(2);

    const report24h = page.waitForResponse((r) => r.url().includes('/report/comparison') && r.url().includes('filter=24h'));
    await page.selectOption('#time-filter', '24h');
    await report24h;
    await expect(page.locator('#chart-notes .chart-note')).toHaveCount(1);
    await expect(page.locator('#chart-notes')).toContainText('Yesterday');
    await expect.poll(() => drawnNotes(page)).toEqual([{ index: 0, texts: ['Yesterday'] }]);
  });

  test('a viewer sees the notes but cannot add or delete them', async ({ page, browser }) => {
    await loginViaApi(page.request);
    const project = await createProject(page.request, `notes viewer ${Date.now()}`);
    await page.request.post(`/collect?key=${project.apiKey}`, {
      headers: { 'Content-Type': 'text/plain' },
      data: JSON.stringify({ path: '/', sessionId: 'notes-2', type: 'pageview' }),
    });
    expect((await page.request.post(`/admin/projects/${project.id}/annotations`, { data: { date: day(1), text: 'Launch' } })).status()).toBe(201);
    const username = `viewer${Date.now()}`;
    expect((await page.request.post('/admin/users', { data: { username, password: 'viewerpassword123', role: 'viewer' } })).status()).toBe(201);

    const context = await browser.newContext();
    const viewer = await context.newPage();
    expect((await viewer.request.post('/api/login', { data: { username, password: 'viewerpassword123' } })).status()).toBe(200);
    await openProject(viewer, project);
    await expect(viewer.locator('#chart-notes .chart-note')).toHaveCount(1);
    await expect(viewer.locator('#chart-notes')).toContainText('Launch');
    await expect(viewer.locator('#add-note-btn')).toBeHidden();
    await expect(viewer.locator('#chart-notes').getByRole('button', { name: /Delete the note/ })).toBeHidden();
    await context.close();
  });
});
