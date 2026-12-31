import { mockTurnstile } from './turnstile-mock.js';
import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';
import { fixture } from '../../api/test/helpers.js';
import { applyTextScale, axeViolations } from '../../shared/dust-wave-platform/packages/test-core/src/rendering.js';

const scriptPath = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const tags = ['wcag2a','wcag2aa','wcag21aa'];
const api = 'https://nob-hill-chile-drop-api.jogo.workers.dev';
const owner = 'owner@example.test';
async function setup(page, holdList = null) {
  await mockTurnstile(page);
  const f = fixture(); f.env.SUPER_ADMIN_EMAILS = owner; f.env.ALLOWED_ORIGINS = 'http://127.0.0.1:4173';
  await page.route(`${api}/**`, async route => {
    const request = route.request(), url = new URL(request.url());
    const result = await f.request(url.pathname + url.search, { method: request.method(), token: request.headers().authorization?.slice(7), ...(request.postData() ? { body: request.postDataJSON() } : {}) });
    if (holdList && request.method() === 'GET' && url.pathname === '/api/admin/access') await holdList();
    await route.fulfill({ status: result.status, headers: Object.fromEntries(result.headers), body: typeof result.body === 'string' ? result.body : JSON.stringify(result.body) });
  });
  async function login(email) {
    await f.request('/api/admin/login', { method: 'POST', body: { email } });
    const token = await f.link('admin_link', email);
    await page.goto('about:blank');
    await page.goto(`./admin/#token=${token}`);
    await expect(page.locator('[data-admin-dashboard]')).toBeVisible();
  }
  return { f, login };
}

test('super admin manages access through shared confirmation controls; regular admins cannot see them', async ({ page }) => {
  const { f, login } = await setup(page);
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await login(owner);
    const panel = page.locator('[data-admin-access]');
    const roster = page.locator('[data-admin-access-list]');
    await expect(roster).toContainText(owner);
    await expect(panel.getByRole('button', { name: `Remove admin ${owner}`, exact: true })).toHaveCount(0);
    const initialMail = f.DB.prepare('SELECT COUNT(*) AS n FROM outbox').first().n;
    const added = 'new.organizer@example.test';
    await panel.getByLabel('New admin email').fill(`  ${added.toUpperCase()}  `);
    await panel.getByRole('button', { name: 'Add admin', exact: true }).focus(); await page.keyboard.press('Enter');
    await expect(roster).toContainText(added);
    await expect(panel.getByLabel('New admin email')).toBeFocused();
    expect(f.DB.prepare('SELECT active FROM admin_access WHERE email=?').bind(added).first().active).toBe(1);
    expect(f.DB.prepare('SELECT COUNT(*) AS n FROM outbox').first().n).toBe(initialMail);
    expect(await axeViolations(page, { scriptPath, tags, selector: '[data-admin-access]' })).toEqual([]);
    for (const [width,height] of [[1280,900],[375,667],[320,568]]) {
      await page.setViewportSize({ width,height }); await panel.scrollIntoViewIfNeeded();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await panel.screenshot({ path: test.info().outputPath(`access-${width}.png`) });
    }
    const remove = panel.getByRole('button', { name: `Remove admin ${added}`, exact: true });
    await remove.click();
    const dialog = page.getByRole('dialog', { name: 'Remove admin access?' });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape'); await expect(dialog).toBeHidden(); await expect(remove).toBeFocused();
    expect(f.DB.prepare('SELECT active FROM admin_access WHERE email=?').bind(added).first().active).toBe(1);
    await applyTextScale(page,200); await remove.click();
    expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    expect(await axeViolations(page, { scriptPath, tags, selector: '.dw-admin-dialog' })).toEqual([]);
    await page.screenshot({ path: test.info().outputPath('access-confirm-320-enlarged.png') });
    await dialog.getByRole('button', { name: 'Remove admin', exact: true }).click();
    await expect(roster).not.toContainText(added);
    expect(f.DB.prepare('SELECT active FROM admin_access WHERE email=?').bind(added).first().active).toBe(0);
    expect(f.DB.prepare('SELECT COUNT(*) AS n FROM outbox').first().n).toBe(initialMail);
    expect(f.calls.length).toBe(0);
    await page.getByRole('button',{name:'Sign out',exact:true}).click();
    await login(f.env.ADMIN_EMAILS);
    await expect(panel).toBeHidden(); await expect(roster).toBeEmpty();
    await expect(page.getByRole('button',{name:'Save registration settings',exact:true})).toBeVisible();
  } finally { f.close(); }
});

test('after publication the saved dashboard button takes guests to the chosen homepage section', async ({ page }) => {
  const { f, login } = await setup(page);
  try {
    await page.route('https://www.openstreetmap.org/**', route => route.fulfill({ body: 'Map' }));
    f.seedEntry();
    const token = await f.admin();
    await f.request('/api/admin/settings', { method:'PATCH', token, body:{registrationOpen:false} });
    const {body:{previewId}} = await f.request('/api/admin/draw/preview', { method:'POST', token, body:{} });
    await f.request('/api/admin/draw/commit', { method:'POST', token, body:{previewId} });
    await f.request('/api/admin/draw/publish', { method:'POST', token, body:{} });
    await login(owner);
    await page.emulateMedia({ reducedMotion:'reduce' });
    await expect(page.locator('#hero-cta-note')).toContainText('Hot Spot check-in');
    const choice = page.getByLabel('Homepage button', { exact:true });
    for (const [mode, label, target] of [['watch','Where to watch','watch'],['visit','Getting here','visit'],['arrival','Hot Spot check-in','arrival'],['auto','Hot Spot check-in','arrival']]) {
      await expect(page.locator('#registration-open')).toBeDisabled();
      await choice.selectOption(mode);
      await expect(page.locator('#hero-cta-note')).toContainText(label);
      await page.getByRole('button',{name:'Save homepage display'}).click();
      await expect(page.locator('[data-display-status]')).toHaveAttribute('data-kind','success');
      await page.goto('./');
      await expect(page.locator('[data-registration-status]')).toContainText(/check your email/i);
      const button = page.locator('[data-home-button]');
      await expect(button).toHaveAccessibleName(label);
      await button.click();
      await expect(page.locator('#'+target)).toBeInViewport();
      await expect(page.locator('[data-entry-form]')).toHaveCount(0);
      await page.goto('./admin/');
      await expect(choice).toHaveValue(mode);
    }
    for (const [width,height] of [[375,667],[320,568]]) {
      await page.setViewportSize({width,height});
      await applyTextScale(page,200);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  } finally { await page.unrouteAll({behavior:'wait'}); f.close(); }
});

test('a late admin roster response cannot restore access controls after sign-out', async ({ page }) => {
  let release, requested;
  const held = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { requested = resolve; });
  const { f, login } = await setup(page, () => { requested(); return held; });
  try {
    await login(owner); await started;
    await page.getByRole('button', { name:'Sign out', exact:true }).click();
    release();
    await expect(page.locator('[data-admin-login]')).toBeVisible();
    await expect(page.locator('[data-admin-access]')).toBeHidden();
    await expect(page.locator('[data-admin-access-list]')).toBeEmpty();
  } finally { release(); await page.unrouteAll({ behavior:'wait' }); f.close(); }
});

test('a super admin must save closure and confirm the current capacity before preparing once', async ({ page }) => {
  const { f, login } = await setup(page);
  const registration = page.getByLabel('Accept free group entries');
  const capacity = page.getByLabel('Hot Spot capacity');
  const save = page.getByRole('button', { name: 'Save registration settings' });
  const panel = page.getByRole('region', { name: 'Run the drawing' });
  const guidance = panel.getByRole('status');
  const confirm = panel.getByRole('checkbox', { name: /preparing locks/ });
  const prepare = panel.getByRole('button', { name: 'Prepare drawing' });
  const commit = panel.getByRole('button', { name: 'Commit reviewed result' });
  const publish = panel.getByRole('button', { name: /Publish results/ });
  const requests = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/api/admin/draw/')) requests.push(path);
  });
  try {
    f.seedEntry(4);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await login(owner);
    await expect(guidance).toContainText('Registration is open');
    await expect(confirm).toBeHidden();
    await expect(prepare).toBeDisabled();
    await capacity.fill('12');
    const link = guidance.getByRole('link');
    await link.focus();
    await page.keyboard.press('Enter');
    await expect(registration).toBeFocused();
    await page.keyboard.press('Space');
    await expect(guidance).toContainText('Save registration settings');
    await expect(prepare).toBeDisabled();
    await link.click();
    await expect(save).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(guidance).toContainText('Registration is closed');
    await expect(guidance).toContainText('12');
    await expect(prepare).toBeDisabled();
    await confirm.check();
    await expect(prepare).toBeEnabled();
    await capacity.fill('10');
    await expect(prepare).toBeDisabled();
    await expect(confirm).toBeHidden();
    await capacity.fill('12');
    await expect(confirm).not.toBeChecked();
    await expect(prepare).toBeDisabled();
    await confirm.focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('Tab');
    await expect(prepare).toBeFocused();
    expect(requests).toEqual([]);
    await page.keyboard.press('Enter');
    await expect(guidance).toContainText('4 guests');
    await expect(save).toBeDisabled();
    await expect(commit).toBeEnabled();
    await expect(publish).toBeDisabled();
    expect(requests).toEqual(['/api/admin/draw/preview']);
    expect(f.DB.prepare('SELECT capacity FROM draw_preview').first().capacity).toBe(12);
    expect(f.DB.prepare('SELECT 1 FROM drawing').first()).toBeNull();
    expect(f.calls).toHaveLength(0);
  } finally { await page.unrouteAll({ behavior: 'wait' }); f.close(); }
});

test('pending and failed registration saves keep preparation blocked, as does an empty verified list', async ({ page }) => {
  const { f, login } = await setup(page);
  const pending = Promise.withResolvers();
  const save = page.getByRole('button', { name: 'Save registration settings' });
  const prepare = page.getByRole('button', { name: 'Prepare drawing' });
  try {
    f.seedEntry(2, false);
    await login(f.env.ADMIN_EMAILS);
    await page.route(`${api}/api/admin/settings`, async route => {
      await pending.promise;
      await route.abort();
    }, { times: 1 });
    await page.getByLabel('Accept free group entries').uncheck();
    await save.click();
    await expect(save).toBeDisabled();
    await expect(prepare).toBeDisabled();
    pending.resolve();
    await expect(page.locator('[data-settings-status]')).toBeFocused();
    await expect(page.getByLabel('Accept free group entries')).not.toBeChecked();
    await expect(prepare).toBeDisabled();
    await save.click();
    await expect(page.locator('#draw-status')).toContainText('No verified groups');
    await expect(prepare).toBeDisabled();
    await expect(page.locator('[data-confirm-draw]')).toBeHidden();
  } finally { pending.resolve(); await page.unrouteAll({ behavior: 'wait' }); f.close(); }
});

test('organizers review unranked waitlist totals before committing and publishing separately', async ({ page }) => {
  const { f, login } = await setup(page);
  try {
    f.seedEntry(3);
    const extra = f.seedEntry(5, false);
    const token = await f.admin();
    await f.request('/api/admin/settings', { method: 'PATCH', token, body: { registrationOpen: false } });
    const { body } = await f.request('/api/admin/draw/preview', { method: 'POST', token, body: {} });
    await login(owner);
    const panel = page.getByRole('region', { name: 'Run the drawing' });
    const commit = panel.getByRole('button', { name: 'Commit reviewed result' });
    const publish = panel.getByRole('button', { name: /Publish results/ });
    await expect(commit).toBeEnabled();
    f.DB.prepare('INSERT INTO waitlist_additions VALUES (?,?,?)').bind(extra, body.previewId, f.now()).run();
    await commit.click();
    await expect(page.locator('[data-admin-status]')).toHaveAttribute('data-kind', 'error');
    await expect(publish).toBeDisabled();
    await page.reload();
    await expect(panel.getByRole('status')).toContainText('5 guests');
    await expect(panel.getByRole('status')).toContainText('without email verification');
    await commit.click();
    await expect(publish).toBeEnabled();
    const jobCount = () => f.DB.prepare("SELECT count(*) AS n FROM outbox WHERE kind IN ('winner','waitlist')").first().n;
    expect(jobCount()).toBe(0);
    await panel.getByRole('checkbox', { name: /I have reviewed/ }).check();
    await publish.click();
    await expect(panel.getByRole('status')).toContainText('Results published');
    expect(jobCount()).toBe(2);
    expect(f.calls).toHaveLength(0);
  } finally { await page.unrouteAll({ behavior: 'wait' }); f.close(); }
});
