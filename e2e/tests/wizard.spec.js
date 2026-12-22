// @ts-check
const { test, expect } = require('@playwright/test');

/** The unconfigured second server from playwright.config.js. */
const WIZARD = `http://localhost:${Number(process.env.E2E_PORT || '8080') + 1}`;

test.describe('setup wizard', () => {
  test('the first visit creates the owner\'s account on one screen, then the first project', async ({ page, context }, testInfo) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: WIZARD });
    await page.goto(`${WIZARD}/`);
    await expect(page).toHaveURL(/\/setup/);
    const shoot = async (name) => {
      for (const theme of ['light', 'dark']) {
        if ((await page.evaluate(() => document.documentElement.getAttribute('data-theme') || 'light')) !== theme) await page.click('#theme-toggle');
        // Cards inside the closed Advanced section keep finished transitions around: only running ones count
        await page.waitForFunction(() => !document.getAnimations().some(a => a instanceof CSSTransition && a.playState === 'running'));
        await page.screenshot({ path: testInfo.outputPath(`${name}-${theme}.png`), fullPage: true });
      }
    };

    // A welcome first: what this is, what is about to happen, and one button
    await expect(page.getByRole('heading', { name: 'Welcome to Mini Numbers' })).toBeVisible();
    await expect(page.locator('#step-welcome .step-list__item')).toHaveCount(3);
    await expect(page.locator('#admin-username')).toBeHidden();
    await expect(page.locator('#btn-submit')).toBeHidden();
    await shoot('welcome');
    await page.click('#btn-get-started');
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
    await expect(page.locator('#admin-username')).toBeFocused();
    const setupNeeded = async () => (await (await page.request.get(`${WIZARD}/setup/api/status`)).json()).setupNeeded;

    // One screen: the two fields and the button are there; everything else is tucked away
    await expect(page.locator('#admin-username')).toHaveValue(''); // no preset name
    await expect(page.locator('#admin-password')).toHaveValue(''); // and no preset password
    await expect(page.locator('#btn-submit')).toHaveText('Create account');
    await expect(page.locator('#advanced-settings')).not.toHaveAttribute('open', '');
    await expect(page.locator('input[name="serverPort"]')).toBeHidden();

    // The privacy choice is on the first screen, not tucked away: three modes, each saying what it keeps
    const modes = page.locator('#privacy-choice .radio-card');
    await expect(modes).toHaveCount(3);
    await expect(page.locator('#privacy-choice input[value="STANDARD"]')).toBeChecked();
    for (const [i, kept] of [[0, 'Country, region and city'], [1, 'Country only'], [2, 'No location at all']]) {
      await expect(modes.nth(i)).toBeVisible();
      await expect(modes.nth(i)).toContainText(kept);
    }
    for (const theme of ['light', 'dark']) {
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
      // The three cards sit side by side and none is squeezed out of the form
      const boxes = await modes.evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { top: r.top, right: r.right, w: r.width }; }));
      const form = await page.locator('#step-account').evaluate((e) => e.getBoundingClientRect().right);
      expect(new Set(boxes.map((b) => Math.round(b.top))).size).toBe(1);
      for (const b of boxes) { expect(b.w).toBeGreaterThan(120); expect(b.right).toBeLessThanOrEqual(form + 1); }
      if (process.env.SHOT) { await page.waitForTimeout(700); await page.screenshot({ path: `${process.env.SHOT}/setup-privacy-${theme}.png`, fullPage: true }); }
    }
    await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));

    // Nothing is saved from an empty or broken form
    await page.click('#btn-submit');
    await expect(page.locator('#error-adminUsername')).toHaveText('Choose a username');
    await expect(page.locator('#error-adminPassword')).toHaveText('Use at least 8 characters');
    await page.fill('#admin-username', 'two words');
    await page.click('#btn-submit');
    await expect(page.locator('#error-adminUsername')).toHaveText(/letters, numbers/);
    expect(await setupNeeded()).toBe(true);

    // Generate offers a strong password, shows it and can copy it
    await page.fill('#admin-username', 'owner');
    await page.click('#btn-generate-password');
    await expect(page.locator('#admin-password')).toHaveAttribute('type', 'text');
    const generated = await page.locator('#admin-password').inputValue();
    expect(generated).toMatch(/^[A-HJ-NP-Za-km-z2-9]{20}$/);
    await expect(page.locator('#generated-password-note')).toBeVisible();
    await page.click('#btn-copy-password');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(generated);

    // Typing your own replaces it
    const password = 'My-own-pass-2026';
    await page.fill('#admin-password', password);
    await expect(page.locator('#generated-password-note')).toBeHidden();

    // The page says that plain HTTP sign-in is on (this server has no HTTPS)
    await expect(page.locator('#http-note')).toBeVisible();
    await expect(page.locator('input[name="isDevelopment"]')).toBeChecked();

    await shoot('account');

    await page.click('#btn-submit');
    await expect(page.locator('#success-modal')).toBeVisible({ timeout: 15_000 });

    // The chosen name and password sign in; "admin" was never created
    await expect.poll(async () => (await page.request.get(`${WIZARD}/health`)).ok(), { timeout: 20_000 }).toBe(true);
    expect((await page.request.post(`${WIZARD}/api/login`, { data: { username: 'admin', password } })).status()).toBe(401);
    await page.goto(`${WIZARD}/login`);
    await page.fill('#username', 'owner');
    await page.fill('#password', password);
    await page.click('#login-btn');
    await page.waitForURL(/admin-panel/);

    // Setup is over: the wizard is closed for good
    expect((await (await page.request.get(`${WIZARD}/setup/api/status`)).json()).setupNeeded).toBe(false);

    const shootDialog = async (name) => {
      for (const theme of ['light', 'dark']) {
        await page.evaluate(t => ThemeManager.isDark() === (t === 'dark') || ThemeManager.toggle(), theme);
        await page.waitForTimeout(400);
        await page.screenshot({ path: testInfo.outputPath(`${name}-${theme}.png`) });
      }
    };

    // A brand-new install greets its owner, who then creates the first project
    await expect(page.locator('#onboarding-modal')).toHaveClass(/show/);
    await expect(page.locator('#onboarding-modal .step-list__item')).toHaveCount(4);
    await expect(page.locator('.project-menu__item')).toHaveCount(0);
    await shootDialog('first-steps');
    // Its one button starts the first step
    await page.click('#start-onboarding');
    await expect(page.locator('#onboarding-modal')).not.toHaveClass(/show/);
    await expect(page.locator('#create-project-modal')).toHaveClass(/show/);
    await expect(page.locator('#create-step-label')).toHaveText(/Step 1 of 2/);
    await expect(page.locator('#confirm-create-project')).toHaveText('Next');
    await page.fill('#project-name', 'My first site');
    await page.fill('#project-domain', 'first.example.com');
    await shootDialog('project-step-1');
    await page.click('#confirm-create-project');
    await expect(page.locator('#create-step-2')).toBeVisible();
    await expect(page.locator('#create-step-label')).toHaveText(/Step 2 of 2/);
    await expect(page.locator('#confirm-create-project')).toHaveText('Go to dashboard');
    await expect(page.locator('#cancel-create-project')).toBeHidden(); // the project exists, nothing to cancel
    await shootDialog('project-step-2');
    const key = (await page.locator('#generated-api-key-final').innerText()).trim();
    expect(key).toMatch(/^[0-9a-f]{32}$/);
    await page.click('#close-create-project');
    await expect(page.locator('.project-menu__item', { hasText: 'My first site' })).toBeVisible();

    // The new project collects, and the welcome dialog does not come back
    const sent = await page.request.post(`${WIZARD}/collect`, {
      headers: { 'X-Project-Key': key, 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36' },
      data: { path: '/hello', sessionId: 'firstrunsession', type: 'pageview' },
    });
    expect(sent.status()).toBe(202);
    await page.reload();
    await expect(page.locator('.project-menu__item', { hasText: 'My first site' })).toBeVisible();
    await expect(page.locator('#onboarding-modal')).not.toHaveClass(/show/);
  });

  test('once the time after a start has passed, the screen says setup is closed and how to open it again', async ({ page }, testInfo) => {
    // The limit itself is unit-tested (LaunchHardeningTest); here the server's answer is faked
    await page.route('**/setup/api/status', route => route.fulfill({ json: { setupNeeded: true, servicesReady: false, setupOpen: false, message: '' } }));
    await page.goto(`${WIZARD}/setup/wizard.html`);
    await expect(page.getByRole('heading', { name: 'Setup is closed' })).toBeVisible();
    await expect(page.locator('#restart-command')).toHaveText('docker compose restart mini-numbers');
    await expect(page.locator('#btn-get-started')).toBeHidden();
    await expect(page.locator('#btn-submit')).toBeHidden();
    await page.screenshot({ path: testInfo.outputPath('closed.png'), fullPage: true });
  });
});
