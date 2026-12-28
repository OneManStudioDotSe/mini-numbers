// @ts-check
const { defineConfig } = require('@playwright/test');
const path = require('path');

const JAR = path.resolve(__dirname, '../build/libs/mini-numbers-all.jar');
const DB = path.resolve(__dirname, 'data/e2e.db');
const PORT = process.env.E2E_PORT || '8080'; // set E2E_PORT when 8080 is busy
const WIZARD_PORT = String(Number(PORT) + 1);
const WIZARD_DIR = path.resolve(__dirname, 'data/wizard');
const MAIL_PORT = String(Number(PORT) + 3);
const MAIL_DIR = path.resolve(__dirname, 'data/mail'); // the emails the app sent (mail-catcher.js)

/**
 * Boots the real fat JAR on a throwaway SQLite database for every run.
 * ADMIN_PASSWORD is plain text here on purpose: the app hashes it into the
 * fresh database on first start (see ServiceManager), which is also what a
 * self-hoster gets when they set a plain password in .env.
 */
module.exports = defineConfig({
  testDir: './tests',
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: 'chrome',
    // The fake tracked site is served by request interception, which Chrome treats as a
    // public-address-space page; its local-network-access check would then block the page
    // from loading the tracker from, or beaconing to, localhost. Real deployments have both
    // ends on public hosts, so the check is irrelevant to what these tests verify.
    launchOptions: { args: ['--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessChecks'] },
    // Headless Chrome says "HeadlessChrome" in its User-Agent, which the server turns away as a bot: the tracked
    // pages in these tests are visits by a person, so they say what Chrome on a desktop says
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [{
    // .env: the privacy mode test saves its choice there, and a run that was cut short must not leave it behind
    command: `rm -f "${DB}" "${DB}-wal" "${DB}-shm" "${path.resolve(__dirname, '.env')}" && mkdir -p "${path.dirname(DB)}" && java -jar "${JAR}"`,
    url: `http://localhost:${PORT}/health`,
    timeout: 90_000,
    reuseExistingServer: false,
    env: {
      PORT,
      ADMIN_USERNAME: 'admin',
      ADMIN_PASSWORD: 'E2e-password-123',
      SERVER_SALT: 'e2e-salt-0123456789abcdef0123456789abcdef0123456789abcdef',
      DB_SQLITE_PATH: DB,
      KTOR_DEVELOPMENT: 'true',
      ALLOWED_ORIGINS: '*',
      // The mail catcher below: email reports are really sent, and tests read them from MAIL_DIR
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: MAIL_PORT,
      SMTP_STARTTLS: 'false',
      SMTP_FROM: 'reports@e2e.invalid',
    },
  }, {
    command: `node "${path.resolve(__dirname, 'mail-catcher.js')}" ${MAIL_PORT} "${MAIL_DIR}"`,
    port: Number(MAIL_PORT),
    reuseExistingServer: false,
  }, {
    // A second, unconfigured instance in an empty directory, for the first-run setup test (wizard.spec.js)
    command: `rm -rf "${WIZARD_DIR}" && mkdir -p "${WIZARD_DIR}" && cd "${WIZARD_DIR}" && java -jar "${JAR}"`,
    url: `http://localhost:${WIZARD_PORT}/health`,
    timeout: 90_000,
    reuseExistingServer: false,
    env: { PORT: WIZARD_PORT },
  }],
});
