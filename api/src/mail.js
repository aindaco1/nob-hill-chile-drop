import { resultEmail } from './tickets.js';
import { emailDocument, paragraph, action, detailsTable } from './email-templates.js';
import { base64urlEncode, randomToken } from '../../shared/dust-wave-platform/packages/worker-core/src/crypto.js';
import { prepareResendEmail } from '../../shared/dust-wave-platform/packages/worker-core/src/email.js';
import { createOutboxJobId, outboxRetryDelayMs } from '../../shared/dust-wave-platform/packages/worker-core/src/outbox.js';
import { classifyResendFailure } from '../../shared/dust-wave-platform/packages/worker-core/src/resend.js';
import { readBoundedJson } from '../../shared/dust-wave-platform/packages/worker-core/src/response-body.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const HOUR = 3_600_000;
const SAFE_ERROR_NAMES = new Set(['Error', 'TypeError', 'SyntaxError', 'AbortError', 'TimeoutError', 'OperationError', 'DataError', 'InvalidCharacterError', 'NotSupportedError']);

function decode(value) {
  return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
}

export function mailReady(env) {
  return Boolean(env.RESEND_API_KEY && env.EMAIL_FROM && /^[A-Za-z0-9_-]{43}$/.test(env.OUTBOX_ENCRYPTION_KEY || ''));
}

async function encryptionKey(env) {
  if (!mailReady(env)) throw new Error('Email is not configured');
  const bytes = decode(env.OUTBOX_ENCRYPTION_KEY);
  if (bytes.byteLength !== 32) throw new Error('Invalid encryption key');
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function encodePayload(env, payload, id) {
  const key = await encryptionKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(id) }, key, encoder.encode(JSON.stringify(payload)));
  return `${base64urlEncode(iv)}.${base64urlEncode(ciphertext)}`;
}

export async function decodePayload(env, value, id) {
  const [iv, ciphertext] = value.split('.');
  const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(iv), additionalData: encoder.encode(id) }, await encryptionKey(env), decode(ciphertext));
  return JSON.parse(decoder.decode(bytes));
}

export async function prepareMail(env, { kind, key, recipientId = null, to, subject, text, html, now, expiresAt = now + 7 * 24 * HOUR }) {
  const id = await createOutboxJobId({ kind, dedupeKey: key });
  const payload = prepareResendEmail({ from: env.EMAIL_FROM, to: [to], subject, text, ...(html ? { html } : {}) }, { replyTo: env.REPORT_EMAIL || 'alonso@dustwave.xyz' });
  return { id, kind, recipientId, payload: await encodePayload(env, payload, id), now, expiresAt };
}

export function mailStatement(env, job, condition = '1', bindings = []) {
  return env.DB.prepare(`INSERT OR IGNORE INTO outbox (id,kind,recipient_id,payload,created_at,next_attempt_at,expires_at)
    SELECT ?,?,?,?,?,?,? WHERE ${condition}`)
    .bind(job.id, job.kind, job.recipientId, job.payload, job.now, job.now, job.expiresAt, ...bindings);
}

async function materializeResult(env, job) {
  const entry = job.result_json ? JSON.parse(job.result_json) : null;
  if (!entry) {
    await env.DB.prepare("UPDATE outbox SET status='suppressed',payload='',lease_until=NULL,lease_token=NULL WHERE id=? AND lease_token=?")
      .bind(job.id, job.lease_token).run();
    return false;
  }
  const payload = prepareResendEmail(await resultEmail(env, entry), { replyTo: env.REPORT_EMAIL || 'alonso@dustwave.xyz' });
  const frozen = await encodePayload(env, payload, job.id);
  const result = await env.DB.prepare(`UPDATE outbox SET payload=? WHERE id=? AND lease_token=? AND status='sending' AND payload=''
    AND EXISTS(SELECT 1 FROM entries WHERE id=outbox.recipient_id AND deleted_at IS NULL)`)
    .bind(frozen, job.id, job.lease_token).run();
  if (!result.meta.changes) return false;
  job.payload = frozen;
  return true;
}

// A lease plus a provider idempotency key protects crashes and overlapping crons.
// Stop before Resend's 24-hour deduplication window expires; uncertain jobs need review.
export async function dispatchOutbox(env, { fetchTarget = globalThis.fetch, now = Date.now } = {}) {
  if (!mailReady(env)) return { accepted: 0, attempted: 0 };
  const start = now();
  const deadline = start + 20_000;
  await env.DB.prepare(`UPDATE outbox SET status=CASE WHEN first_attempt_at IS NULL THEN 'expired' ELSE 'needs_review' END,
    last_error='retry_window_elapsed', payload=CASE WHEN first_attempt_at IS NULL THEN '' ELSE payload END
    WHERE status IN ('queued','sending') AND (lease_until IS NULL OR lease_until<=?)
    AND (expires_at<=? OR (first_attempt_at IS NOT NULL AND first_attempt_at<=?))`).bind(start, start, start - 23 * HOUR).run();
  const jobs = await env.DB.prepare(`SELECT id FROM outbox WHERE status IN ('queued','sending')
    AND next_attempt_at<=? AND expires_at>? AND (lease_until IS NULL OR lease_until<=?)
    AND (kind NOT IN ('winner','waitlist') OR EXISTS(SELECT 1 FROM drawing WHERE published_at IS NOT NULL))
    ORDER BY CASE kind WHEN 'admin_link' THEN 0 WHEN 'door_link' THEN 0 WHEN 'entry_link' THEN 1 WHEN 'weekly_report' THEN 2 ELSE 3 END,
      created_at LIMIT 10`).bind(start, start, start).all();
  let accepted = 0;
  let attempted = 0;
  for (const candidate of jobs.results) {
    const timestamp = now();
    if (timestamp >= deadline) break;
    const lease = randomToken();
    const job = await env.DB.prepare(`UPDATE outbox SET status='sending', lease_until=?, lease_token=?,
      attempts=attempts+1, first_attempt_at=COALESCE(first_attempt_at,?)
      WHERE id=? AND status IN ('queued','sending') AND next_attempt_at<=? AND expires_at>?
      AND (lease_until IS NULL OR lease_until<=?)
      AND (kind NOT IN ('winner','waitlist') OR EXISTS(SELECT 1 FROM drawing WHERE published_at IS NOT NULL))
      AND (first_attempt_at IS NULL OR first_attempt_at>?) RETURNING *,
      CASE WHEN kind IN ('winner','waitlist') AND payload='' THEN
        (SELECT json_object('id',e.id,'name',CASE WHEN r.waitlist_only=0 THEN e.name END,'email',e.email,'group_size',e.group_size,'status',r.status,'preview_id',d.preview_id,'selected_cutoff_at',s.selected_cutoff_at)
          FROM entries e JOIN group_results r ON r.entry_id=e.id,drawing d,door_settings s
          WHERE e.id=outbox.recipient_id AND e.deleted_at IS NULL AND d.id=1 AND d.published_at IS NOT NULL AND s.id=1)
        ELSE NULL END AS result_json`)
      .bind(timestamp + 120_000, lease, timestamp, candidate.id, timestamp, timestamp, timestamp, timestamp - 23 * HOUR).first();
    if (!job) continue;
    attempted += 1;
    let failure;
    let stage = 'materialize';
    let evidence;
    try {
      // Publication queues only IDs. Freeze each private results email exactly once
      // before its first send; subsequent retries decrypt the identical payload.
      if (['winner','waitlist'].includes(job.kind) && !job.payload && !await materializeResult(env, job)) continue;
      stage = 'decrypt';
      const payload = await decodePayload(env, job.payload, job.id);
      stage = 'request_setup';
      const requestInit = {
        method: 'POST',
        // Workers does not implement redirect:'error'. Manual never follows a
        // redirect, so the Authorization header stays on Resend's fixed origin.
        redirect: 'manual',
        signal: AbortSignal.timeout(Math.max(1, Math.min(12_000, deadline - now()))),
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': job.id },
        body: JSON.stringify(payload)
      };
      stage = 'fetch';
      // Preserve the native global receiver in runtimes whose fetch checks it.
      const response = await fetchTarget.call(globalThis, 'https://api.resend.com/emails', requestInit);
      if (response.ok) {
        stage = 'receipt';
        const result = await readBoundedJson(response, 16_384);
        if (typeof result.id !== 'string' || !result.id) throw new Error('Invalid provider receipt');
        stage = 'persist_receipt';
        await env.DB.prepare(`UPDATE outbox SET status='sent',provider_id=?,payload='',lease_until=NULL,lease_token=NULL,last_error=NULL
          WHERE id=? AND lease_token=?`).bind(result.id.slice(0, 128), job.id, lease).run();
        accepted += 1;
        continue;
      }
      failure = classifyResendFailure(response.status, { retryAfter: response.headers.get('retry-after'), nowMs: timestamp });
      evidence = `provider_${failure.statusCode}`;
      // Body cancellation must not erase an observed provider HTTP status.
      try { await response.body?.cancel(); } catch { /* Status is already known. */ }
    } catch (error) {
      failure = classifyResendFailure(0);
      // Error messages/causes may include URLs, recipients or credentials. Never
      // persist or log them; fixed stages and allowlisted names are enough here.
      const name = SAFE_ERROR_NAMES.has(error?.name) ? error.name : 'Error';
      evidence = `${stage}:${name}`;
    }
    const status = failure.retryable ? 'queued' : 'failed';
    const due = timestamp + outboxRetryDelayMs(failure, job.attempts, { maximumMs: HOUR });
    await env.DB.prepare(`UPDATE outbox SET status=?,next_attempt_at=?,lease_until=NULL,lease_token=NULL,last_error=?
      WHERE id=? AND lease_token=?`).bind(status, due, evidence, job.id, lease).run();
  }
  return { accepted, attempted };
}

export async function queueWeeklyReport(env, timestamp = Date.now()) {
  if (!mailReady(env) || !env.REPORT_EMAIL) return;
  const day = new Date(timestamp).toISOString().slice(0, 10);
  const stats = await env.DB.prepare(`SELECT COUNT(*) AS totalOrders, COALESCE(SUM(group_size),0) AS totalPeople,
    SUM(CASE WHEN verified_at IS NOT NULL THEN 1 ELSE 0 END) AS verifiedOrders,
    COALESCE(SUM(CASE WHEN verified_at IS NOT NULL THEN group_size ELSE 0 END),0) AS verifiedPeople,
    SUM(CASE WHEN created_at>=? THEN 1 ELSE 0 END) AS newOrders
    FROM entries`).bind(timestamp - 7 * 24 * HOUR).first();
  const email = await env.DB.prepare("SELECT status,COUNT(*) AS count FROM outbox GROUP BY status").all();
  const settings = await env.DB.prepare('SELECT registration_open,capacity FROM settings WHERE id=1').first();
  const text = `Nob Hill Chile Drop — weekly activity, ${day}\n\nFree entries; no sales or payments.\nNew groups in the last 7 days: ${stats.newOrders || 0}\nTotal groups: ${stats.totalOrders}\nTotal people requested: ${stats.totalPeople}\nVerified groups: ${stats.verifiedOrders || 0}\nVerified people requested: ${stats.verifiedPeople}\nRegistration: ${settings.registration_open ? 'open' : 'closed'}\nHot Spot capacity: ${settings.capacity}\n\nEmail queue (sent means provider accepted):\n${email.results.map(row => `${row.status}: ${row.count}`).join('\n') || 'No messages'}\n\nReview private entries and drawing status: ${env.PUBLIC_SITE_URL}/admin/\n`;
  const html = emailDocument({ title: 'Your weekly drawing report', preview: `Chile Drop activity for ${day}.`,
    body: paragraph(`Week ending ${day}. Free entries; no sales or payments.`)
      + detailsTable([['New groups in the last 7 days', stats.newOrders || 0], ['Total groups', stats.totalOrders], ['Total people requested', stats.totalPeople], ['Verified groups', stats.verifiedOrders || 0], ['Verified people requested', stats.verifiedPeople || 0], ['Registration', settings.registration_open ? 'Open' : 'Closed'], ['Hot Spot capacity', settings.capacity]])
      + '<h2 style="margin:24px 0 12px;font-size:20px;line-height:1.3">Email queue</h2>' + paragraph('Sent means the email provider accepted the message; it does not confirm inbox delivery.')
      + (email.results.length ? detailsTable(email.results.map(row => [row.status, row.count])) : paragraph('No messages.'))
      + action(`${env.PUBLIC_SITE_URL}/admin/`, 'Open organizer desk') });
  const job = await prepareMail(env, { kind: 'weekly_report', key: day, to: env.REPORT_EMAIL, subject: `Chile Drop activity — ${day}`, text, html, now: timestamp });
  await mailStatement(env, job).run();
}
