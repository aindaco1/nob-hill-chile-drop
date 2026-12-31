import { turnstileActions, turnstileReady, verifyTurnstile } from './turnstile.js';
import { createDoor } from './door.js';
import { createShareCard } from './share-card.js';
import shareEvent from './generated/share-data.json' with { type: 'json' };
import { adminRole, adminIdentity, configuredAdmin, createAdminAccess } from './admin-access.js';
import { entryLinkEmail, staffLinkEmail } from './email-templates.js';
import { ticketsReady, ownerPass, ticketRecord, publicTicket } from './tickets.js';
import { normalizeEmail, randomToken, sha256Hex } from '../../shared/dust-wave-platform/packages/worker-core/src/crypto.js';
import { readJsonObject, RequestValidationError } from '../../shared/dust-wave-platform/packages/worker-core/src/request-validation.js';
import { prepareDrawing, drawingSummary } from './drawing.js';
import { mailReady, prepareMail, mailStatement, dispatchOutbox, queueWeeklyReport } from './mail.js';

const MINUTE = 60_000;
const ENTRY_LINK_MINUTES = 60;
const DAY = 86_400_000;
const CONSENT_VERSION = 'free-drawing-2026-11-04';
const MEDIA_CONSENT_VERSION = 'hot-spot-media-2026-11-04';
const ENTRY_FORM_VERSION = 'group-location-2026-11-04';
const MAX_GROUP_SIZE = 8;
const GENERIC = { ok: true, message: 'If this address can receive a link, check your email. Links may take a few minutes.' };
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const door = createDoor({ adminRole, configuredAdmin, normalizedEmail, rateLimit, bodyOf, audit, siteLink, requireMail });
const adminAccess = createAdminAccess({ bodyOf, normalizedEmail, audit });

function fail(message, status = 400, code = 'invalid_request') { throw new RequestValidationError(message, code, status); }
function settingsView(row, env) {
  return { registrationOpen: row.registration_open === 1 && mailReady(env), capacity: row.capacity, locked: Boolean(row.locked),
    revision: row.revision, heroMedia: row.hero_media || 'animation', heroCta: row.hero_cta || 'auto' };
}
async function settings(env) {
  return env.DB.prepare('SELECT *, EXISTS(SELECT 1 FROM draw_preview) AS locked FROM settings WHERE id=1').first();
}
function normalizedEmail(value) {
  if (typeof value !== 'string') fail('Enter a valid email address.');
  const email = normalizeEmail(value);
  if (email.length > 254 || !/^[^\s@<>\x00-\x1f]+@[^\s@<>\x00-\x1f]+\.[^\s@<>\x00-\x1f]+$/.test(email)) fail('Enter a valid email address.');
  return email;
}
function locationField(value, label) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 120 || /[\x00-\x1f\x7f]/.test(value)) fail(`Enter ${label} using 1–120 characters.`);
  return value.trim();
}
function entryFields(body) {
  if (body.entryFormVersion !== ENTRY_FORM_VERSION) fail('The entry form has changed. Refresh the page and try again.');
  if (typeof body.name !== 'string') fail('Enter your name.');
  const name = body.name.trim();
  if (!name || name.length > 120 || /[\x00-\x1f\x7f]/.test(name)) fail('Enter a name of up to 120 characters.');
  if (!Number.isInteger(body.groupSize) || body.groupSize < 1 || body.groupSize > MAX_GROUP_SIZE) fail('Group size must be a whole number from 1 to 8.');
  if (body.consent !== true) fail('Confirm the drawing rules and entry consent.');
  if (body.mediaConsent !== true || body.mediaConsentVersion !== MEDIA_CONSENT_VERSION) fail('Agree to the current Hot Spot recording consent. Refresh the page if needed.');
  return { name, groupSize: body.groupSize, city: locationField(body.city, 'your city'), stateProvince: locationField(body.stateProvince, 'your state/province'), country: locationField(body.country, 'your country') };
}
function allowedOrigin(request, env) {
  const origin = request.headers.get('origin');
  const allowlist = String(env.ALLOWED_ORIGINS || '').split(',').map(value => value.trim()).filter(value => {
    try { const url = new URL(value); return url.origin === value && ['https:', 'http:'].includes(url.protocol); } catch { return false; }
  });
  return origin && allowlist.includes(origin) ? origin : '';
}
function reply(request, env, payload, status = 200, contentType = 'application/json; charset=utf-8') {
  const headers = new Headers({
    'Content-Type': contentType, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow', Vary: 'Origin'
  });
  const origin = allowedOrigin(request, env);
  if (origin) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }
  if (contentType.startsWith('text/csv')) headers.set('Content-Disposition', 'attachment; filename="chile-drop-entries.csv"');
  return new Response(status === 204 ? null : contentType.startsWith('application/json') ? JSON.stringify(payload) : payload, { status, headers });
}
async function bodyOf(request) {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) fail('Use application/json.', 415);
  return readJsonObject(request, 8192);
}
async function rateLimit(env, key, maximum, interval, now) {
  const bucket = Math.floor(now / interval);
  const digest = await sha256Hex(`${env.OUTBOX_ENCRYPTION_KEY || ''}:${key}:${bucket}`);
  const row = await env.DB.prepare(`INSERT INTO rate_limits (key,count,expires_at) VALUES (?,1,?)
    ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count`).bind(digest, (bucket + 1) * interval).first();
  if (row.count > maximum) fail('Too many attempts. Please try again later.', 429, 'rate_limited');
}
async function authenticate(request, env, kind, now) {
  const value = request.headers.get('authorization') || '';
  if (!/^Bearer [A-Za-z0-9_-]{43}$/.test(value)) fail('Sign in using a fresh email link.', 401, 'unauthorized');
  const hash = await sha256Hex(value.slice(7));
  const token = await env.DB.prepare('SELECT subject FROM tokens WHERE hash=? AND kind=? AND expires_at>? AND consumed_at IS NULL')
    .bind(hash, kind, now).first();
  if (!token || (kind === 'admin_session' && !await adminRole(env, token.subject))) fail('Sign in using a fresh email link.', 401, 'unauthorized');
  return token.subject;
}
function audit(env, action, actor, now, detail = {}) {
  return env.DB.prepare('INSERT INTO audit (action,actor,created_at,detail) VALUES (?,?,?,?)').bind(action, actor, now, JSON.stringify(detail));
}
function requireMail(env) { if (!mailReady(env)) fail('Email service is not ready. Please try again later.', 503, 'email_unavailable'); }
function siteLink(env, page, token) {
  const base = new URL(env.PUBLIC_SITE_URL);
  if (!['https:', 'http:'].includes(base.protocol)) throw new Error('Invalid site URL');
  return `${base.href.replace(/\/$/, '')}/${page}/#token=${encodeURIComponent(token)}`;
}

async function sendEntryLink(env, entry, now) {
  const token = randomToken();
  const hash = await sha256Hex(token);
  const expires = now + ENTRY_LINK_MINUTES * MINUTE;
  const job = await prepareMail(env, { kind: 'entry_link', key: hash, recipientId: entry.id, to: entry.email,
    ...entryLinkEmail(siteLink(env, 'entry', token), ENTRY_LINK_MINUTES), now, expiresAt: expires });
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO tokens (hash,kind,subject,expires_at) SELECT ?,'entry_link',?,?
      WHERE EXISTS(SELECT 1 FROM entries WHERE id=? AND deleted_at IS NULL)`).bind(hash, entry.id, expires, entry.id),
    mailStatement(env, job, 'EXISTS(SELECT 1 FROM entries WHERE id=? AND deleted_at IS NULL)', [entry.id])
  ]);
}
async function register(request, env, now, body) {
  requireMail(env);
  const email = normalizedEmail(body.email);
  const fields = entryFields(body);
  if (!(await settings(env)).registration_open) fail('Drawing entries are closed.', 409, 'registration_closed');
  await rateLimit(env, `entry-email:${email}`, 3, 60 * MINUTE, now);
  // A public re-submission never changes a group's details. Only its verified owner can edit.
  await env.DB.prepare(`INSERT OR IGNORE INTO entries (id,email,name,group_size,consent_version,created_at,updated_at,media_consent_version,media_consent_at,city,state_province,country)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM settings WHERE id=1 AND registration_open=1)
    AND NOT EXISTS(SELECT 1 FROM draw_preview)`)
    .bind(crypto.randomUUID(), email, fields.name, fields.groupSize, CONSENT_VERSION, now, now, MEDIA_CONSENT_VERSION, now, fields.city, fields.stateProvince, fields.country).run();
  const entry = await env.DB.prepare('SELECT id,email FROM entries WHERE email=?').bind(email).first();
  if (entry) await sendEntryLink(env, entry, now);
  return GENERIC;
}
async function requestEntryLink(request, env, now) {
  requireMail(env);
  const email = normalizedEmail((await bodyOf(request)).email);
  await rateLimit(env, `entry-email:${email}`, 3, 60 * MINUTE, now);
  const entry = await env.DB.prepare('SELECT id,email FROM entries WHERE email=?').bind(email).first();
  if (entry) await sendEntryLink(env, entry, now);
  return GENERIC;
}
async function login(request, env, now, body) {
  requireMail(env);
  const email = normalizedEmail(body.email);
  await rateLimit(env, `admin-email:${email}`, 3, 60 * MINUTE, now);
  if (await adminRole(env, email)) {
    const token = randomToken();
    const hash = await sha256Hex(token);
    const expires = now + 15 * MINUTE;
    const job = await prepareMail(env, { kind: 'admin_link', key: hash, to: email,
      ...staffLinkEmail(siteLink(env, 'admin', token), 'organizer'), now, expiresAt: expires });
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tokens (hash,kind,subject,expires_at) SELECT ?,'admin_link',?,? WHERE ?=1 OR EXISTS(SELECT 1 FROM admin_access WHERE email=? AND active=1)").bind(hash, email, expires, Number(configuredAdmin(env, email)), email),
      mailStatement(env, job, "EXISTS(SELECT 1 FROM tokens WHERE hash=? AND kind='admin_link')", [hash])
    ]);
  }
  return GENERIC;
}
async function verify(request, env, now, role) {
  const token = (await bodyOf(request)).token;
  if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) fail('This link is invalid or expired.', 401, 'invalid_token');
  const hash = await sha256Hex(token);
  const source = await env.DB.prepare('SELECT subject FROM tokens WHERE hash=? AND kind=? AND consumed_at IS NULL AND expires_at>?')
    .bind(hash, `${role}_link`, now).first();
  if (!source || (role === 'admin' && !await adminRole(env, source.subject))) fail('This link is invalid or expired.', 401, 'invalid_token');
  const accessToken = randomToken();
  const sessionHash = await sha256Hex(accessToken);
  const sessionExpires = now + (role === 'admin' ? 2 * 60 * MINUTE : DAY);
  const eligible = role === 'entry' ? `AND EXISTS(SELECT 1 FROM entries WHERE id=tokens.subject AND
    (verified_at IS NOT NULL OR (EXISTS(SELECT 1 FROM settings WHERE registration_open=1) AND NOT EXISTS(SELECT 1 FROM draw_preview))))` : 'AND (?=1 OR EXISTS(SELECT 1 FROM admin_access WHERE email=tokens.subject AND active=1))';
  const statements = [env.DB.prepare(`UPDATE tokens SET consumed_at=?,consumed_by=? WHERE hash=? AND kind=?
    AND consumed_at IS NULL AND expires_at>? ${eligible}`).bind(now, sessionHash, hash, `${role}_link`, now, ...(role === 'admin' ? [Number(configuredAdmin(env, source.subject))] : []))];
  if (role === 'entry') statements.push(env.DB.prepare(`UPDATE entries SET verified_at=?,updated_at=? WHERE verified_at IS NULL
    AND id=(SELECT subject FROM tokens WHERE hash=? AND consumed_by=?)`).bind(now, now, hash, sessionHash));
  statements.push(env.DB.prepare(`INSERT INTO tokens (hash,kind,subject,expires_at)
    SELECT ?,?,subject,? FROM tokens WHERE hash=? AND consumed_by=?`)
    .bind(sessionHash, `${role}_session`, sessionExpires, hash, sessionHash));
  await env.DB.batch(statements);
  if (!await env.DB.prepare('SELECT hash FROM tokens WHERE hash=?').bind(sessionHash).first()) fail('This link was used, expired, or entry verification has closed.', 401, 'invalid_token');
  return { accessToken, expiresAt: new Date(sessionExpires).toISOString(), ...(role === 'entry' ? { entry: await entryStatus(env, source.subject) } : {}) };
}
async function entryStatus(env, id) {
  const entry = await env.DB.prepare(`SELECT e.*, CASE WHEN d.published_at IS NOT NULL THEN r.status ELSE NULL END AS result
    FROM entries e LEFT JOIN results r ON r.entry_id=e.id LEFT JOIN drawing d ON d.id=1 WHERE e.id=?`).bind(id).first();
  if (!entry) fail('Entry not found.', 404);
  const config = await settings(env);
  return { id: entry.id, name: entry.name, email: entry.email, groupSize: entry.group_size,
    city: entry.city, stateProvince: entry.state_province, country: entry.country,
    requiredEntryFormVersion: ENTRY_FORM_VERSION, maxGroupSize: MAX_GROUP_SIZE, requiredMediaConsentVersion: MEDIA_CONSENT_VERSION,
    verified: Boolean(entry.verified_at), status: entry.result || (entry.verified_at ? 'entered' : 'pending_verification'),
    canEdit: Boolean(config.registration_open && !config.locked), createdAt: new Date(entry.created_at).toISOString() };
}
async function updateEntry(request, env, id, now) {
  const fields = entryFields(await bodyOf(request));
  const result = await env.DB.prepare(`UPDATE entries SET name=?,group_size=?,updated_at=?,consent_version=?,media_consent_version=?,media_consent_at=?,city=?,state_province=?,country=? WHERE id=?
    AND verified_at IS NOT NULL AND EXISTS(SELECT 1 FROM settings WHERE registration_open=1)
    AND NOT EXISTS(SELECT 1 FROM draw_preview)`).bind(fields.name, fields.groupSize, now, CONSENT_VERSION, MEDIA_CONSENT_VERSION, now, fields.city, fields.stateProvince, fields.country, id).run();
  if (!result.meta.changes) fail('Changes are closed for this drawing.', 409, 'registration_closed');
  return { entry: await entryStatus(env, id) };
}
async function reviewDrawing(env, preview, includeResults = false) {
  const ranked = JSON.parse(preview.results_json);
  const additions = await env.DB.prepare(`SELECT w.entry_id AS entryId, e.group_size AS groupSize
    FROM waitlist_additions w JOIN entries e ON e.id=w.entry_id
    WHERE w.preview_id=? ORDER BY e.created_at,e.id`).bind(preview.preview_id).all();
  const summary = { previewId: preview.preview_id, ...drawingSummary(ranked, preview.capacity, additions.results) };
  if (!includeResults) return summary;
  const results = ranked.concat(additions.results.map(row => ({ ...row, rank: null, status: 'waitlisted' })));
  const members = await env.DB.prepare(`SELECT id,name,email FROM entries
    WHERE id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(results.map(entry => entry.entryId))).all();
  const byId = new Map(members.results.map(entry => [entry.id, entry]));
  return { ...summary, createdAt: new Date(preview.created_at).toISOString(),
    results: results.map(entry => ({ ...entry, name: byId.get(entry.entryId).name, email: byId.get(entry.entryId).email })) };
}
async function adminEntries(env, url) {
  const limit = Number(url.searchParams.get('limit') || 50);
  const offset = Number(url.searchParams.get('offset') || 0);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200 || !Number.isSafeInteger(offset) || offset < 0) fail('Invalid page.');
  const entries = await env.DB.prepare(`SELECT e.*,r.status AS result,r.rank FROM entries e LEFT JOIN group_results r ON r.entry_id=e.id
    ORDER BY e.created_at DESC,e.id LIMIT ? OFFSET ?`).bind(limit, offset).all();
  const counts = await env.DB.prepare(`SELECT COUNT(*) AS totalOrders, COALESCE(SUM(group_size),0) AS totalPeople,
    COALESCE(SUM(CASE WHEN verified_at IS NOT NULL THEN 1 ELSE 0 END),0) AS verifiedOrders,
    COALESCE(SUM(CASE WHEN verified_at IS NOT NULL THEN group_size ELSE 0 END),0) AS verifiedPeople FROM entries`).first();
  const preview = await env.DB.prepare('SELECT * FROM draw_preview WHERE id=1').first();
  const drawing = await env.DB.prepare('SELECT * FROM drawing WHERE id=1').first();
  const outbox = await env.DB.prepare('SELECT status,COUNT(*) AS count FROM outbox GROUP BY status').all();
  return { entries: entries.results.map(entry => ({ id: entry.id, name: entry.name, email: entry.email, groupSize: entry.group_size,
    city: entry.city, stateProvince: entry.state_province, country: entry.country,
    verified: Boolean(entry.verified_at), createdAt: new Date(entry.created_at).toISOString(), status: entry.result || (entry.verified_at ? 'entered' : 'pending_verification'), rank: entry.rank })),
    total: counts.totalOrders, counts, settings: settingsView(await settings(env), env),
    preview: preview ? await reviewDrawing(env, preview) : null,
    drawing: drawing ? { previewId: drawing.preview_id, committedAt: new Date(drawing.committed_at).toISOString(), publishedAt: drawing.published_at ? new Date(drawing.published_at).toISOString() : null } : null,
    outbox: Object.fromEntries(outbox.results.map(row => [row.status, row.count])) };
}
async function updateSettings(request, env, actor, now) {
  const body = await bodyOf(request);
  const current = await settings(env);
  if ('registrationOpen' in body && typeof body.registrationOpen !== 'boolean') fail('registrationOpen must be true or false.');
  if ('capacity' in body && (!Number.isInteger(body.capacity) || body.capacity < 1 || body.capacity > 2000)) fail('Capacity must be a whole number from 1 to 2,000.');
  if (!('registrationOpen' in body) && !('capacity' in body)) fail('No setting supplied.');
  if (body.registrationOpen) requireMail(env);
  const result = await env.DB.batch([
    env.DB.prepare(`UPDATE settings SET registration_open=?,capacity=?,revision=revision+1 WHERE id=1 AND NOT EXISTS(SELECT 1 FROM draw_preview)`)
      .bind(body.registrationOpen === undefined ? current.registration_open : Number(body.registrationOpen), body.capacity ?? current.capacity),
    audit(env, 'settings_requested', actor, now, { registrationOpen: body.registrationOpen, capacity: body.capacity })
  ]);
  if (!result[0].meta.changes) fail('A random drawing order is already prepared. Registration and capacity are locked.', 409, 'drawing_locked');
  return { settings: settingsView(await settings(env), env) };
}
async function updateDisplay(request, env, actor, now) {
  const body = await bodyOf(request);
  const keys = Object.keys(body);
  if (!keys.length || keys.some(key => !['heroMedia', 'heroCta'].includes(key))) fail('Choose a homepage display setting.');
  if ('heroMedia' in body && !['animation', 'channel26'].includes(body.heroMedia)) fail('Choose the chile animation or Channel 26 stream.');
  if ('heroCta' in body && !['auto', 'arrival', 'watch', 'visit'].includes(body.heroCta)) fail('Choose a homepage button.');
  // A partial save must preserve the other display choice, including from older clients.
  await env.DB.batch([
    env.DB.prepare('UPDATE settings SET hero_media=COALESCE(?,hero_media),hero_cta=COALESCE(?,hero_cta) WHERE id=1')
      .bind(body.heroMedia ?? null, body.heroCta ?? null),
    audit(env, 'display_updated', actor, now, body)
  ]);
  return { settings: settingsView(await settings(env), env) };
}
async function previewDrawing(env, actor, now) {
  const config = await settings(env);
  if (config.registration_open) fail('Close entries before preparing the drawing.', 409, 'registration_open');
  let preview = await env.DB.prepare('SELECT * FROM draw_preview WHERE id=1').first();
  if (!preview) {
    const entries = await env.DB.prepare('SELECT id,group_size FROM entries WHERE verified_at IS NOT NULL ORDER BY id').all();
    if (!entries.results.length) fail('No verified groups are eligible.', 409, 'no_entries');
    const results = prepareDrawing(entries.results, config.capacity);
    const previewId = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(`INSERT OR IGNORE INTO draw_preview (id,preview_id,revision,capacity,created_at,results_json)
        SELECT 1,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM settings WHERE registration_open=0 AND revision=?)`)
        .bind(previewId, config.revision, config.capacity, now, JSON.stringify(results), config.revision),
      audit(env, 'preview_requested', actor, now)
    ]);
    preview = await env.DB.prepare('SELECT * FROM draw_preview WHERE id=1').first();
    if (!preview) fail('Entries changed while preparing the drawing. Please try again.', 409, 'stale_preview');
  }
  return reviewDrawing(env, preview, true);
}
async function commitDrawing(request, env, actor, now) {
  const { previewId, waitlistOnlyOrders = 0 } = await bodyOf(request);
  if (typeof previewId !== 'string' || previewId.length > 100) fail('A valid previewId is required.');
  if (!Number.isSafeInteger(waitlistOnlyOrders) || waitlistOnlyOrders < 0) fail('Invalid waitlist count.');
  const existing = await env.DB.prepare('SELECT preview_id FROM drawing WHERE id=1').first();
  if (existing && existing.preview_id !== previewId) fail('This drawing is already committed.', 409, 'drawing_committed');
  await env.DB.batch([
    env.DB.prepare(`INSERT OR IGNORE INTO drawing (id,preview_id,capacity,committed_at)
      SELECT 1,p.preview_id,p.capacity,? FROM draw_preview p,settings s WHERE p.id=1 AND s.id=1
      AND p.preview_id=? AND p.revision=s.revision AND s.registration_open=0
      AND (SELECT COUNT(*) FROM waitlist_additions WHERE preview_id=p.preview_id)=?`).bind(now, previewId, waitlistOnlyOrders),
    env.DB.prepare(`INSERT OR IGNORE INTO results (entry_id,rank,status)
      SELECT json_extract(j.value,'$.entryId'),json_extract(j.value,'$.rank'),json_extract(j.value,'$.status')
      FROM draw_preview p,json_each(p.results_json) j,drawing d WHERE p.id=1 AND d.id=1 AND p.preview_id=d.preview_id AND d.preview_id=?`).bind(previewId),
    audit(env, 'draw_commit_requested', actor, now, { previewId, waitlistOnlyOrders })
  ]);
  const drawing = await env.DB.prepare('SELECT * FROM drawing WHERE id=1').first();
  if (!drawing || drawing.preview_id !== previewId) fail('Reload the organizer page and review the current drawing and waitlist totals before committing.', 409, 'stale_preview');
  return { ok: true, previewId, committedAt: new Date(drawing.committed_at).toISOString(), published: Boolean(drawing.published_at) };
}
async function publishDrawing(env, actor, now) {
  requireMail(env);
  if (!ticketsReady(env)) fail('Group pass delivery is not configured.', 503, 'tickets_unavailable');
  const drawing = await env.DB.prepare('SELECT * FROM drawing WHERE id=1').first();
  if (!drawing) fail('Commit a reviewed drawing before publishing.', 409, 'drawing_missing');
  if (drawing.published_at) return { ok: true, publishedAt: new Date(drawing.published_at).toISOString(), alreadyPublished: true };
  // Queue only immutable IDs in one transaction. Each group's private payload
  // is frozen by the dispatcher before any send, avoiding bulk HTTP-request CPU.
  const result = await env.DB.batch([
    env.DB.prepare(`INSERT OR IGNORE INTO outbox (id,kind,recipient_id,payload,created_at,next_attempt_at,expires_at)
      SELECT (CASE WHEN r.status='selected' THEN 'winner' ELSE 'waitlist' END)||':'||d.preview_id||':'||e.id,
        CASE WHEN r.status='selected' THEN 'winner' ELSE 'waitlist' END,e.id,'',?,?,?
      FROM drawing d,group_results r JOIN entries e ON e.id=r.entry_id
      WHERE d.id=1 AND d.published_at IS NULL AND e.deleted_at IS NULL`)
      .bind(now, now, now + 7 * DAY),
    env.DB.prepare('UPDATE drawing SET published_at=? WHERE id=1 AND published_at IS NULL').bind(now),
    audit(env, 'draw_publish_requested', actor, now)
  ]);
  const published = await env.DB.prepare('SELECT published_at FROM drawing WHERE id=1').first();
  return { ok: true, publishedAt: new Date(published.published_at).toISOString(), queuedResultEmails: result[0].meta.changes };
}
async function eraseEntry(env, id, actor, now) {
  if (!/^[0-9a-f-]{36}$/.test(id)) fail('Entry not found.', 404);
  const entry = await env.DB.prepare('SELECT id FROM entries WHERE id=?').bind(id).first();
  if (!entry) fail('Entry not found.', 404);
  const result = await env.DB.batch([
    env.DB.prepare('DELETE FROM tokens WHERE subject=?').bind(id),
    env.DB.prepare(`UPDATE outbox SET status=CASE WHEN status='sent' THEN status ELSE 'suppressed' END,
      payload='',lease_until=NULL,lease_token=NULL WHERE recipient_id=?`).bind(id),
    env.DB.prepare('DELETE FROM entries WHERE id=? AND NOT EXISTS(SELECT 1 FROM draw_preview)').bind(id),
    env.DB.prepare(`UPDATE entries SET name='Deleted entrant',email=?,deleted_at=?,city=NULL,state_province=NULL,country=NULL WHERE id=? AND deleted_at IS NULL
      AND EXISTS(SELECT 1 FROM draw_preview)`).bind(`${id}@deleted.invalid`, now, id),
    audit(env, 'privacy_erasure', actor, now, { entryId: id })
  ]);
  return { ok: true, action: result[2].meta.changes ? 'deleted' : 'anonymized' };
}
function csvCell(value) {
  const text = String(value ?? '');
  return `"${(/^[\s]*[=+@\-\t\r]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
}
async function exportEntries(env) {
  const rows = await env.DB.prepare(`SELECT e.id,e.name,e.email,e.group_size,e.city,e.state_province,e.country,e.created_at,e.verified_at,r.status,r.rank
    FROM entries e LEFT JOIN group_results r ON r.entry_id=e.id ORDER BY e.created_at,e.id`).all();
  const fields = ['id', 'name', 'email', 'group_size', 'city', 'state_province', 'country', 'created_at', 'verified_at', 'status', 'rank'];
  return [fields.join(','), ...rows.results.map(row => fields.map(key => csvCell(row[key])).join(','))].join('\r\n');
}

export function createWorker(dependencies = {}) {
  const deps = { now: Date.now, fetchTarget: globalThis.fetch, renderSharePng: async svg => (await import('./share-worker.js')).renderSharePng(svg), ...dependencies };
  const shareCard = createShareCard({ now: deps.now, renderPng: deps.renderSharePng });
  return {
    async fetch(request, env, context) {
      try {
        const url = new URL(request.url);
        const path = url.pathname.replace(/\/$/, '') || '/';
        const method = request.method;
        if (path === '/share/countdown.png') return shareCard(request, env);
        if (method === 'OPTIONS') {
          if (!allowedOrigin(request, env)) fail('Origin is not allowed.', 403, 'origin_forbidden');
          return reply(request, env, null, 204);
        }
        if (method === 'GET' && path === '/health') {
          await settings(env);
          return reply(request, env, { ok: true, emailConfigured: mailReady(env), ticketsConfigured: ticketsReady(env), turnstileConfigured: turnstileReady(env) });
        }
        if (method === 'GET' && path === '/api/config') {
          const row = await settings(env);
          const drawing = await env.DB.prepare('SELECT published_at FROM drawing WHERE id=1').first();
          return reply(request, env, { ...settingsView(row, env), freeEntry: true, priceCents: 0, maxGroupSize: MAX_GROUP_SIZE, entryFormVersion: ENTRY_FORM_VERSION,
            consentVersion: CONSENT_VERSION, mediaConsentVersion: MEDIA_CONSENT_VERSION, resultsPublished: Boolean(drawing?.published_at), results: null,
            turnstileSiteKey: turnstileReady(env) ? env.TURNSTILE_SITE_KEY : null,
            eventDate: '2026-12-31', dropTime: shareEvent.drop_at, timezone: shareEvent.timezone });
        }
        if (!allowedOrigin(request, env)) fail('Origin is not allowed.', 403, 'origin_forbidden');
        const now = deps.now();
        if (['POST', 'PATCH', 'DELETE'].includes(method) && (!path.startsWith('/api/door/') || path === '/api/door/login')) {
          const ip = request.headers.get('cf-connecting-ip') || 'unknown';
          await rateLimit(env, `${path === '/api/door/login' ? 'door-ip' : 'ip'}:${ip}`, 60, 15 * MINUTE, now);
        }
        let protectedBody;
        if (method === 'POST' && turnstileActions.has(path)) {
          protectedBody = await bodyOf(request);
          await verifyTurnstile(request, env, protectedBody.turnstileToken, turnstileActions.get(path), deps.fetchTarget);
        }
        let payload;
        let status = 200;
        if (path.startsWith('/api/door/')) payload = await door.handle(request, env, now, path, protectedBody);
        else if (method === 'POST' && path === '/api/pass') {
          const row = await ticketRecord(env, (await bodyOf(request)).ticket);
          payload = { pass: publicTicket(row, await door.config(env)) };
        }
        else if (path === '/api/entries/pass' && method === 'GET') payload = await ownerPass(env, await authenticate(request, env, 'entry_session', now));
        else if (method === 'POST' && path === '/api/entries') { payload = await register(request, env, now, protectedBody); status = 202; }
        else if (method === 'POST' && path === '/api/entries/link') { payload = await requestEntryLink(request, env, now); status = 202; }
        else if (method === 'POST' && path === '/api/entries/verify') payload = await verify(request, env, now, 'entry');
        else if (method === 'POST' && path === '/api/admin/login') { payload = await login(request, env, now, protectedBody); status = 202; }
        else if (method === 'POST' && path === '/api/admin/verify') payload = await verify(request, env, now, 'admin');
        else if (path === '/api/entries/status' && method === 'GET') payload = { entry: await entryStatus(env, await authenticate(request, env, 'entry_session', now)) };
        else if (path === '/api/entries' && method === 'PATCH') payload = await updateEntry(request, env, await authenticate(request, env, 'entry_session', now), now);
        else if (path.startsWith('/api/admin/')) {
          const actor = await authenticate(request, env, 'admin_session', now);
          if (method === 'GET' && path === '/api/admin/session') payload = await adminIdentity(env, actor);
          else if (method === 'GET' && path === '/api/admin/access') payload = await adminAccess.list(env, actor);
          else if (method === 'POST' && path === '/api/admin/access') payload = await adminAccess.update(request, env, actor, now);
          else if (method === 'GET' && path === '/api/admin/door') payload = await door.summary(env, now);
          else if (method === 'PATCH' && path === '/api/admin/door') payload = await door.updateSettings(request, env, actor, now);
          else if (method === 'POST' && path === '/api/admin/volunteers') payload = await door.updateStaff(request, env, actor, now);
          else if (method === 'GET' && path === '/api/admin/entries') payload = { ...await adminEntries(env, url), viewer: await adminIdentity(env, actor) };
          else if (method === 'GET' && path === '/api/admin/entries.csv') return reply(request, env, await exportEntries(env), 200, 'text/csv; charset=utf-8');
          else if (method === 'PATCH' && path === '/api/admin/settings') payload = await updateSettings(request, env, actor, now);
          else if (method === 'PATCH' && path === '/api/admin/display') payload = await updateDisplay(request, env, actor, now);
          else if (method === 'POST' && path === '/api/admin/draw/preview') { await bodyOf(request); payload = await previewDrawing(env, actor, now); }
          else if (method === 'POST' && path === '/api/admin/draw/commit') payload = await commitDrawing(request, env, actor, now);
          else if (method === 'POST' && path === '/api/admin/draw/publish') { await bodyOf(request); payload = await publishDrawing(env, actor, now); }
          else if (method === 'DELETE' && path.startsWith('/api/admin/entries/')) payload = await eraseEntry(env, path.slice('/api/admin/entries/'.length), actor, now);
          else fail('Not found.', 404, 'not_found');
        } else fail('Not found.', 404, 'not_found');
        // Keep publication's atomic ID-only queue separate from delivery work.
        // The cron dispatches results; entry/login links get a prompt first attempt.
        if (method === 'POST' && ['/api/entries', '/api/entries/link', '/api/admin/login', '/api/door/login'].includes(path)) {
          context?.waitUntil(dispatchOutbox(env, deps));
        }
        return reply(request, env, payload, status);
      } catch (error) {
        const known = error instanceof RequestValidationError;
        return reply(request, env, { error: known ? error.message : 'The service could not complete this request. Please try again.', code: known ? error.code : 'service_error' }, known ? error.status : 503);
      }
    },
    async scheduled(event, env, context) {
      const operation = (async () => {
        const now = deps.now();
        if (event.cron === '0 16 * * MON') await queueWeeklyReport(env, event.scheduledTime || now);
        await dispatchOutbox(env, deps);
        await env.DB.batch([
          env.DB.prepare('DELETE FROM rate_limits WHERE expires_at<?').bind(now - DAY),
          env.DB.prepare('DELETE FROM tokens WHERE expires_at<?').bind(now - DAY),
          env.DB.prepare('DELETE FROM door_tokens WHERE expires_at<?').bind(now - DAY)
        ]);
      })();
      context?.waitUntil(operation);
      return operation;
    }
  };
}
export default createWorker();
