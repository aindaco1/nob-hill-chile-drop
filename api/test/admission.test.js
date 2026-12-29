import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './helpers.js';
import { ticketCredential, ticketUrl } from '../src/tickets.js';
import { dispatchOutbox } from '../src/mail.js';

async function drawing(f, publish = true) {
  const admin = await f.admin();
  f.seedEntry(4, true, 'Example Guest'); f.seedEntry(4, true, '<script>Example</script>'); f.seedEntry(2, false);
  await f.request('/api/admin/settings', { method: 'PATCH', token: admin, body: { registrationOpen: false, capacity: 4 } });
  const preview = await f.request('/api/admin/draw/preview', { method: 'POST', token: admin, body: {} });
  await f.request('/api/admin/draw/commit', { method: 'POST', token: admin, body: { previewId: preview.body.previewId } });
  if (publish) assert.equal((await f.request('/api/admin/draw/publish', { method: 'POST', token: admin, body: {} })).status, 200);
  const results = f.DB.prepare('SELECT e.*,r.status FROM entries e JOIN results r ON r.entry_id=e.id').all().results;
  const selected = results.find(row => row.status === 'selected'); const waitlisted = results.find(row => row.status === 'waitlisted');
  return { admin, selected, waitlisted, selectedCode: await ticketCredential(f.env, selected.id, preview.body.previewId), waitlistCode: await ticketCredential(f.env, waitlisted.id, preview.body.previewId) };
}
async function volunteer(f, admin, email = 'volunteer@example.test') {
  assert.equal((await f.request('/api/admin/volunteers', { method: 'POST', token: admin, body: { email, active: true } })).status, 200);
  await f.request('/api/door/login', { method: 'POST', body: { email } });
  const link = await f.link('door_link', email);
  const result = await f.request('/api/door/verify', { method: 'POST', body: { token: link } });
  assert.equal(result.status, 200);
  return { token: result.body.accessToken, email, link };
}
async function open(f, admin, cutoff = null) {
  const current = await f.request('/api/admin/door', { token: admin });
  const result = await f.request('/api/admin/door', { method: 'PATCH', token: admin, body: { admissionOpen: true, selectedCutoffAt: cutoff, revision: current.body.revision } });
  assert.equal(result.status, 200); return result.body.revision;
}
function admission(ticket, revision, extras = {}) {
  return { ticket, revision, requestId: crypto.randomUUID(), wholeGroupPresent: true, spaceConfirmed: true, ...extras };
}

test('publication queues both outcomes once; each result email includes a distinct QR and honest status', async t => {
  const f = fixture(); t.after(f.close); const d = await drawing(f);
  const jobs = f.DB.prepare("SELECT kind,COUNT(*) AS n FROM outbox WHERE kind IN ('winner','waitlist') GROUP BY kind").all().results;
  assert.equal(jobs.length, 2); assert.ok(jobs.every(row => row.n === 1));
  await f.request('/api/admin/draw/publish', { method: 'POST', token: d.admin, body: {} });
  // A cutoff set after publication still applies before the first delivery attempt.
  await open(f, d.admin, Date.parse('2027-01-01T05:45:00Z'));
  await dispatchOutbox(f.env, f.dependencies); await dispatchOutbox(f.env, f.dependencies);
  const emails = [...f.messages.values()].map(row => row.payload).filter(row => row.attachments?.length);
  assert.equal(emails.length, 2);
  for (const email of emails) {
    assert.match(email.html, /cid:group-qr/); assert.equal(email.attachments[0].content_id, 'group-qr');
    assert.equal(Buffer.from(email.attachments[0].content, 'base64').subarray(0, 6).toString(), 'GIF87a');
    assert.match(email.text, /together/i);
    assert.match(email.text, /December 31 at 10:45 PM MST/);
    assert.doesNotMatch(email.html, /<script>Example<\/script>/);
  }
  const wait = emails.find(email => email.to.includes(d.waitlisted.email));
  assert.match(wait.text, /public viewing areas/i);
  assert.match(wait.text, /does not guarantee Hot Spot admission/);
  assert.notEqual(emails[0].attachments[0].content, emails[1].attachments[0].content);
});

test('QR verification reveals no contact information publicly and never admits the group', async t => {
  const f = fixture(); t.after(f.close); const d = await drawing(f);
  const pub = await f.request('/api/pass', { method: 'POST', body: { ticket: d.selectedCode } });
  assert.equal(pub.status, 200); assert.equal(pub.body.pass.groupSize, 4);
  assert.doesNotMatch(JSON.stringify(pub.body), /@|name|actor|entryId/);
  assert.equal((await f.request('/api/door/inspect', { method: 'POST', body: { ticket: d.selectedCode } })).status, 401);
  const staff = await volunteer(f, d.admin);
  const inspected = await f.request('/api/door/inspect', { method: 'POST', token: staff.token, body: { ticket: d.selectedCode } });
  assert.equal(inspected.body.ticket.name, d.selected.name); assert.equal(inspected.body.ticket.email, d.selected.email);
  assert.equal(f.DB.prepare('SELECT COUNT(*) AS n FROM admissions').first().n, 0);
  for (const ticket of [d.selectedCode.replace(/^./, d.selectedCode[0] === 'a' ? 'b' : 'a'), d.selectedCode.slice(0,-1)+'!', 'not-a-pass']) {
    assert.equal((await f.request('/api/pass', { method: 'POST', body: { ticket } })).status, 404);
  }
  assert.doesNotMatch(ticketUrl(f.env, d.selectedCode), /@/);
});

test('guest sessions and volunteers cannot administer settings, drawing or other volunteers', async t => {
  const f = fixture(); t.after(f.close); const d = await drawing(f); const staff = await volunteer(f, d.admin);
  await f.request('/api/entries/link', { method: 'POST', body: { email: d.selected.email } });
  const owner = await f.request('/api/entries/verify', { method: 'POST', body: { token: await f.link('entry_link', d.selected.email) } });
  assert.equal(owner.status, 200);
  for (const token of [undefined, owner.body.accessToken]) {
    assert.equal((await f.request('/api/door/check-in', { method: 'POST', token, body: admission(d.selectedCode, 0) })).status, 401);
  }
  for (const path of ['/api/admin/door','/api/admin/entries.csv']) assert.equal((await f.request(path, { token: staff.token })).status, 401);
  for (const path of ['/api/admin/draw/publish','/api/admin/volunteers']) assert.equal((await f.request(path, { method: 'POST', token: staff.token, body: {} })).status, 401);
  const pass = await f.request('/api/entries/pass', { token: owner.body.accessToken });
  assert.match(pass.body.pass.qrDataUrl, /^data:image\/gif;base64,/);
  assert.equal(f.DB.prepare('SELECT COUNT(*) AS n FROM admissions').first().n, 0);
});

test('volunteer links are single-use; removing access invalidates sessions and old links even if access is restored', async t => {
  const f = fixture(); t.after(f.close); const d = await drawing(f); const staff = await volunteer(f, d.admin);
  assert.equal((await f.request('/api/door/verify', { method: 'POST', body: { token: staff.link } })).status, 401);
  await f.request('/api/admin/volunteers', { method: 'POST', token: d.admin, body: { email: staff.email, active: false } });
  assert.equal((await f.request('/api/door/session', { token: staff.token })).status, 401);
  await f.request('/api/admin/volunteers', { method: 'POST', token: d.admin, body: { email: staff.email, active: true } });
  assert.equal((await f.request('/api/door/session', { token: staff.token })).status, 401);
  const before = f.DB.prepare('SELECT COUNT(*) AS n FROM outbox').first().n;
  assert.equal((await f.request('/api/door/login', { method: 'POST', body: { email: 'stranger@example.test' } })).status, 200);
  assert.equal(f.DB.prepare('SELECT COUNT(*) AS n FROM outbox').first().n, before);
});

test('whole-party confirmation, door opening and cutoff are enforced by the API', async t => {
  const f = fixture(); t.after(f.close); const d = await drawing(f); const staff = await volunteer(f, d.admin);
  assert.equal((await f.request('/api/door/check-in', { method: 'POST', token: staff.token, body: admission(d.selectedCode, 0) })).body.code, 'door_closed');
  let revision = await open(f, d.admin);
  for (const extra of [{ wholeGroupPresent: false }, { spaceConfirmed: false }, { wholeGroupPresent: 'true' }]) {
    assert.equal((await f.request('/api/door/check-in', { method: 'POST', token: staff.token, body: admission(d.selectedCode, revision, extra) })).status, 400);
  }
  assert.equal((await f.request('/api/door/check-in', { method: 'POST', token: staff.token, body: admission(d.waitlistCode, revision) })).body.code, 'waitlist_closed');
  revision = await open(f, d.admin, f.now()+60_000);
  assert.equal((await f.request('/api/door/check-in', { method: 'POST', token: staff.token, body: admission(d.waitlistCode, revision) })).body.code, 'waitlist_closed');
  f.advance(60_000);
  assert.equal((await f.request('/api/door/check-in', { method: 'POST', token: staff.token, body: admission(d.waitlistCode, revision) })).status, 200);
  const count = (await f.request('/api/admin/door', { token: d.admin })).body.counts;
  assert.deepEqual(count, { groups: 1, people: 4, waitlistedPeople: 4 });
});

test('concurrent volunteers and uncertain-response retries record exactly one whole-group admission and audit event', async t => {
  const f = fixture(); t.after(f.close); const d = await drawing(f); const a = await volunteer(f, d.admin); const b = await volunteer(f, d.admin, 'second@example.test');
  const revision = await open(f, d.admin); const body = admission(d.selectedCode, revision);
  const results = await Promise.all([a,b].map(staff => f.request('/api/door/check-in', { method: 'POST', token: staff.token, body: staff === a ? body : admission(d.selectedCode, revision) })));
  assert.deepEqual(results.map(row => row.status), [200,200]);
  assert.equal(results.filter(row => !row.body.alreadyCheckedIn).length, 1);
  const retry = await f.request('/api/door/check-in', { method: 'POST', token: a.token, body });
  assert.equal(retry.body.alreadyCheckedIn, true);
  assert.equal(f.DB.prepare('SELECT SUM(group_size) AS n FROM admissions').first().n, 4);
  assert.equal(f.DB.prepare("SELECT COUNT(*) AS n FROM audit WHERE action='group_admitted'").first().n, 1);
});

test('changing door settings invalidates a previously reviewed admission; scans never expose results before publication', async t => {
  const f = fixture(); t.after(f.close); const d = await drawing(f, false);
  assert.equal((await f.request('/api/pass', { method: 'POST', body: { ticket: d.selectedCode } })).status, 404);
  assert.equal((await f.request('/api/admin/door', { method: 'PATCH', token: d.admin, body: { admissionOpen: true, selectedCutoffAt: null, revision: 0 } })).status, 409);
  await f.request('/api/admin/draw/publish', { method: 'POST', token: d.admin, body: {} });
  const revision = await open(f, d.admin);
  await open(f, d.admin, f.now());
  const stale = await f.request('/api/door/check-in', { method: 'POST', token: d.admin, body: admission(d.selectedCode, revision) });
  assert.equal(stale.body.code, 'stale_door');
  assert.equal(f.DB.prepare('SELECT COUNT(*) AS n FROM admissions').first().n, 0);
});

test('initial admission count may grow with staff-managed turnover and never claims to measure occupancy', async t => {
  const f = fixture(); t.after(f.close); const d = await drawing(f);
  const revision = await open(f, d.admin, f.now());
  for (const ticket of [d.selectedCode, d.waitlistCode]) assert.equal((await f.request('/api/door/check-in', { method: 'POST', token: d.admin, body: admission(ticket, revision) })).status, 200);
  const data = (await f.request('/api/admin/door', { token: d.admin })).body;
  assert.equal(data.counts.people, 8); assert.equal(data.counts.groups, 2);
  assert.equal(f.DB.prepare('SELECT capacity FROM settings').first().capacity, 4);
  assert.equal(f.DB.prepare("SELECT SUM(e.group_size) AS n FROM results r JOIN entries e ON e.id=r.entry_id WHERE r.status='selected'").first().n, 4);
});

test('privacy erasure revokes a QR but preserves non-identifying admission totals and fixed ranks', async t => {
  const f = fixture(); t.after(f.close); const d = await drawing(f); const revision = await open(f, d.admin);
  await f.request('/api/door/check-in', { method: 'POST', token: d.admin, body: admission(d.selectedCode, revision) });
  await f.request(`/api/admin/entries/${d.selected.id}`, { method: 'DELETE', token: d.admin });
  assert.equal((await f.request('/api/pass', { method: 'POST', body: { ticket: d.selectedCode } })).status, 404);
  const data = (await f.request('/api/admin/door', { token: d.admin })).body;
  assert.equal(data.counts.people, 4); assert.equal(data.recent.length, 0);
  assert.equal(f.DB.prepare('SELECT status FROM results WHERE entry_id=?').bind(d.selected.id).first().status, 'selected');
});

test('ticket readiness gates publication, and volunteer session expiration and logout revoke writes', async t => {
  const f = fixture(); t.after(f.close); const d = await drawing(f, false); const signing = f.env.TICKET_SIGNING_KEY;
  f.env.TICKET_SIGNING_KEY = '';
  assert.equal((await f.request('/api/admin/draw/publish', { method: 'POST', token: d.admin, body: {} })).body.code, 'tickets_unavailable');
  assert.equal(f.DB.prepare('SELECT published_at FROM drawing').first().published_at, null);
  f.env.TICKET_SIGNING_KEY = signing;
  const staff = await volunteer(f, d.admin);
  assert.equal((await f.request('/api/door/logout', { method: 'POST', token: staff.token, body: {} })).status, 200);
  assert.equal((await f.request('/api/door/session', { token: staff.token })).status, 401);
  const second = await volunteer(f, d.admin, 'second@example.test');
  f.advance(12*60*60*1000);
  assert.equal((await f.request('/api/door/session', { token: second.token })).status, 401);
});

test('unranked waitlist additions preserve the draw and receive working passes only on publication', async t => {
  const f = fixture(); t.after(f.close);
  const token = await f.admin();
  const admin = (path, body) => f.request('/api/admin/' + path, { token, ...(body ? { method: 'POST', body } : {}) });
  const ranked = f.seedEntry(4);
  f.seedEntry(4);
  const extra = f.seedEntry(3, false, 'Unconfirmed Name');
  const erased = f.seedEntry(1, false);
  const excluded = f.seedEntry(2, false);
  await f.request('/api/admin/settings', { method: 'PATCH', token, body: { registrationOpen: false, capacity: 4 } });
  const original = (await admin('draw/preview', {})).body;
  const { previewId } = original;
  const add = id => f.DB.prepare('INSERT INTO waitlist_additions (entry_id,preview_id,added_at) VALUES (?,?,?)').bind(id, previewId, f.now()).run();
  assert.throws(() => add(ranked));
  add(extra); add(erased);
  assert.throws(() => add(extra));
  const fixed = (await admin('draw/preview', {})).body;
  assert.deepEqual(fixed.results.slice(0, 2), original.results);
  assert.equal(fixed.eligibleOrders, 2);
  assert.equal(fixed.selectedPeople, 4);
  assert.equal(fixed.waitlistedOrders, 3);
  assert.equal(fixed.waitlistedPeople, 8);
  assert.equal(fixed.waitlistOnlyOrders, 2);
  assert.equal(fixed.waitlistOnlyPeople, 4);
  assert.ok(fixed.results.slice(2).every(row => row.status === 'waitlisted' && row.rank === null));
  assert.deepEqual((await admin('draw/preview', {})).body, fixed);
  assert.equal((await admin('entries')).body.preview.waitlistedOrders, 3);
  assert.equal((await admin('draw/commit', { previewId })).status, 409);
  assert.equal(f.DB.prepare('SELECT 1 FROM drawing').first(), null);
  assert.equal(f.DB.prepare('SELECT 1 FROM results').first(), null);
  const commit = () => admin('draw/commit', { previewId, waitlistOnlyOrders: 2 });
  assert.equal((await commit()).status, 200);
  assert.equal((await commit()).status, 200);
  assert.throws(() => add(excluded));
  assert.equal(f.DB.prepare('SELECT count(*) AS n FROM results').first().n, 2);
  const row = (await admin('entries')).body.entries.find(entry => entry.id === extra);
  assert.equal(row.status, 'waitlisted');
  assert.equal(row.rank, null);
  assert.equal(row.verified, false);
  assert.ok((await admin('entries.csv')).body.split('\r\n').some(line => line.includes(extra) && line.endsWith(',"","waitlisted",""')));
  const pass = ticket => f.request('/api/pass', { method: 'POST', body: { ticket } });
  const ticket = await ticketCredential(f.env, extra, previewId);
  assert.equal((await pass(ticket)).status, 404);
  assert.equal(f.DB.prepare("SELECT count(*) AS n FROM outbox WHERE kind IN ('winner','waitlist')").first().n, 0);
  await f.request('/api/admin/entries/' + erased, { method: 'DELETE', token });
  assert.equal((await admin('draw/publish', {})).body.queuedResultEmails, 3);
  assert.equal((await admin('draw/publish', {})).body.alreadyPublished, true);
  assert.equal((await f.request('/api/config')).body.results, null);
  assert.equal((await admin('entries')).body.preview.waitlistedOrders, fixed.waitlistedOrders);
  for (const id of [excluded, erased]) assert.equal((await pass(await ticketCredential(f.env, id, previewId))).status, 404);
  await dispatchOutbox(f.env, f.dependencies);
  const messages = [...f.messages.values()].filter(m => m.payload.to.includes(row.email));
  assert.equal(messages.length, 1);
  const mail = messages[0].payload;
  assert.equal(mail.attachments[0].filename, 'hot-spot-waitlist-qr.gif');
  assert.doesNotMatch(mail.text + mail.html, /Unconfirmed Name/);
  assert.ok(mail.text.includes(ticketUrl(f.env, ticket, 'pass')));
  assert.equal((await pass(ticket)).body.pass.status, 'waitlisted');
  const cutoff = Date.parse('2027-01-01T05:45:00Z');
  f.advance(cutoff - f.now() - 1000);
  const freshAdmin = await f.admin();
  const revision = await open(f, freshAdmin, cutoff);
  const freshStaff = await volunteer(f, freshAdmin);
  const check = () => f.request('/api/door/check-in', { method: 'POST', token: freshStaff.token, body: admission(ticket, revision) });
  assert.equal((await check()).body.code, 'waitlist_closed');
  f.advance(1000);
  assert.equal((await check()).body.alreadyCheckedIn, false);
  assert.equal((await check()).body.alreadyCheckedIn, true);
  assert.equal(f.DB.prepare('SELECT SUM(group_size) AS n FROM admissions').first().n, 3);
  assert.equal(f.DB.prepare('SELECT verified_at FROM entries WHERE id=?').bind(extra).first().verified_at, null);
  await f.request('/api/admin/entries/' + extra, { method: 'DELETE', token: freshAdmin });
  assert.equal((await pass(ticket)).status, 404);
});
