import { mockTurnstile } from './turnstile-mock.js';
import { test, expect } from '@playwright/test';
import { fixture } from '../../api/test/helpers.js';
import { ticketCredential, ticketUrl, ticketImage } from '../../api/src/tickets.js';
import { dispatchOutbox } from '../../api/src/mail.js';
import { applyTextScale } from '../../shared/dust-wave-platform/packages/test-core/src/rendering.js';

const api = 'https://nob-hill-chile-drop-api.jogo.workers.dev';
async function setup(page, groupSize = 4) {
  const base = test.info().project.use.baseURL.replace(/\/$/, '');
  await mockTurnstile(page);
  const f = fixture(); f.env.ALLOWED_ORIGINS = 'http://127.0.0.1:4173'; f.env.PUBLIC_SITE_URL = base;
  const admin = await f.admin();
  f.seedEntry(groupSize, true, 'Alex Example'); f.seedEntry(groupSize, true, 'Sam Example');
  await f.request('/api/admin/settings', { method: 'PATCH', token: admin, body: { registrationOpen: false, capacity: groupSize } });
  const preview = await f.request('/api/admin/draw/preview', { method: 'POST', token: admin, body: {} });
  await f.request('/api/admin/draw/commit', { method: 'POST', token: admin, body: { previewId: preview.body.previewId } });
  await f.request('/api/admin/draw/publish', { method: 'POST', token: admin, body: {} });
  await dispatchOutbox(f.env, f.dependencies);
  const rows = f.DB.prepare('SELECT e.*,r.status FROM entries e JOIN results r ON r.entry_id=e.id').all().results;
  const selected = rows.find(row => row.status === 'selected'); const waitlisted = rows.find(row => row.status === 'waitlisted');
  const selectedCode = await ticketCredential(f.env, selected.id, preview.body.previewId);
  const waitlistCode = await ticketCredential(f.env, waitlisted.id, preview.body.previewId);
  let abortCheckIn = false;
  await page.route(`${api}/**`, async route => {
    const request = route.request(); const url = new URL(request.url());
    const result = await f.request(url.pathname + url.search, { method: request.method(), token: request.headers().authorization?.slice(7),
      ...(request.postData() ? { body: request.postDataJSON() } : {}) });
    if (abortCheckIn && url.pathname === '/api/door/check-in') { abortCheckIn = false; return route.abort('failed'); }
    return route.fulfill({ status: result.status, headers: Object.fromEntries(result.headers), body: typeof result.body === 'string' ? result.body : JSON.stringify(result.body) });
  });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  async function settings(cutoff = null) {
    const state = (await f.request('/api/admin/door', { token: admin })).body;
    return f.request('/api/admin/door', { method: 'PATCH', token: admin, body: { admissionOpen: true, selectedCutoffAt: cutoff, revision: state.revision } });
  }
  async function openEntry(row) {
    await f.request('/api/entries/link', { method: 'POST', body: { email: row.email } });
    const token = await f.link('entry_link', row.email);
    await page.goto(`${base}/entry/#token=${token}`);
    await expect(page.locator('[data-entry-signout]')).toBeVisible();
    expect(new URL(page.url()).hash).toBe('');
  }
  async function login() {
    await f.request('/api/admin/volunteers', { method: 'POST', token: admin, body: { email: 'door@example.test', active: true } });
    await page.goto(`${base}/check-in/`);
    await page.locator('[data-door-login] [name=email]').fill('door@example.test');
    await page.locator('[data-door-login] button[type=submit]').click();
    await expect(page.locator('[data-door-status]')).toContainText('a sign-in link will arrive');
    const token = await f.link('door_link', 'door@example.test');
    await page.goto('about:blank'); await page.goto(`${base}/check-in/#token=${token}`);
    await expect(page.locator('[data-door-workspace]')).toBeVisible();
    expect(new URL(page.url()).hash).toBe('');
  }
  async function scan(code, siteBase = f.env.PUBLIC_SITE_URL) {
    await page.evaluate(data => {
      navigator.mediaDevices.getUserMedia = async () => {
        const image = new Image(); image.src = data; await image.decode();
        const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 480;
        const context = canvas.getContext('2d'); context.fillStyle = 'white'; context.fillRect(0, 0, 640, 480);
        context.drawImage(image, (640-image.naturalWidth)/2, (480-image.naturalHeight)/2);
        const stream = canvas.captureStream(10); window.__cameraStream = stream; return stream;
      };
    }, ticketImage(ticketUrl({ ...f.env, PUBLIC_SITE_URL: siteBase }, code)));
    await page.locator('[data-camera-start]').click();
    await expect(page.locator('[data-door-ticket]')).toBeVisible();
    await expect(page.locator('[data-ticket-heading]')).toBeFocused();
    await expect(page.locator('[data-ticket-badge]')).toBeInViewport({ ratio: 1 });
  }
  return { base, f, admin, selected, waitlisted, selectedCode, waitlistCode, settings, openEntry, login, scan, errors, dropResponse: () => { abortCheckIn = true; } };
}

test('emailed QR image decodes to the protected scanner; guest pass cannot self-check in', async ({ page }) => {
  const s = await setup(page);
  try {
    await page.goto(ticketUrl(s.f.env, s.waitlistCode, 'pass'));
    await expect(page.locator('[data-pass-heading]')).toContainText('Hot Spot waitlist');
    await expect(page.locator('[data-pass-intro]')).toContainText('doesn’t guarantee admission');
    await expect(page.locator('[data-pass-image]')).toBeVisible();
    const email = [...s.f.messages.values()].map(row => row.payload).find(row => row.to.includes(s.waitlisted.email));
    const decoded = await page.evaluate(async ({ data, moduleUrl }) => {
      const { default: decode } = await import(moduleUrl);
      const image = new Image(); image.src = `data:image/gif;base64,${data}`; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d'); context.drawImage(image,0,0); const frame = context.getImageData(0,0,canvas.width,canvas.height);
      return decode(frame.data, frame.width, frame.height)?.data;
    }, { data: email.attachments[0].content, moduleUrl: `${s.base}/assets/js/qr-reader.js` });
    expect(decoded).toBe(ticketUrl(s.f.env, s.waitlistCode));
    await page.reload(); await expect(page.locator('[data-pass-heading]')).toContainText('Hot Spot waitlist');
    await page.goto('about:blank'); await page.goto(`${s.base}/pass/#ticket=invalid`);
    await expect(page.locator('[data-pass-card]')).toBeHidden();
    await expect(page.locator('[data-pass-status]')).toContainText('Open the group QR link');
    await page.goto(decoded);
    await expect(page.locator('[data-door-login]')).toBeVisible();
    await expect(page.locator('[data-door-workspace]')).toBeHidden();
    expect(s.f.DB.prepare('SELECT COUNT(*) AS n FROM admissions').first().n).toBe(0);
    expect(s.errors).toEqual([]);
  } finally { s.f.close(); }
});

for (const size of [1, 2, 8]) {
  test(`passes for ${size} adapt to a new cutoff without changing the QR`, async ({ page }) => {
    const s = await setup(page, size);
    try {
      for (const code of [s.selectedCode, s.waitlistCode]) {
        const selected = code === s.selectedCode;
        await s.settings(null);
        await page.goto(ticketUrl(s.f.env, code, 'pass'));
        await expect(page.locator('[data-pass-group]')).toContainText(selected ? 'Free admission' : 'Waitlist only');
        await expect(page.locator('[data-pass-group]')).toContainText(size === 1 ? '1 person' : `${size} people`);
        await expect(page.locator('[data-pass-public]')).toBeVisible({ visible: !selected });
        await expect(page.locator('[data-pass-share]')).toBeVisible({ visible: size > 1 });
        const content = await page.locator('[data-pass-card]').innerText();
        if (size === 1) expect(content).not.toMatch(/your group|together|wristbands/i);
        else expect(content).toMatch(/together/);
        if (size === 2) expect(content).toMatch(/both of you/i);
        const qr = await page.locator('[data-pass-image]').getAttribute('src');
        expect(qr === ticketImage(ticketUrl(s.f.env, code))).toBe(true);
        await expect(page.locator('[data-pass-cutoff]')).toContainText('haven’t set');
        await s.settings(Date.parse('2027-01-01T05:45:00Z'));
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await expect(page.locator('[data-pass-cutoff]')).toContainText(`${selected ? 'before' : 'after'} 10:45 p.m. Mountain Time on December 31`);
        expect(await page.locator('[data-pass-save]').getAttribute('href') === qr).toBe(true);
        expect(new URL(page.url()).hash).toBe('');
        expect(await page.locator('.pass-guide a').getAttribute('href')).toBe(new URL(s.base + '/hot-spot-rules/').pathname);
      }
      expect(s.errors).toEqual([]);
    } finally { s.f.close(); }
  });
}

for (const [outcome, size] of [['selected', 1], ['waitlisted', 2], ['selected', 8]]) {
  test(`private ${outcome} entry for ${size} opens its own pass and refreshes the cutoff`, async ({ page }) => {
    const s = await setup(page, size);
    try {
      const selected = outcome === 'selected';
      const code = selected ? s.selectedCode : s.waitlistCode;
      await s.openEntry(s[outcome]);
      await expect(page.locator('[data-pass-group]')).toContainText(size === 1 ? '1 person' : `${size} people`);
      await expect(page.locator('[data-edit-entry], [data-entry-link], [data-entry-result]').filter({ visible: true })).toHaveCount(0);
      await expect(page.locator('[data-pass-public]')).toBeVisible({ visible: !selected });
      if (size === 1) expect(await page.locator('.entry-page').innerText()).not.toMatch(/group|together|wristbands/i);
      if (size === 2) await expect(page.locator('[data-pass-intro]')).toContainText('both of you');
      expect(await page.locator('[data-pass-image]').getAttribute('src') === ticketImage(ticketUrl(s.f.env, code))).toBe(true);
      await expect(page.locator('[data-pass-cutoff]')).toContainText('haven’t set');
      const rules = page.locator('.pass-guide a');
      await expect(rules).toBeVisible();
      await page.locator('.pass-guide summary').press('Enter');
      await expect(rules).toBeHidden();
      await s.settings(Date.parse('2027-01-01T05:45:00Z'));
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await expect(page.locator('[data-pass-cutoff]')).toContainText(`${selected ? 'before' : 'after'} 10:45 p.m. Mountain Time on December 31`);
      await expect(rules).toBeHidden();
      const link = page.locator('[data-owner-pass-link]');
      expect(await link.getAttribute('href') === ticketUrl(s.f.env, code, 'pass')).toBe(true);
      await link.click();
      await expect(page.locator('[data-pass-save]')).toBeVisible();
      await page.locator('[data-pass-manage]').click();
      await expect(page.locator('[data-pass-card]')).toBeVisible();
      await page.locator('[data-entry-signout]').click();
      await expect(page.locator('[data-entry-link]')).toBeVisible();
      await expect(page.locator('[data-pass-card]')).toBeHidden();
      expect(s.errors).toEqual([]);
    } finally { s.f.close(); }
  });
}

test('entry result survives a failed pass request and clears on session expiry', async ({ page }) => {
  const s = await setup(page);
  try {
    await page.route(`${api}/api/entries/pass`, route => route.abort(), { times: 1 });
    await s.openEntry(s.waitlisted);
    await expect(page.locator('[data-page-status]')).toHaveAttribute('data-kind', 'error');
    await expect(page.locator('[data-entry-result]')).toContainText('waitlist');
    await expect(page.locator('[data-pass-card]')).toBeHidden();
    await page.reload();
    await expect(page.locator('[data-pass-card]')).toBeVisible();
    await expect(page.locator('[data-entry-result]')).toBeHidden();
    s.f.advance(25 * 60 * 60 * 1000);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.locator('[data-entry-link]')).toBeVisible();
    await expect(page.locator('[data-pass-card]')).toBeHidden();
    expect(s.errors).toEqual([]);
  } finally { s.f.close(); }
});

test('volunteer verifies contact details, explicitly checks in the whole group and sees duplicate scans', async ({ page }) => {
  const s = await setup(page);
  try {
    await s.settings(); await s.login(); await s.scan(s.selectedCode);
    await expect(page.locator('[data-ticket-name]')).toHaveText(s.selected.name);
    await expect(page.locator('[data-ticket-email]')).toHaveText(s.selected.email);
    await expect(page.locator('[data-ticket-size]')).toHaveText('4');
    expect(s.f.DB.prepare('SELECT COUNT(*) AS n FROM admissions').first().n).toBe(0);
    await page.locator('[data-check-in-button]').click();
    expect(s.f.DB.prepare('SELECT COUNT(*) AS n FROM admissions').first().n).toBe(0);
    await page.locator('[name=wholeGroupPresent]').check(); await page.locator('[name=spaceConfirmed]').check();
    await page.locator('[data-check-in-button]').click();
    await expect(page.locator('[data-door-status]')).toContainText('Checked in 4 people');
    await expect(page.locator('[data-door-confirm]')).toBeHidden();
    await s.scan(s.selectedCode); await expect(page.locator('[data-ticket-badge]')).toHaveText('Already checked in');
    expect((await s.f.request('/api/admin/door', { token: s.admin })).body.counts.people).toBe(4);
    expect(s.errors).toEqual([]);
  } finally { s.f.close(); }
});

test('scanner accepts a previously issued GitHub QR but rejects unrelated hosts and project paths', async ({ page }) => {
  const s = await setup(page);
  try {
    await s.settings(); await s.login();
    await s.scan(s.selectedCode, 'https://aindaco1.github.io/nob-hill-chile-drop');
    await expect(page.locator('[data-ticket-name]')).toHaveText(s.selected.name);
    expect(s.f.DB.prepare('SELECT COUNT(*) AS n FROM admissions').first().n).toBe(0);
    const parsed = await page.evaluate(async ({ code, moduleUrl }) => {
      const { ticketCode } = await import(moduleUrl);
      return [
        `https://aindaco1.github.io/nob-hill-chile-drop/pass/#ticket=${code}`,
        `https://aindaco1.github.io/another-project/check-in/#ticket=${code}`,
        `https://aindaco1.github.io.evil.test/nob-hill-chile-drop/check-in/#ticket=${code}`,
        `http://aindaco1.github.io/nob-hill-chile-drop/check-in/#ticket=${code}`,
        `https://aindaco1.github.io/nob-hill-chile-drop/admin/#ticket=${code}`
      ].map(ticketCode);
    }, { code: s.selectedCode, moduleUrl: `${s.base}/assets/js/ticket-code.js` });
    expect(parsed).toEqual([s.selectedCode, '', '', '', '']);
    expect(s.errors).toEqual([]);
  } finally { s.f.close(); }
});

test('waitlist check-in stays closed until cutoff and recovers safely after a lost success response', async ({ page }) => {
  const s = await setup(page);
  try {
    await s.settings(s.f.now()+60_000); await s.login(); await s.scan(s.waitlistCode);
    await expect(page.locator('[data-door-confirm]')).toBeHidden();
    s.f.advance(60_000); await s.scan(s.waitlistCode);
    await expect(page.locator('[data-door-confirm]')).toBeVisible();
    await page.locator('[name=wholeGroupPresent]').check(); await page.locator('[name=spaceConfirmed]').check();
    s.dropResponse(); await page.locator('[data-check-in-button]').click();
    await expect(page.locator('[data-door-status]')).toContainText('Scan again to confirm the saved status');
    await expect(page.locator('[data-door-ticket]')).toBeHidden();
    await s.scan(s.waitlistCode); await expect(page.locator('[data-ticket-badge]')).toHaveText('Already checked in');
    expect((await s.f.request('/api/admin/door', { token: s.admin })).body.counts.people).toBe(4);
    await page.goto(ticketUrl(s.f.env, s.waitlistCode, 'pass'));
    await expect(page.locator('[data-pass-group]')).toContainText('Checked in');
    await expect(page.locator('[data-pass-bands]')).toContainText('wristbands');
    await expect(page.locator('[data-pass-cutoff]')).toBeHidden();
    await expect(page.locator('[data-pass-public]')).toBeHidden();
    await s.openEntry(s.waitlisted);
    await expect(page.locator('[data-pass-group]')).toContainText('Checked in');
    await expect(page.locator('[data-pass-bands]')).toContainText('wristbands');
    await expect(page.locator('[data-pass-arrival]')).toBeHidden();
    await expect(page.locator('[data-pass-instructions]')).toBeHidden();
    expect(s.errors).toEqual([]);
  } finally { s.f.close(); }
});

for (const reducedMotion of ['no-preference', 'reduce']) {
  test(`camera scan reveals the result card and stops without admitting (${reducedMotion})`, async ({ page }) => {
    const s = await setup(page);
    try {
      await page.setViewportSize({ width: 375, height: 667 });
      await page.emulateMedia({ reducedMotion });
      await s.settings(); await s.login();
      await expect(page.locator('[data-door-lookup]')).toHaveCount(0);
      await s.scan(s.selectedCode);
      await expect(page.locator('[data-ticket-name]')).toHaveText(s.selected.name);
      await expect(page.locator('[data-camera]')).toBeHidden();
      expect(await page.evaluate(() => window.__cameraStream.getTracks().every(track => track.readyState === 'ended'))).toBe(true);
      await expect.poll(async () => (await page.locator('[data-door-ticket]').boundingBox()).y).toBeCloseTo(16, 0);
      expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
      expect(s.f.DB.prepare('SELECT COUNT(*) AS n FROM admissions').first().n).toBe(0);
      expect(s.errors).toEqual([]);
    } finally { s.f.close(); }
  });
}

test('camera permission failure allows another scan without admitting a group', async ({ page }) => {
  const s = await setup(page);
  try {
    await s.settings(); await s.login();
    await page.evaluate(() => {
      navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Denied', 'NotAllowedError'); };
    });
    await page.locator('[data-camera-start]').click();
    await expect(page.locator('[data-door-status]')).toContainText('Allow camera access and try scanning again');
    await expect(page.locator('[data-camera-start]')).toBeEnabled();
    await expect(page.locator('[data-door-ticket]')).toBeHidden();
    await s.scan(s.selectedCode);
    expect(s.f.DB.prepare('SELECT COUNT(*) AS n FROM admissions').first().n).toBe(0);
    expect(s.errors).toEqual([]);
  } finally { s.f.close(); }
});

test('guest and volunteer pages fit small phones, enlarged text and keyboard controls', async ({ page }) => {
  const s = await setup(page);
  try {
    await s.settings(s.f.now()); await s.login();
    for (const size of [{width:320,height:568},{width:375,height:667},{width:1280,height:900}]) {
      await page.setViewportSize(size); await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(`${s.base}/check-in/`);
      if (size.width === 375) await applyTextScale(page, 200);
      await s.scan(s.waitlistCode);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(await page.locator('.door-ticket,.ticket-details dd').evaluateAll(elements => elements.every(element => element.getBoundingClientRect().right <= innerWidth+1))).toBe(true);
      await page.locator('[name=wholeGroupPresent]').focus(); await page.keyboard.press('Space'); await page.keyboard.press('Tab');
      await expect(page.locator('[name=spaceConfirmed]')).toBeFocused();
      await page.goto(ticketUrl(s.f.env,s.waitlistCode,'pass'));
      await expect(page.locator('[data-pass-image]')).toBeVisible();
      if (size.width === 375) await applyTextScale(page, 200);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    expect(s.errors).toEqual([]);
  } finally { s.f.close(); }
});

test('organizer controls cutoff in Mountain Time, volunteer access and an initial-admission counter', async ({ page }) => {
  const s = await setup(page);
  try {
    await page.goto(`${s.base}/admin/`);
    await page.evaluate(token => sessionStorage.setItem('chile-drop-admin-session',token),s.admin);
    await page.reload();
    await expect(page.locator('[data-admission-counts]')).toContainText('People initially admitted');
    await page.locator('[data-door-settings] [name=selectedCutoff]').fill('2026-12-31T23:15');
    await page.locator('[data-door-settings] [name=admissionOpen]').check();
    await page.locator('[data-door-settings] button[type=submit]').click();
    await expect(page.locator('[data-door-admin-status]')).toContainText('Door settings saved');
    expect(s.f.DB.prepare('SELECT selected_cutoff_at FROM door_settings').first().selected_cutoff_at).toBe(Date.parse('2027-01-01T06:15:00Z'));
    await page.locator('[data-volunteer-access] [name=email]').fill('volunteer@example.test');
    await page.locator('[data-volunteer-access] button').click();
    await expect(page.locator('[data-volunteers]')).toContainText('volunteer@example.test');
    for (const width of [320,375]) {
      await page.setViewportSize({width,height:667}); await page.reload();
      await expect(page.locator('[data-volunteers]')).toContainText('volunteer@example.test');
      if (width === 375) await applyTextScale(page,200);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await page.getByRole('button', {name:'Remove volunteer access for volunteer@example.test'}).click();
    await expect(page.locator('[data-volunteers]')).not.toContainText('volunteer@example.test');
    expect(s.errors).toEqual([]);
  } finally { s.f.close(); }
});

test.describe('New Year door settings', () => {
  test.use({ timezoneId: 'Asia/Tokyo', reducedMotion: 'reduce' });
  test('shows the saved Albuquerque cutoff and rejects dates outside the event', async ({ page }) => {
    const s = await setup(page);
    try {
      await page.goto(`${s.base}/admin/`);
      await page.evaluate(token => sessionStorage.setItem('chile-drop-admin-session',token),s.admin);
      await page.reload();
      const field = page.locator('#selected-cutoff');
      const current = page.locator('[data-cutoff-summary]');
      const save = page.locator('[data-door-settings] button[type=submit]');
      await expect(current).toContainText('No cutoff');
      for (const value of ['2026-12-30T23:59','2027-01-02T00:00']) {
        await field.fill(value);
        expect(await field.evaluate(input => input.checkValidity())).toBe(false);
        await save.click();
        await expect(field).toBeFocused();
      }
      for (const [value, display, time] of [
        ['2026-12-31T23:59', /Dec 31, 2026.*11:59 PM MST/, '2027-01-01T06:59Z'],
        ['2027-01-01T00:00', /Jan 1, 2027.*12:00 AM MST/, '2027-01-01T07:00Z'],
        ['', /No cutoff/, null],
      ]) {
        await field.fill(value);
        await save.click();
        await expect(current).toContainText(display);
        await expect(field).toHaveValue(value);
        expect(s.f.DB.prepare('SELECT selected_cutoff_at FROM door_settings').first().selected_cutoff_at).toBe(time ? Date.parse(time) : null);
      }
      expect(s.errors).toEqual([]);
    } finally { s.f.close(); }
  });
});
