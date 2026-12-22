// @ts-check
const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { loginViaApi, createProject } = require('../helpers');

/** Open the dashboard on a project; the privacy chip sits in its filter bar */
async function openDashboard(page, project) {
  await page.goto('/admin-panel');
  await page.locator('.project-menu__item', { hasText: project.name }).click();
  await expect(page.locator('#privacy-chip')).toBeVisible();
}

/** Open the privacy dialog and download the statement: { name, text } */
async function download(page) {
  await page.click('#privacy-chip');
  await expect(page.locator('#privacy-modal')).toHaveClass(/show/);
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#privacy-download-btn')]);
  return { name: file.suggestedFilename(), text: fs.readFileSync(await file.path(), 'utf8') };
}

/** The paragraph under "For your privacy policy" */
const paragraph = (text) => text.split('## For your privacy policy\n\n')[1].split('\n')[0];

test.describe('privacy statement', () => {
  let project;
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    project = await createProject(page.request, `privacy ${Date.now()}`);
  });

  test('the privacy dialog downloads a statement of what this server stores, in its own settings', async ({ page }, testInfo) => {
    await openDashboard(page, project);
    const version = (await (await page.request.get('/health')).json()).version;
    const { name, text } = await download(page);
    fs.writeFileSync(testInfo.outputPath(name), text); // to read it after a run

    expect(name).toMatch(/^privacy-statement-\d{4}-\d{2}-\d{2}\.md$/);
    expect(text.startsWith('# How this site counts visits\n')).toBe(true);
    // The e2e server runs the defaults: Standard mode, a 24-hour visitor code, no retention limit
    expect(text).toContain(`Made by Mini Numbers ${version} on ${name.slice(18, 28)} from this server's settings: Standard privacy mode, visitor codes replaced every day, no retention limit.`);
    const policy = paragraph(text);
    expect(policy).toContain('It sets no cookies');
    expect(policy).toContain('For each page you open it records the page\'s address (without anything after "?"), the site that sent you there and any campaign tags in the link.');
    expect(policy).toContain('It also records your country, region and city (looked up from your IP address on our server) and your browser, operating system and type of device.');
    expect(policy).toContain('replaced every day, so after that');
    expect(policy).toContain('The records are kept until we delete them.');
    // The details are the dialog's own lists
    const stored = await page.locator('#privacy-stored li').allTextContents();
    expect(stored.length).toBeGreaterThan(3);
    for (const item of stored) expect(text).toContain(`- ${item}`);
    for (const item of await page.locator('#privacy-never li').allTextContents()) expect(text).toContain(`- ${item}`);
    expect(text).toContain('## Kept in the visitor\'s browser');
    expect(text).toContain('data-respect-privacy-signals="false"');

    for (const theme of ['light', 'dark']) {
      await page.evaluate(t => document.documentElement.setAttribute('data-theme', t), theme);
      // colours fade between themes (charts drawn again on the switch cancel some fades, so wait for none running)
      await page.waitForFunction(() => !document.getAnimations().some(a => a instanceof CSSTransition));
      const button = await page.locator('#privacy-download-btn').evaluate(el => {
        const style = getComputedStyle(el);
        return { color: style.color, background: style.backgroundColor };
      });
      expect(button.color, `the button's text differs from its background in ${theme}`).not.toBe(button.background);
      await page.locator('#privacy-modal .modal-content').screenshot({ path: testInfo.outputPath(`privacy-${theme}.png`) });
    }
  });

  test('Strict and Paranoid modes, a shorter visitor code and a retention limit change the statement', async ({ page }) => {
    const answer = (body) => page.route('**/admin/privacy', route => route.fulfill({ json: body }));

    await answer({ privacyMode: 'STRICT', hashRotationHours: 6, dataRetentionDays: 30 });
    await openDashboard(page, project);
    let policy = paragraph((await download(page)).text);
    expect(policy).toContain('It also records your country (looked up from your IP address on our server) and your browser, operating system and type of device.');
    expect(policy).not.toContain('region');
    expect(policy).toContain('replaced every 6 hours');
    expect(policy).toContain('The records are deleted after 30 days.');

    await page.unroute('**/admin/privacy');
    await answer({ privacyMode: 'PARANOID', hashRotationHours: 48, dataRetentionDays: 0 });
    await openDashboard(page, project);
    const { text } = await download(page);
    policy = paragraph(text);
    expect(policy).toContain('the site that sent you there and any campaign tags in the link.');
    expect(policy).not.toContain('It also records');
    expect(policy).not.toContain('your country');
    expect(policy).not.toContain('your browser,');
    expect(policy).not.toContain('looked up from your IP address');
    expect(policy).toContain('replaced every 2 days');
    expect(text).toContain('Paranoid privacy mode');
    expect(text).toContain('- Any location data');
  });

  test('an admin changes the privacy mode in Settings and the chip follows', async ({ page }, testInfo) => {
    const setMode = (mode) => page.request.put('/admin/privacy', { data: { privacyMode: mode } });
    try {
      await openDashboard(page, project);
      await expect(page.locator('#privacy-chip-text')).toContainText('Standard');
      await page.click('#open-settings-btn');
      await page.click('#settings-tab-account');
      const select = page.locator('#privacy-mode-select');
      await expect(select).toHaveValue('STANDARD');
      await expect(page.locator('#privacy-mode-save')).toBeDisabled(); // nothing to change yet
      for (const theme of ['light', 'dark']) {
        await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
        await page.waitForTimeout(400);
        await page.locator('#settings-modal .modal-content').screenshot({ path: testInfo.outputPath(`privacy-mode-${theme}.png`) });
      }
      await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));

      await select.selectOption('STRICT');
      await Promise.all([page.waitForEvent('load'), page.click('#privacy-mode-save')]);
      await page.locator('.project-menu__item', { hasText: project.name }).click();
      await expect(page.locator('#privacy-chip-text')).toContainText('Strict');
      await page.click('#privacy-chip');
      await expect(page.locator('#privacy-stored')).toContainText('Country only');
      expect((await (await page.request.get('/admin/privacy')).json()).privacyMode).toBe('STRICT');
    } finally {
      expect((await setMode('STANDARD')).ok()).toBe(true); // the other tests expect the default
    }
  });
});
