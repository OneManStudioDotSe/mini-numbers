// @ts-check
const { test, expect } = require('@playwright/test');
const { loginViaUi, loginViaApi, createProject, ADMIN } = require('../helpers');

test.describe('authentication', () => {
  test('root redirects to the login page and a wrong password is rejected in place', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/login/);
    await page.fill('#username', ADMIN.username);
    await page.fill('#password', 'definitely-wrong');
    await page.click('#login-btn');
    await expect(page.locator('#error-message')).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });

  test('a valid login reaches the dashboard and sign-out returns to login', async ({ page }) => {
    // On an empty database the welcome dialog would cover the sign-out button
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaUi(page);
    await expect(page.locator('#sidebar')).toBeVisible();
    await page.click('#sign-out-btn');
    await expect(page.locator('#logout-modal')).toHaveClass(/show/);
    await page.click('#confirm-logout');
    await expect(page).toHaveURL(/\/login/);
    // The session is really gone: the admin API now refuses the browser.
    const r = await page.request.get('/admin/projects');
    expect(r.status()).toBe(401);
  });

  test('a viewer sees the numbers but no controls that change them', async ({ browser, request }) => {
    await loginViaApi(request);
    const project = await createProject(request);
    const username = `viewer${Date.now()}`;
    const created = await request.post('/admin/users', { data: { username, password: 'Viewer-pass-123', role: 'viewer' } });
    expect(created.status()).toBe(201);

    const context = await browser.newContext();
    const page = await context.newPage();
    const forbidden = [];
    page.on('response', r => { if (r.status() === 403) forbidden.push(new URL(r.url()).pathname); });
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await page.goto('/login');
    await page.fill('#username', username);
    await page.fill('#password', 'Viewer-pass-123');
    await page.click('#login-btn');
    await page.waitForURL(/admin-panel/);
    await page.locator('.project-menu__item', { hasText: project.name }).click();
    await expect(page.locator('#view-raw-events-btn')).toBeVisible();

    for (const id of ['#new-project-btn', '#sidebar-demos', '#demo-project-btn', '#demo-app-btn', '#generate-demo-btn', '#manage-goals-btn']) {
      await expect(page.locator(id), id).toBeHidden();
    }
    await expect(page.locator('.project-menu__item', { hasText: project.name }).locator('.project-menu__delete')).toBeHidden();
    await page.click('#open-settings-btn');
    await expect(page.locator('#rotate-project-api-key')).toBeHidden();
    await expect(page.locator('#settings-tab-code')).toBeHidden(); // the key and the code are for admins
    await expect(page.locator('#setting-project-kind')).toBeHidden();
    await expect(page.locator('#setting-project-name')).toHaveAttribute('readonly', '');
    await page.click('#settings-tab-account');
    await expect(page.locator('#account-username')).toHaveText(username);
    await expect(page.locator('#change-password-btn')).toBeVisible();
    await expect(page.locator('#manage-users-btn')).toBeHidden();
    await page.click('#settings-tab-preferences');
    await page.click('#save-settings');
    await page.waitForTimeout(500);
    expect(forbidden, 'nothing the viewer did was refused').toEqual([]);
    await context.close();
  });

  // Every sign-in and password change counts toward the credential limit (20 per IP per minute), so this test spends
  // as few as it can: one admin sign-in shared by the page and its API requests.
  test('an admin adds a user in Settings, who signs in with the shown password and changes it', async ({ browser, page }) => {
    await loginViaApi(page.request);
    await createProject(page.request);
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await page.goto('/admin-panel');
    await page.click('#open-settings-btn');
    await page.click('#settings-tab-account');
    await expect(page.locator('#account-username')).toHaveText(ADMIN.username);
    await page.click('#manage-users-btn');
    await expect(page.locator('#users-modal')).toHaveClass(/show/);
    await expect(page.locator('#users-list tr:has(.badge) td').first()).toHaveText(`${ADMIN.username} you`);

    const username = `teammate${Date.now()}`;
    await page.fill('#new-user-name', username);
    await page.click('#add-user-btn');
    await expect(page.locator('#new-user-password')).toBeVisible();
    const password = await page.locator('#new-user-password-value').textContent();
    expect(password).toMatch(/^[A-Za-z2-9]{20}$/);
    const row = page.locator('#users-list tr', { hasText: username });
    await expect(row).toContainText('Active');
    await row.locator('select').selectOption('admin');
    await expect(page.locator('.toast', { hasText: 'Role changed' })).toBeVisible();
    await row.locator('select').selectOption('viewer');

    // The new user signs in with the shown password and changes it
    const context = await browser.newContext();
    const teammate = await context.newPage();
    await teammate.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await teammate.goto('/login');
    await teammate.fill('#username', username);
    await teammate.fill('#password', password);
    await teammate.click('#login-btn');
    await teammate.waitForURL(/admin-panel/);
    await teammate.click('#open-settings-btn');
    await teammate.click('#settings-tab-account');
    await teammate.click('#change-password-btn');
    await teammate.fill('#current-password', 'not-the-password');
    await teammate.fill('#new-password', 'Chosen-pass-456');
    await teammate.fill('#repeat-password', 'Chosen-pass-456');
    await teammate.click('#submit-change-password');
    await expect(teammate.locator('#change-password-error')).toHaveText('Current password is incorrect');
    await teammate.fill('#current-password', password);
    await teammate.click('#submit-change-password');
    await teammate.waitForURL(/\/login/);
    expect((await teammate.request.get('/admin/projects')).status(), 'signed out').toBe(401);
    await context.close();

    // Deactivate, then remove
    page.on('dialog', d => d.accept());
    await row.getByRole('button', { name: 'Deactivate' }).click();
    await expect(row).toContainText('Deactivated');
    await row.getByRole('button', { name: `Remove ${username}` }).click();
    await expect(page.locator('#users-list tr', { hasText: username })).toHaveCount(0);
  });

  test('the dashboard and its API are closed until sign-in, and a reload keeps the session', async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await page.goto('/admin-panel');
    await expect(page).toHaveURL(/\/login/);
    for (const path of ['/admin/projects', '/admin/users', '/metrics']) {
      expect((await page.request.get(path)).status(), `${path} signed out`).toBe(401);
    }
    await loginViaUi(page);
    await expect(page).toHaveURL(/admin-panel/);
    await page.reload();
    await expect(page).toHaveURL(/admin-panel/);
    expect((await page.request.get('/admin/projects')).status()).toBe(200);
    await context.close();
  });

  // There is no public sign-up: accounts exist only because an admin made them.
  test('no self sign-up; a taken name is refused; a deactivated or removed user cannot sign in', async ({ browser, page }) => {
    await page.goto('/login');
    await expect(page.locator('a, button', { hasText: /sign up|register|create (an )?account/i })).toHaveCount(0);
    for (const path of ['/signup', '/register', '/api/signup', '/api/register']) {
      expect([404, 405], `${path} does not exist`).toContain((await page.request.post(path, { data: { username: 'x', password: 'Some-pass-123' } })).status());
    }

    await loginViaApi(page.request);
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await page.goto('/admin-panel');
    await page.click('#open-settings-btn');
    await page.click('#settings-tab-account');
    await page.click('#manage-users-btn');
    const username = `temp${Date.now()}`;
    await page.fill('#new-user-name', username);
    await page.click('#add-user-btn');
    await expect(page.locator('#new-user-password')).toBeVisible();
    const password = await page.locator('#new-user-password-value').textContent();
    const row = page.locator('#users-list tr', { hasText: username });
    await expect(row).toContainText('Active');

    await page.fill('#new-user-name', username);
    await page.click('#add-user-btn');
    await expect(page.locator('#add-user-error')).not.toBeEmpty();
    await expect(page.locator('#users-list tr', { hasText: username })).toHaveCount(1);

    // Signing in from another browser; the server allows 20 sign-ins a minute, so wait a 429 out
    const other = await browser.newContext();
    const signIn = async () => {
      let status = 429;
      await expect.poll(async () => (status = (await other.request.post('/api/login', { data: { username, password } })).status()),
        { timeout: 70_000, intervals: [1_000, 5_000] }).not.toBe(429);
      return status;
    };
    test.setTimeout(240_000);
    expect(await signIn(), 'the new user can sign in').toBe(200);

    page.on('dialog', dialog => dialog.accept());
    await row.locator('[data-action="toggleActive"]').click();
    await expect(row).toContainText('Deactivated');
    expect((await other.request.get('/admin/projects')).status(), 'signed out at once').toBe(401);
    expect(await signIn(), 'deactivated').toBe(401);

    await row.locator('[data-action="toggleActive"]').click();
    await expect(row).toContainText('Active');
    expect(await signIn(), 'reactivated').toBe(200);

    await row.locator('[data-action="removeUser"]').click();
    await expect(page.locator('#users-list tr', { hasText: username })).toHaveCount(0);
    expect((await other.request.get('/admin/projects')).status()).toBe(401);
    expect(await signIn(), 'removed').toBe(401);
    await other.close();
  });
});
