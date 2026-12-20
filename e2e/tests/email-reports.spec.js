// @ts-check
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { loginViaApi, createProject } = require('../helpers');

// The emails the app sent, as the mail catcher saved them (see playwright.config.js)
const MAIL_DIR = path.resolve(__dirname, '../data/mail');
const sentTo = (address) => fs.readdirSync(MAIL_DIR)
  .map((file) => fs.readFileSync(path.join(MAIL_DIR, file), 'utf8'))
  .filter((mail) => new RegExp(`^To: ${address}$`, 'm').test(mail));
// The HTML part of an email, undoing quoted-printable (soft line breaks and =XX bytes)
const body = (mail) => {
  const raw = mail.slice(mail.indexOf('\r\n\r\n') + 4).replace(/=\r\n/g, '');
  return Buffer.from(raw.replace(/=([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16))), 'latin1').toString('utf8');
};

test.describe('email reports', () => {
  test('a report is created, paused, resumed, sent as a test email and deleted in the dialog', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const project = await createProject(page.request, `email reports ${Date.now()}`);
    await page.request.post(`/admin/projects/${project.id}/demo-data`, { data: { count: 200, timeScope: 7 } });
    const recipient = `owner-${Date.now()}@example.com`;

    await page.goto('/admin-panel');
    await page.locator('.project-menu__item', { hasText: project.name }).click();
    await page.click('#open-settings-btn');
    await page.click('#manage-email-reports-btn');
    const modal = page.locator('#email-reports-modal');
    await expect(modal).toHaveClass(/show/);
    await expect(modal.locator('#smtp-status-indicator')).toContainText('Configured (127.0.0.1)');
    await expect(modal.locator('#email-reports-table-body')).toContainText('No email reports yet');

    // Create: a weekly report to one address, with its own subject
    await page.fill('#email-report-recipient', recipient);
    await page.selectOption('#email-report-schedule', 'WEEKLY');
    await modal.locator('details summary').click();
    await page.fill('#email-report-subject', '{project_name} numbers for {period}');
    await page.click('#create-email-report-btn');
    const row = modal.locator('#email-reports-table-body tr', { hasText: recipient });
    await expect(row).toBeVisible();
    await expect(row).toContainText('WEEKLY');
    await expect(row).toContainText('Active');
    await expect(row).toContainText('Never');
    await expect(page.locator('#email-report-recipient')).toHaveValue('');
    const listed = await (await page.request.get(`/admin/projects/${project.id}/email-reports`)).json();
    expect(listed).toHaveLength(1);

    // Pause and resume
    await row.locator('button[title="Pause"]').click();
    await expect(row).toContainText('Inactive');
    await row.locator('button[title="Activate"]').click();
    await expect(row).not.toContainText('Inactive');

    // A test email really goes out, with the project's numbers and its countries by name
    const queued = page.waitForEvent('dialog');
    await row.locator('button[title="Test"]').click();
    const dialog = await queued;
    expect(dialog.message()).toBe('Test email queued for delivery');
    await dialog.accept();
    await expect.poll(() => sentTo(recipient).length, { timeout: 15_000 }).toBe(1);
    const mail = sentTo(recipient)[0];
    expect(mail).toMatch(new RegExp(`^Subject: ${project.name} numbers for last 7 days$`, 'm'));
    const html = body(mail);
    for (const title of ['Page Views', 'Unique Visitors', 'Top Pages', 'Top Countries']) expect(html).toContain(title);
    expect(html).toMatch(/>(United States|United Kingdom|Canada|Germany|France|Spain|Italy|Australia|Japan|Brazil)<\/td>/);

    // Delete (the dialog asks first)
    page.once('dialog', d => d.accept());
    await row.locator('button[title="Delete"]').click();
    await expect(modal.locator('#email-reports-table-body')).toContainText('No email reports yet');
    expect(await (await page.request.get(`/admin/projects/${project.id}/email-reports`)).json()).toHaveLength(0);
  });

  test('without a mail server the dialog says so, and a test email explains what to set', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await loginViaApi(page.request);
    const project = await createProject(page.request, `no smtp ${Date.now()}`);
    await page.route('**/admin/smtp/status', route => route.fulfill({ json: { configured: false } }));
    await page.route('**/email-reports/*/test', route => route.fulfill({
      status: 400, json: { error: 'SMTP is not configured. Set SMTP_HOST and SMTP_FROM environment variables.' },
    }));

    await page.goto('/admin-panel');
    await page.locator('.project-menu__item', { hasText: project.name }).click();
    await page.click('#open-settings-btn');
    await page.click('#manage-email-reports-btn');
    const modal = page.locator('#email-reports-modal');
    await expect(modal.locator('#smtp-status-indicator')).toContainText('Not configured');

    await page.fill('#email-report-recipient', 'owner@example.com');
    await page.click('#create-email-report-btn');
    const row = modal.locator('#email-reports-table-body tr', { hasText: 'owner@example.com' });
    const failed = page.waitForEvent('dialog');
    await row.locator('button[title="Test"]').click();
    const dialog = await failed;
    expect(dialog.message()).toContain('Set SMTP_HOST and SMTP_FROM');
    await dialog.accept();
  });
});
