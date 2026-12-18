// @ts-check
const { test, expect } = require('@playwright/test');
const { loginViaApi, createProject } = require('../helpers');

// What a new owner does in the first ten minutes: several projects, then the settings panel.
test.describe('getting started', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
  });

  test('several projects are created one after another, bad input is refused, and deleting one leaves the others', async ({ page }) => {
    await loginViaApi(page.request);
    await page.goto('/admin-panel');
    const stamp = Date.now();
    const names = [`Blog ${stamp}`, `Shop ${stamp}`, `Docs ${stamp}`];
    const keys = [];

    for (const [i, name] of names.entries()) {
      await page.click('#new-project-btn');
      await expect(page.locator('#create-project-modal')).toHaveClass(/show/);
      if (i === 0) {
        // Nothing is created from an empty or broken form
        await page.click('#confirm-create-project');
        await expect(page.locator('#project-name-error')).toHaveText('Project name is required');
        await expect(page.locator('#project-domain-error')).not.toBeEmpty();
        await page.fill('#project-name', name);
        await page.fill('#project-domain', 'not a domain');
        await page.click('#confirm-create-project');
        await expect(page.locator('#project-domain-error')).not.toBeEmpty();
        await expect(page.locator('#create-step-2')).toBeHidden();
      }
      await page.fill('#project-name', name);
      await page.fill('#project-domain', `site${i}.example.com`);
      await page.click('#confirm-create-project');
      await expect(page.locator('#create-step-2')).toBeVisible();
      await expect(page.locator('#create-connect-code-website')).toContainText('tracker.min.js');
      const key = (await page.locator('#generated-api-key-final').innerText()).trim();
      expect(key).toMatch(/^[0-9a-f]{32}$/);
      await expect(page.locator('#create-connect-code-website')).toContainText(key);
      keys.push(key);
      await page.click('#close-create-project');
      await expect(page.locator('.project-menu__item', { hasText: name })).toBeVisible();
    }
    expect(new Set(keys).size, 'every project has its own key').toBe(3);

    const stored = async () => (await (await page.request.get('/admin/projects')).json()).filter(p => names.includes(p.name));
    expect((await stored()).map(p => p.apiKey).sort()).toEqual([...keys].sort());

    // Each key collects into its own project
    const visit = (key, path) => page.request.post('/collect', {
      headers: { 'X-Project-Key': key, 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36' },
      data: { path, sessionId: `gs${stamp}${path.length}`, type: 'pageview' },
    });
    expect((await visit(keys[0], '/blog-post')).status()).toBe(202);
    expect((await visit(keys[1], '/shop-item')).status()).toBe(202);
    for (const [name, own, other] of [[names[0], '/blog-post', '/shop-item'], [names[1], '/shop-item', '/blog-post']]) {
      await page.locator('.project-menu__item', { hasText: name }).click();
      await expect(page.locator('#total-views')).toHaveText('1', { timeout: 15_000 });
      await expect(page.locator('#dashboard-content')).toContainText(own);
      await expect(page.locator('#dashboard-content')).not.toContainText(other);
    }

    // Delete the middle one: it goes, with its key; the other two stay
    const doomed = page.locator('.project-menu__item', { hasText: names[1] });
    await doomed.hover();
    await doomed.locator('.project-menu__delete').click();
    await expect(page.locator('#delete-project-modal')).toHaveClass(/show/);
    await expect(page.locator('#delete-project-name')).toContainText(names[1]);
    await page.locator('#delete-project-modal .btn-danger').click();
    await expect(page.locator('.toast', { hasText: 'Project deleted' })).toBeVisible();
    await expect(page.locator('.project-menu__item', { hasText: names[1] })).toHaveCount(0);
    await expect(page.locator('.project-menu__item', { hasText: names[0] })).toBeVisible();
    await expect(page.locator('.project-menu__item', { hasText: names[2] })).toBeVisible();
    expect((await stored()).map(p => p.name).sort()).toEqual([names[0], names[2]].sort());
    expect((await visit(keys[1], '/gone')).status(), 'a deleted project\'s key is refused').toBe(404);
    expect((await visit(keys[2], '/still-here')).status()).toBe(202);
  });

  test('the project selected last opens again on the next visit, unless it was deleted', async ({ page }) => {
    await loginViaApi(page.request);
    const stamp = Date.now();
    const first = await createProject(page.request, `Remembered ${stamp}`);
    const second = await createProject(page.request, `Other ${stamp}`);
    await page.goto('/admin-panel');
    await expect(page.locator('#active-title')).not.toHaveText(first.name); // nothing remembered yet

    await page.locator('.project-menu__item', { hasText: first.name }).click();
    await expect(page.locator('#active-title')).toHaveText(first.name);
    await page.reload();
    await expect(page.locator('#active-title')).toHaveText(first.name);
    await expect(page.locator('.project-menu__item.active')).toHaveText(new RegExp(first.name));
    await expect(page.locator('#dashboard-content')).toBeVisible();

    // A project that no longer exists is not reopened
    await page.locator('.project-menu__item', { hasText: second.name }).click();
    expect((await page.request.delete(`/admin/projects/${second.id}`)).ok()).toBe(true);
    await page.reload();
    await expect(page.locator('.project-menu__item', { hasText: second.name })).toHaveCount(0);
    await expect(page.locator('.project-menu__item.active')).toHaveCount(0);
    await expect(page.locator('#dashboard-content')).toBeHidden();
  });

  test('a heatmap colour saved as "blue" before the rename is read as ember', async ({ page }) => {
    await loginViaApi(page.request);
    await page.goto('/admin-panel');
    await page.evaluate(() => localStorage.setItem('mini-numbers-settings', JSON.stringify({ heatmapColors: 'blue' })));
    await page.reload();
    expect(await page.evaluate(() => SettingsManager.get('heatmapColors'))).toBe('ember');
    await page.click('#open-settings-btn');
    if (await page.locator('#settings-tab-project').isVisible()) await page.click('#settings-tab-preferences');
    await expect(page.locator('#setting-heatmap-colors')).toHaveValue('ember');
  });

  test('preferences are saved in this browser, change how times are shown, and Cancel discards', async ({ page }) => {
    await loginViaApi(page.request);
    await page.goto('/admin-panel');
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('mini-numbers-settings') || 'null'));
    const threePm = () => page.evaluate(() => Utils.time.formatTime('2026-01-15T15:00:00'));
    expect(await threePm()).not.toMatch(/PM/i);

    // With no project selected the dialog opens on Preferences
    await page.click('#open-settings-btn');
    if (await page.locator('#settings-tab-project').isVisible()) await page.click('#settings-tab-preferences');
    await expect(page.locator('#setting-time-format')).toBeVisible();
    await page.selectOption('#setting-time-format', '12h');
    await page.selectOption('#setting-date-format', 'YYYY-MM-DD');
    await page.selectOption('#setting-heatmap-colors', 'green');
    await page.click('#save-settings');
    await expect(page.locator('#settings-modal')).not.toHaveClass(/show/);
    expect(await saved()).toMatchObject({ timeFormat: '12h', dateFormat: 'YYYY-MM-DD', heatmapColors: 'green' });
    expect(await threePm()).toMatch(/3:00\s?PM/i);

    // They survive a reload
    await page.reload();
    expect(await threePm()).toMatch(/3:00\s?PM/i);
    await page.click('#open-settings-btn');
    if (await page.locator('#settings-tab-project').isVisible()) await page.click('#settings-tab-preferences');
    await expect(page.locator('#setting-time-format')).toHaveValue('12h');
    await expect(page.locator('#setting-date-format')).toHaveValue('YYYY-MM-DD');
    await expect(page.locator('#setting-heatmap-colors')).toHaveValue('green');

    // Cancel throws a change away
    await page.selectOption('#setting-time-format', '24h');
    await page.click('#cancel-settings');
    await expect(page.locator('#settings-modal')).not.toHaveClass(/show/);
    expect((await saved()).timeFormat).toBe('12h');
    await page.click('#open-settings-btn');
    if (await page.locator('#settings-tab-project').isVisible()) await page.click('#settings-tab-preferences');
    await expect(page.locator('#setting-time-format')).toHaveValue('12h');
  });
});
