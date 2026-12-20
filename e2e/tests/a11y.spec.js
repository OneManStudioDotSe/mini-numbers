// @ts-check
const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;
const { loginViaApi, createProject } = require('../helpers');

async function seriousViolations(page, only) {
  const axe = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']);
  if (only) axe.include(only); // one part of the page; the rest is covered by its own test
  const results = await axe.analyze();
  if (process.env.A11Y_VERBOSE) {
    for (const v of results.violations) for (const n of v.nodes) console.log(`${v.impact} ${v.id} | ${n.target.join(' ')} | ${(n.failureSummary || '').split('\n').slice(1, 2).join('')}`);
  }
  return results.violations
    .filter(v => v.impact === 'critical' || v.impact === 'serious')
    .map(v => `${v.impact} ${v.id}: ${v.help} (${v.nodes.length} nodes, e.g. ${v.nodes[0].target.join(' ')})`);
}

test.describe('accessibility (axe, WCAG 2 A/AA, serious and critical only)', () => {
  test('login page', async ({ page }) => {
    await page.goto('/login');
    // The card fades in; scanned mid-fade, axe measures blended colours instead of the real ones
    await page.locator('.login-container').evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(a => a.finished)));
    expect(await seriousViolations(page)).toEqual([]);
  });

  test('dashboard with data, light and dark', async ({ page }) => {
    await loginViaApi(page.request);
    const project = await createProject(page.request);
    await page.request.post(`/admin/projects/${project.id}/demo-data`, { data: { count: 100, timeScope: 7 } });
    await page.goto('/admin-panel'); // page.request already signed this page in
    await page.locator('.project-menu__item', { hasText: project.name }).click();
    await expect(page.locator('#view-raw-events-btn')).toBeVisible();
    await expect(page.locator('#total-views')).not.toHaveText(/^(0|-|)$/, { timeout: 15_000 });
    expect(await seriousViolations(page), 'light theme').toEqual([]);
    await page.click('#theme-toggle');
    await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
    // the theme switch animates colours; scanning mid-transition measures blended colours
    await page.waitForFunction(() => !document.getAnimations().some(a => a instanceof CSSTransition));
    expect(await seriousViolations(page), 'dark theme').toEqual([]);
  });

  test('dashboard of a new project without segments or data, light and dark', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const project = await createProject(page.request, `a11y empty ${Date.now()}`);
    await page.goto('/admin-panel');
    await page.locator('.project-menu__item', { hasText: project.name }).click();
    await expect(page.locator('#segments-list')).toContainText('No segments yet');
    expect(await seriousViolations(page), 'light theme').toEqual([]);
    await page.click('#theme-toggle');
    await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
    await page.waitForFunction(() => !document.getAnimations().some(a => a instanceof CSSTransition));
    expect(await seriousViolations(page), 'dark theme').toEqual([]);
  });

  test("What's new panel, light and dark", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    await page.goto('/admin-panel');
    for (const theme of ['light', 'dark']) {
      if (theme === 'dark') {
        await page.click('#theme-toggle');
        await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
        await page.waitForFunction(() => !document.getAnimations().some(a => a instanceof CSSTransition));
      }
      await page.click('#whats-new-btn');
      await expect(page.locator('#whats-new-list .whats-new__release').first()).toBeVisible();
      // the dialog slides in; scanned mid-animation, axe measures blended colours
      await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running'));
      expect(await seriousViolations(page), `${theme} theme`).toEqual([]);
      await page.keyboard.press('Escape');
    }
  });

  test('notes on the views chart and the privacy dialog with its download, light and dark', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const project = await createProject(page.request, `a11y notes ${Date.now()}`);
    await page.request.post(`/admin/projects/${project.id}/demo-data`, { data: { count: 50, timeScope: 7 } });
    const today = new Date();
    const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    expect((await page.request.post(`/admin/projects/${project.id}/annotations`, { data: { date, text: 'Launch' } })).status()).toBe(201);
    await page.goto('/admin-panel');
    await page.locator('.project-menu__item', { hasText: project.name }).click();
    await expect(page.locator('#chart-notes .chart-note')).toHaveCount(1);
    const card = page.locator('.chart-card', { has: page.locator('#chart-timeseries') });
    for (const theme of ['light', 'dark']) {
      if (theme === 'dark') {
        await page.click('#theme-toggle');
        await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
        await page.waitForFunction(() => !document.getAnimations().some(a => a instanceof CSSTransition));
      }
      await page.click('#add-note-btn'); // the open form too
      expect(await seriousViolations(page, '.chart-card:has(#chart-timeseries)'), `notes, ${theme} theme`).toEqual([]);
      await page.click('#note-cancel');
      await expect(card.locator('#note-form')).toBeHidden();

      await page.click('#privacy-chip');
      await expect(page.locator('#privacy-modal')).toHaveClass(/show/);
      // the dialog fades in; scanned mid-fade, axe measures blended colours (the dashboard behind has endless animations)
      await page.locator('#privacy-modal').evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(a => a.finished)));
      expect(await seriousViolations(page, '#privacy-modal'), `privacy dialog, ${theme} theme`).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(page.locator('#privacy-modal')).not.toHaveClass(/show/);
    }
  });

  test('globe card, as a globe and unfolded, light and dark', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' }); // a still globe and an instant unfold, so nothing is mid-animation
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const project = await createProject(page.request, `a11y globe ${Date.now()}`);
    await page.request.post(`/admin/projects/${project.id}/demo-data`, { data: { count: 50, timeScope: 7 } });
    await page.goto('/admin-panel');
    await page.locator('.project-menu__item', { hasText: project.name }).click();
    await page.click('[aria-controls="section-audience-content"]');
    await page.locator('#geo-view-toggle [data-view="globe"]').click();
    await expect.poll(() => page.evaluate(() => GlobeManager.lastFrame?.mode), { timeout: 20_000 }).toBe('globe');
    for (const theme of ['light', 'dark']) {
      if (theme === 'dark') {
        await page.click('#theme-toggle');
        await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
        await page.waitForFunction(() => !document.getAnimations().some(a => a instanceof CSSTransition));
      }
      expect(await seriousViolations(page, '#globe-container'), `${theme} theme, globe`).toEqual([]);
      await page.click('#globe-unfold-btn');
      await expect(page.locator('#globe-flat-pill')).toBeVisible();
      expect(await seriousViolations(page, '#globe-container'), `${theme} theme, flat`).toEqual([]);
      await page.click('#globe-unfold-btn');
    }
  });

  test('snackbars of every type, light and dark', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    await page.goto('/admin-panel');
    for (const theme of ['light', 'dark']) {
      if (theme === 'dark') {
        await page.locator('.toast-container').evaluate(el => { el.innerHTML = ''; });
        await page.click('#theme-toggle');
        await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
        await page.waitForFunction(() => !document.getAnimations().some(a => a instanceof CSSTransition));
      }
      await page.evaluate(() => ['success', 'error', 'warning', 'info'].forEach(type => Utils.toast.show(`A ${type} message`, type, 0)));
      await expect(page.locator('.toast')).toHaveCount(4);
      // they slide in; scanned mid-animation, axe measures blended colours (the live dot pulses forever)
      await page.waitForFunction(() => document.getAnimations()
        .every(a => a.playState !== 'running' || a.effect.getComputedTiming().iterations === Infinity));
      expect(await seriousViolations(page, '.toast-container'), `${theme} theme`).toEqual([]);
    }
  });

  test('Ping test after nothing arrived, with the privacy notice, light and dark', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('mini-numbers-onboarding-dismissed', 'true');
      Object.defineProperty(navigator, 'globalPrivacyControl', { get: () => true });
    });
    await loginViaApi(page.request);
    const project = await createProject(page.request, `a11y ping ${Date.now()}`);
    await page.goto('/admin-panel');
    await page.locator('.project-menu__item', { hasText: project.name }).click();
    await page.evaluate(() => { PingTest.WAIT_MS = 0; }); // the failed state at once, with its hints
    for (const theme of ['light', 'dark']) {
      if (theme === 'dark') {
        await page.click('#theme-toggle');
        await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
        await page.waitForFunction(() => !document.getAnimations().some(a => a instanceof CSSTransition));
      }
      await page.click('#ping-test-btn');
      await expect(page.locator('#ping-test-help')).toBeVisible();
      // the dialog's slide-in has ended (the dashboard's live dot pulses for ever, so endless ones are left out)
      await page.waitForFunction(() => document.getAnimations()
        .every(a => a.playState !== 'running' || a.effect.getComputedTiming().iterations === Infinity));
      expect(await seriousViolations(page, '#ping-test-modal'), `${theme} theme`).toEqual([]);
      await page.keyboard.press('Escape');
    }
  });
});
