// @ts-check
const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;
const { loginViaApi, createProject } = require('../helpers');

async function seriousViolations(page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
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
});
