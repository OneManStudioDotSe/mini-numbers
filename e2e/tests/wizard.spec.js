// @ts-check
const { test, expect } = require('@playwright/test');

/** The unconfigured second server from playwright.config.js. */
const WIZARD = `http://localhost:${Number(process.env.E2E_PORT || '8080') + 1}`;

test.describe('setup wizard', () => {
  test('the first visit creates the owner\'s account on one screen, then the first project', async ({ page, context }, testInfo) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: WIZARD });
    await page.goto(`${WIZARD}/`);
    await expect(page).toHaveURL(/\/setup/);
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
    const setupNeeded = async () => (await (await page.request.get(`${WIZARD}/setup/api/status`)).json()).setupNeeded;

    // One screen: the three fields and the button are there; everything else is tucked away
    await expect(page.locator('#admin-username')).toHaveValue(''); // no preset name
    await expect(page.locator('#admin-password')).toHaveValue(''); // and no preset password
    await expect(page.locator('#setup-token')).toBeVisible();
    await expect(page.locator('#btn-submit')).toHaveText('Create account');
    await expect(page.locator('#advanced-settings')).not.toHaveAttribute('open', '');
    await expect(page.locator('input[name="serverPort"]')).toBeHidden();

    // Nothing is saved from an empty or broken form
    await page.click('#btn-submit');
    await expect(page.locator('#error-adminUsername')).toHaveText('Choose a username');
    await expect(page.locator('#error-adminPassword')).toHaveText('Use at least 8 characters');
    await expect(page.locator('#error-setupToken')).toHaveText(/setup token/i);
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

    // The page says how to find the token, and that plain HTTP sign-in is on (this server has no HTTPS)
    await expect(page.locator('#token-command')).toContainText('Setup token');
    await expect(page.locator('#http-note')).toBeVisible();
    await expect(page.locator('input[name="isDevelopment"]')).toBeChecked();

    for (const theme of ['light', 'dark']) {
      if ((await page.evaluate(() => document.documentElement.getAttribute('data-theme') || 'light')) !== theme) await page.click('#theme-toggle');
      // Cards inside the closed Advanced section keep finished transitions around: only running ones count
      await page.waitForFunction(() => !document.getAnimations().some(a => a instanceof CSSTransition && a.playState === 'running'));
      await page.screenshot({ path: testInfo.outputPath(`setup-${theme}.png`), fullPage: true });
    }

    // The account needs the setup token from the server log (fixed to a known value in playwright.config.js)
    await page.fill('#setup-token', 'not-the-token');
    await page.click('#btn-submit');
    await expect(page.locator('#error-setupToken')).toHaveText(/setup token/i);
    expect(await setupNeeded()).toBe(true);

    await page.fill('#setup-token', 'e2e-setup-token');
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

    // A brand-new install greets its owner, who then creates the first project
    await expect(page.locator('#onboarding-modal')).toHaveClass(/show/);
    await expect(page.locator('#onboarding-checklist')).toContainText('Create your first project');
    await expect(page.locator('.project-menu__item')).toHaveCount(0);
    await page.click('#dismiss-onboarding');
    await expect(page.locator('#onboarding-modal')).not.toHaveClass(/show/);
    await page.click('#new-project-btn');
    await page.fill('#project-name', 'My first site');
    await page.fill('#project-domain', 'first.example.com');
    await page.click('#confirm-create-project');
    await expect(page.locator('#create-step-2')).toBeVisible();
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
});
