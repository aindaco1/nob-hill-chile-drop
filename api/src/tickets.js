import qrcode from 'qrcode-generator';
import { base64urlEncode } from '../../shared/dust-wave-platform/packages/worker-core/src/crypto.js';
import { RequestValidationError } from '../../shared/dust-wave-platform/packages/worker-core/src/request-validation.js';
import { resultMessage } from './result-email.js';

const encoder = new TextEncoder();
const pattern = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{43})$/;
const bytes = value => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
export function ticketsReady(env) { return /^[A-Za-z0-9_-]{43}$/.test(env.TICKET_SIGNING_KEY || ''); }
async function key(env) {
  if (!ticketsReady(env)) throw new RequestValidationError('Group passes are temporarily unavailable. Please try again later.', 'tickets_unavailable', 503);
  return crypto.subtle.importKey('raw', bytes(env.TICKET_SIGNING_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
function message(entryId, previewId) { return encoder.encode(`chile-drop:group-pass:v1:${previewId}:${entryId}`); }
export async function ticketCredential(env, entryId, previewId) {
  return `${entryId}.${base64urlEncode(new Uint8Array(await crypto.subtle.sign('HMAC', await key(env), message(entryId, previewId))))}`;
}
export function ticketUrl(env, credential, page = 'check-in') {
  const base = new URL(env.PUBLIC_SITE_URL);
  if (!['http:', 'https:'].includes(base.protocol)) throw new Error('Invalid site URL');
  return `${base.href.replace(/\/$/, '')}/${page}/#ticket=${credential}`;
}
export function ticketImage(url) {
  const qr = qrcode(0, 'M');
  qr.addData(url, 'Byte'); qr.make();
  return qr.createDataURL(5, 20);
}
export function cutoffLabel(timestamp) {
  return timestamp ? new Intl.DateTimeFormat('en-US', { timeZone: 'America/Denver', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(timestamp)) : '';
}
export async function ticketRecord(env, credential) {
  const match = typeof credential === 'string' && credential.match(pattern);
  if (!match) throw new RequestValidationError('This group QR code is invalid.', 'invalid_ticket', 404);
  const drawing = await env.DB.prepare('SELECT preview_id FROM drawing WHERE id=1 AND published_at IS NOT NULL').first();
  if (!drawing || !await crypto.subtle.verify('HMAC', await key(env), bytes(match[2]), message(match[1], drawing.preview_id))) {
    throw new RequestValidationError('This group QR code is invalid or unavailable.', 'invalid_ticket', 404);
  }
  const row = await env.DB.prepare(`SELECT e.id,e.name,e.email,e.group_size,r.status,a.admitted_at,a.actor
    FROM entries e JOIN group_results r ON r.entry_id=e.id LEFT JOIN admissions a ON a.entry_id=e.id
    WHERE e.id=? AND e.deleted_at IS NULL AND (e.verified_at IS NOT NULL OR r.waitlist_only=1)`).bind(match[1]).first();
  if (!row) throw new RequestValidationError('This group QR code is invalid or unavailable.', 'invalid_ticket', 404);
  return row;
}
export function publicTicket(row, door) {
  return { status: row.status, groupSize: row.group_size, checkedInAt: row.admitted_at || null,
    selectedCutoffAt: door.selected_cutoff_at || null, selectedCutoffLabel: cutoffLabel(door.selected_cutoff_at) };
}
export async function ownerPass(env, entryId) {
  const drawing = await env.DB.prepare('SELECT preview_id FROM drawing WHERE id=1 AND published_at IS NOT NULL').first();
  if (!drawing) return { pass: null };
  const credential = await ticketCredential(env, entryId, drawing.preview_id);
  const row = await ticketRecord(env, credential);
  const door = await env.DB.prepare('SELECT * FROM door_settings WHERE id=1').first();
  const scanUrl = ticketUrl(env, credential);
  return { pass: { ...publicTicket(row, door), url: ticketUrl(env, credential, 'pass'), qrDataUrl: ticketImage(scanUrl) } };
}

export async function resultEmail(env, entry) {
  const credential = await ticketCredential(env, entry.id, entry.preview_id);
  const url = ticketUrl(env, credential, 'pass');
  const qr = ticketImage(ticketUrl(env, credential));
  const selected = entry.status === 'selected';
  return { from: env.EMAIL_FROM, to: [entry.email],
    ...resultMessage(entry, url, cutoffLabel(entry.selected_cutoff_at)),
    attachments: [{ filename: selected ? 'hot-spot-admission-qr.gif' : 'hot-spot-waitlist-qr.gif', content: qr.split(',')[1], content_type: 'image/gif', content_id: 'group-qr' }] };
}
