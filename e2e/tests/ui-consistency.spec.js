// @ts-check
// Rules the interface keeps, measured in a real browser at a laptop's 1280 x 720:
//  - every dialog fits the screen without scrolling (two lists that are long by nature may scroll inside),
//    has the same header, title, close button and footer, and is announced as a dialog;
//  - every click area is at least 24 x 24 px (WCAG 2.2, 2.5.8) and its padding is the same on both sides;
//  - buttons and selects of one kind have one height, and none falls back to the browser's own font size;
//  - corners come in two shapes only (a 12 px box and fully rounded), and every button, select and text field is
//    40 px tall, with small buttons (28 px) as the one compact size.
const { test, expect } = require('@playwright/test');
const { loginViaApi, createProject } = require('../helpers');

const WIZARD = `http://localhost:${Number(process.env.E2E_PORT || '8080') + 1}`;
const MIN_TARGET = 24;

/** Dialogs whose content is a list as long as the data: the list scrolls inside the dialog, the dialog still fits. */
const LONG_BY_NATURE = ['raw-events-modal', 'whats-new-modal'];
/** Small confirmations: a question and two buttons, no header bar or close button. */
const CONFIRMATIONS = ['logout-modal', 'delete-project-modal'];

/** How each dialog is opened from the dashboard: a click, with what must happen first. */
const DIALOGS = {
  'create-project-modal': async page => page.click('#new-project-btn'),
  // Its button shows only while a project has no data
  'demo-data-modal': async page => page.evaluate(() => document.getElementById('demo-data-modal').classList.add('show')),
  'raw-events-modal': async page => page.click('#view-raw-events-btn'),
  'ping-test-modal': async page => page.click('#ping-test-btn'),
  'whats-new-modal': async page => page.click('#whats-new-btn'),
  'privacy-modal': async page => page.click('#privacy-chip'),
  'goals-modal': async page => { await openSection(page, '#manage-goals-btn'); await page.click('#manage-goals-btn'); },
  'funnels-modal': async page => { await openSection(page, '#manage-funnels-btn'); await page.click('#manage-funnels-btn'); },
  'segments-modal': async page => { await openSection(page, '#manage-segments-btn'); await page.click('#manage-segments-btn'); },
  'settings-modal': async page => page.click('#open-settings-btn'),
  'email-reports-modal': async page => { await page.click('#open-settings-btn'); await page.click('#manage-email-reports-btn'); },
  'change-password-modal': async page => { await page.click('#open-settings-btn'); await page.click('#settings-tab-account'); await page.click('#change-password-btn'); },
  'users-modal': async page => { await page.click('#open-settings-btn'); await page.click('#settings-tab-account'); await page.click('#manage-users-btn'); },
  'logout-modal': async page => page.click('#sign-out-btn'),
  'delete-project-modal': async page => { await page.locator('.project-menu__item.active').hover(); await page.locator('.project-menu__item.active .project-menu__delete, .project-menu__item.active [class*=delete]').first().click(); },
  'onboarding-modal': async page => page.evaluate(() => document.getElementById('onboarding-modal').classList.add('show')),
};

/** Open the collapsed section a control lives in, so it can be clicked. */
async function openSection(page, selector) {
  const header = page.locator('.dashboard-section', { has: page.locator(selector) }).locator('.dashboard-section__header');
  if (await header.getAttribute('aria-expanded') === 'false') await header.click();
}

/** Click areas inside `root` that are too small or padded unevenly, as readable lines. */
function badTargets(root, min) {
  const scope = document.querySelector(root);
  if (!scope) return [`${root} not found`];
  const problems = [];
  for (const el of scope.querySelectorAll('button, a[href], select, input:not([type=hidden]), summary, [role=button], [role=tab]')) {
    if (!el.checkVisibility || !el.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true })) continue;
    const style = getComputedStyle(el);
    let rect = el.getBoundingClientRect();
    // A checkbox or radio drawn by its label (the input itself is hidden from sight) is clicked on the label
    if (el.matches('input[type=checkbox], input[type=radio]') && el.closest('label')) rect = el.closest('label').getBoundingClientRect();
    // Links inside a sentence are exempt, as in the guideline
    if (el.matches('a') && style.display === 'inline') continue;
    if (rect.width === 0 || rect.height === 0) continue;
    const name = `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : ''}`;
    if (rect.width < min - 0.5 || rect.height < min - 0.5) problems.push(`${name} is ${Math.round(rect.width)}x${Math.round(rect.height)}`);
    if (el.matches('button, .btn')) {
      const [top, right, bottom, left] = ['Top', 'Right', 'Bottom', 'Left'].map(side => parseFloat(style['padding' + side]));
      if (Math.abs(left - right) > 1 || Math.abs(top - bottom) > 1) problems.push(`${name} padding ${top}/${right}/${bottom}/${left}`);
      const ownText = [...el.childNodes].some(n => n.nodeType === Node.TEXT_NODE && n.textContent.trim());
      if (ownText && Math.abs(parseFloat(style.fontSize) - 13.3333) < 0.01) problems.push(`${name} uses the browser's own font size`);
    }
  }
  return [...new Set(problems)];
}

/** Corners that are neither square, the 12 px box nor fully rounded, and controls off the shared heights, inside `root`. */
function offSystem(root) {
  const scope = document.querySelector(root);
  if (!scope) return [`${root} not found`];
  const problems = [];
  const nameOf = el => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).join('.') : ''}`;
  for (const el of [scope, ...scope.querySelectorAll('*')]) {
    // the browser draws its own radio buttons and checkboxes
    if (el.closest('svg') || el.matches('input[type=radio], input[type=checkbox]') || !el.checkVisibility || !el.checkVisibility()) continue;
    const style = getComputedStyle(el);
    for (const corner of ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft']) {
      const radius = style[`border${corner}Radius`];
      if (!['0px', '12px', '9999px'].includes(radius)) { problems.push(`${nameOf(el)} corner ${radius}`); break; }
    }
    if (el.matches('.btn, .select, input.input') && el.getBoundingClientRect().height > 0) {
      const height = Math.round(el.getBoundingClientRect().height);
      const expected = el.matches('.btn-sm') && !el.closest('.dashboard-header') ? 28 : 40;
      if (height !== expected) problems.push(`${nameOf(el)} is ${height} px tall, not ${expected}`);
    }
  }
  return [...new Set(problems)];
}
const shapes = (page, root) => page.evaluate(`(${offSystem.toString()})(${JSON.stringify(root)})`);

/** badTargets run in the page. */
const targets = (page, root) => page.evaluate(`(${badTargets.toString()})(${JSON.stringify(root)}, ${MIN_TARGET})`);

/**
 * How far the icon of an icon-only button sits from the button's centre, in px; null when the button holds anything
 * but one icon. Runs in the page (locator.evaluate).
 */
function iconOffCentre(button) {
  const icon = button.querySelector('i[class^="ri-"]');
  if (!icon || button.children.length !== 1 || button.textContent.trim()) return null;
  const b = button.getBoundingClientRect();
  const i = icon.getBoundingClientRect();
  return Math.max(Math.abs(i.left + i.width / 2 - (b.left + b.width / 2)), Math.abs(i.top + i.height / 2 - (b.top + b.height / 2)));
}

/** What is wrong with the open dialog `id`, as readable lines. */
function dialogProblems({ id, longByNature, confirmation }) {
  const modal = document.getElementById(id);
  const box = modal.querySelector('.modal-content');
  const problems = [];
  if (!box) return ['no .modal-content'];
  const rect = box.getBoundingClientRect();
  if (rect.top < 0 || rect.bottom > innerHeight || rect.left < 0 || rect.right > innerWidth) problems.push(`does not fit the screen (${Math.round(rect.height)} px tall)`);
  if (!longByNature) {
    // a list as long as the data (.modal-list) scrolls on its own; nothing else may
    for (const el of box.querySelectorAll('*:not(.modal-list)')) {
      const overflow = getComputedStyle(el).overflowY;
      if ((overflow === 'auto' || overflow === 'scroll') && el.clientHeight > 0 && el.scrollHeight > el.clientHeight + 1) {
        problems.push(`scrolls: ${el.className || el.tagName} holds ${el.scrollHeight} px in ${el.clientHeight}`);
      }
    }
  }
  if (modal.getAttribute('role') !== 'dialog' || modal.getAttribute('aria-modal') !== 'true') problems.push('not role="dialog" aria-modal="true"');
  const title = document.getElementById(modal.getAttribute('aria-labelledby') || '');
  if (!title) problems.push('no title it is labelled by');
  else if (title.tagName !== 'H2' || getComputedStyle(title).fontSize !== '20px') problems.push(`title is ${title.tagName} at ${getComputedStyle(title).fontSize}`);
  if (!confirmation) {
    if (!box.querySelector(':scope > .modal-header')) problems.push('no .modal-header');
    const close = box.querySelector('.modal-header .modal-close');
    if (!close) problems.push('no close button in the header');
    else {
      const c = close.getBoundingClientRect();
      if (Math.round(c.width) !== 32 || Math.round(c.height) !== 32) problems.push(`close button is ${Math.round(c.width)}x${Math.round(c.height)}`);
      if (close.getAttribute('aria-label') !== 'Close') problems.push(`close button is named "${close.getAttribute('aria-label')}"`);
    }
  }
  const footerHeights = [...box.querySelectorAll('.modal-footer .btn')].filter(b => b.offsetParent).map(b => Math.round(b.getBoundingClientRect().height));
  if (new Set(footerHeights).size > 1) problems.push(`footer buttons differ in height: ${footerHeights.join(', ')}`);
  return problems;
}

test.describe('interface consistency', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  let cookies = [];
  let project;
  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext();
    await loginViaApi(context.request);
    project = await createProject(context.request, `Consistent ${Date.now()}`);
    await context.request.post(`/admin/projects/${project.id}/demo-data`, { data: { count: 400, timeScope: 7 } });
    cookies = (await context.storageState()).cookies;
    await context.close();
  });

  async function openDashboard(page) {
    await page.addInitScript(() => localStorage.setItem('mini-numbers-onboarding-dismissed', 'true'));
    await page.context().addCookies(cookies);
    await page.goto('/admin-panel');
    await page.locator('.project-menu__item', { hasText: project.name }).click();
    await expect(page.locator('#total-views')).not.toHaveText(/^(0|-|)$/, { timeout: 15_000 });
  }

  test('every dialog has an opener here', async ({ page }) => {
    await openDashboard(page);
    const ids = await page.$$eval('.modal', modals => modals.map(m => m.id));
    expect(ids.sort()).toEqual(Object.keys(DIALOGS).sort());
  });

  for (const id of Object.keys(DIALOGS)) {
    test(`${id} fits a laptop screen without scrolling and is built like the others`, async ({ page }) => {
      await openDashboard(page);
      await DIALOGS[id](page);
      await expect(page.locator(`#${id}`)).toHaveClass(/show/);
      // Content that arrives after opening (lists, the changelog) and the opening animation
      await page.waitForTimeout(700);
      const states = id === 'settings-modal'
        ? await page.$$eval('#settings-modal [data-settings-tab]', tabs => tabs.filter(t => t.offsetParent).map(t => t.id))
        : [null];
      const problems = [];
      const close = page.locator(`#${id} .modal-header .modal-close`);
      if (await close.count()) {
        const off = await close.evaluate(iconOffCentre);
        if (off === null) problems.push('close button is not one icon (a character such as × sits below the middle)');
        else if (off > 1) problems.push(`close icon is ${off.toFixed(1)} px off centre`);
      }
      for (const tab of states) {
        if (tab) { await page.click(`#${tab}`); await page.waitForTimeout(150); }
        const found = [
          ...await page.evaluate(dialogProblems, { id, longByNature: LONG_BY_NATURE.includes(id), confirmation: CONFIRMATIONS.includes(id) }),
          ...await targets(page, `#${id} .modal-content`),
          ...await shapes(page, `#${id} .modal-content`),
        ];
        problems.push(...found.map(p => (tab ? `${tab}: ${p}` : p)));
      }
      expect(problems).toEqual([]);
    });
  }

  test('a message shows on top of an open dialog, not behind it', async ({ page }) => {
    await openDashboard(page);
    await page.click('#open-settings-btn'); // the widest dialog: it reaches under the corner where messages appear
    await expect(page.locator('#settings-modal')).toHaveClass(/show/);
    await page.evaluate(() => Utils.toast.success('Saved while a dialog is open'));
    const toast = page.locator('.toast').last();
    await expect(toast).toBeVisible();
    await page.waitForTimeout(400); // its slide-in
    // What is drawn at the message's centre is the message itself, not the dialog or its backdrop
    const onTop = await toast.evaluate(el => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    });
    expect(onTop).toBe(true);
    // Its close button is an icon in the middle of its box, like a dialog's
    expect(await toast.locator('.toast__close').evaluate(iconOffCentre), 'close icon off centre (null: not an icon)').toBeLessThanOrEqual(1);
  });

  test('the dashboard\'s click areas are large enough and evenly padded, and controls of a kind match', async ({ page }) => {
    await openDashboard(page);
    await page.evaluate(() => document.querySelectorAll('.dashboard-section__header[aria-expanded="false"]').forEach(h => h.click()));
    await page.waitForTimeout(1500);
    // Every top-level part of the page that is not a dialog
    const roots = await page.$$eval('body > *', els => els
      .filter(e => !e.classList.contains('modal') && !['SCRIPT', 'STYLE', 'LINK'].includes(e.tagName))
      .map((e, i) => { e.dataset.uiRoot = String(i); return `[data-ui-root="${i}"]`; }));
    const problems = [];
    for (const root of roots) problems.push(...await targets(page, root), ...await shapes(page, root));
    const heights = await page.evaluate(() => {
      const heightsOf = elements => [...new Set(elements.filter(e => e.offsetParent && !e.closest('.modal')).map(e => Math.round(e.getBoundingClientRect().height)))];
      const header = document.querySelector('.dashboard-header');
      return {
        // the header sizes its own buttons to match the selects beside them
        small: heightsOf([...document.querySelectorAll('.btn.btn-sm')].filter(e => !header.contains(e))),
        toolbar: heightsOf([...header.querySelectorAll('.btn, .select, .theme-toggle')]),
      };
    });
    expect([...new Set(problems)]).toEqual([]);
    expect(heights.small, 'small buttons share one height').toHaveLength(1);
    expect(heights.toolbar, 'the header\'s controls share one height').toHaveLength(1);
  });

  test('the login and setup pages\' click areas are large enough and evenly padded', async ({ page }) => {
    await page.goto('/login');
    expect([...await targets(page, 'body'), ...await shapes(page, 'body')], 'login').toEqual([]);
    await page.goto(`${WIZARD}/`);
    await page.click('#btn-get-started');
    await page.locator('#advanced-settings summary').click();
    expect([...await targets(page, 'body'), ...await shapes(page, 'body')], 'setup').toEqual([]);
  });
});
