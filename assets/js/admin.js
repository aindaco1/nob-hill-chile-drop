import { setupTurnstile } from './turnstile.js';
import { setupDoorAdmin } from './admin-door.js';
import { setupAdminAccess } from './admin-access.js';
import { request, status, message, takeLinkToken, withSubmit } from './api.js';
(async () => {
const find = selector => document.querySelector(selector);
const feedback = find('[data-admin-status]');
const login = find('[data-admin-login]');
const security = setupTurnstile(login, 'admin_login');
const dashboard = find('[data-admin-dashboard]');
const settingsForm = find('[data-settings]');
const settingsStatus = find('[data-settings-status]');
const confirmDraw = find('[data-confirm-draw]');
const prepareButton = find('[data-preview]');
const displayForm = find('[data-display-settings]');
const { heroMedia, heroCta } = displayForm.elements;
const key = 'chile-drop-admin-session';
let session = sessionStorage.getItem(key) || '';
let snapshot, offset = 0;
const doorAdmin = setupDoorAdmin(() => session);
const adminAccess = setupAdminAccess(() => session);
const token = takeLinkToken();
function signout() {
  const hadPrivateView = !dashboard.hidden;
  sessionStorage.removeItem(key); session = ''; snapshot = null; adminAccess.setViewer(null); dashboard.hidden = true; login.hidden = false;
  // Discard private DOM before a third-party challenge runs on the sign-in screen.
  if (hadPrivateView) location.replace(location.pathname + location.search);
  else security.start();
}
function stat(label, value) {const box=document.createElement('div');box.className='dashboard-stat';const number=document.createElement('strong');number.textContent=value;const text=document.createElement('span');text.textContent=label;box.append(number,text);return box;}
function drawStatus(state, detail = '', target) {
  find('[data-draw-state]').textContent = state;
  find('[data-draw-summary]').textContent = detail;
  const link = find('[data-draw-settings]');
  link.hidden = !target;
  if (target) link.href = target;
}
function renderPreparation() {
  const { settings, counts, preview, drawing } = snapshot;
  const { registrationOpen, capacity } = settingsForm.elements;
  const changed = registrationOpen.checked !== settings.registrationOpen || capacity.valueAsNumber !== settings.capacity;
  const saving = settingsForm.hasAttribute('aria-busy');
  const preparing = prepareButton.hasAttribute('aria-busy');
  for (const control of settingsForm.elements) control.disabled = settings.locked || saving || preparing;
  let ready = false;

  if (preparing) {
    drawStatus(preview ? 'Loading the fixed drawing…' : 'Preparing the drawing…');
  } else if (preview) {
    const state = drawing?.publishedAt ? 'Results published.' : drawing ? 'Result committed. Results are still private.' : 'Random order fixed. Review the totals before committing.';
    const extra = preview.waitlistOnlyOrders
      ? ` The waitlist includes ${preview.waitlistOnlyOrders} groups (${preview.waitlistOnlyPeople} guests) added without email verification. These groups received no draw rank.`
      : '';
    drawStatus(state, `${preview.selectedOrders} selected groups / ${preview.selectedPeople} guests. ${preview.waitlistedOrders} waitlisted groups / ${preview.waitlistedPeople} guests. ${preview.unusedCapacity} spaces unfilled.${extra}`);
  } else if (settings.locked || drawing) {
    drawStatus('Drawing locked.', 'Refresh the desk to see the saved result.');
  } else if (saving) {
    drawStatus('Saving registration settings…');
  } else if (settings.registrationOpen && registrationOpen.checked) {
    drawStatus('Registration is open.', 'Uncheck “Accept free group entries” and choose “Save registration settings”.', '#registration-open');
  } else if (settings.registrationOpen) {
    drawStatus('Registration is still open.', 'Choose “Save registration settings” to close it.', '#save-registration');
  } else if (changed) {
    drawStatus('Unsaved registration changes.', 'Save or undo your changes before preparing the drawing.', '#save-registration');
  } else if (!counts.verifiedOrders) {
    drawStatus('No verified groups.', 'The drawing needs at least one verified group.');
  } else {
    ready = true;
    const capacityNote = `Saved capacity is ${settings.capacity.toLocaleString('en-US')}.`;
    if (confirmDraw.checked) drawStatus('Ready to prepare.', capacityNote);
    else drawStatus('Registration is closed.', `${capacityNote} Check the box below to enable “Prepare drawing”.`);
  }
  find('[data-draw-consent]').hidden = !ready;
  if (!ready) confirmDraw.checked = false;
  prepareButton.textContent = preview ? 'Review fixed drawing' : 'Prepare drawing';
  prepareButton.disabled = preparing || (preview ? Boolean(drawing) : !ready || !confirmDraw.checked);
}
function describeButton() {
  const note = find('#hero-cta-note');
  if (heroCta.disabled) {
    note.textContent = 'Button settings are unavailable. Refresh to try again.';
    return;
  }
  const { registrationOpen, locked } = snapshot.settings;
  const automatic = registrationOpen && !locked && !snapshot.drawing?.publishedAt
    ? heroCta.dataset.drawingLabel : heroCta.querySelector('[value="arrival"]').textContent;
  const label = heroCta.value === 'auto' ? automatic : heroCta.selectedOptions[0].textContent;
  note.textContent = `Button preview · ${label}`;
}
function renderDisplay(settings) {
  heroMedia.value = settings.heroMedia || 'animation';
  heroCta.value = settings.heroCta || 'auto';
  heroCta.disabled = !settings.heroCta || !heroCta.value;
  describeButton();
}
heroCta.addEventListener('change', describeButton);
displayForm.addEventListener('input', () => status(find('[data-display-status]'), ''));
function render(data) {
  snapshot=data; dashboard.hidden=false;login.hidden=true;
  adminAccess.setViewer(data.viewer);
  find('[data-stats]').replaceChildren(stat('Verified groups',data.counts.verifiedOrders),stat('Guests in verified groups',data.counts.verifiedPeople),stat('Total groups',data.counts.totalOrders));
  settingsForm.elements.capacity.value=data.settings.capacity;
  settingsForm.elements.registrationOpen.checked=data.settings.registrationOpen;
  renderDisplay(data.settings);
  find('[data-settings-note]').textContent = data.settings.locked
    ? 'The drawing has been prepared. Entry and capacity are locked.'
    : 'Closing registration stops new entries, edits and first-time email verification. You can reopen registration until you prepare the drawing.';
  status(settingsStatus, '');
  confirmDraw.checked = false;
  renderPreparation();
  find('[data-commit]').disabled=!data.preview||Boolean(data.drawing);
  find('[data-publish]').disabled=!data.drawing||Boolean(data.drawing.publishedAt);
  find('[data-publish-consent]').hidden=!data.drawing||Boolean(data.drawing.publishedAt);
  const body=find('[data-entries]');body.replaceChildren();
  for(const entry of data.entries){const row=document.createElement('tr');for(const value of [entry.name,entry.email,[entry.city,entry.stateProvince,entry.country].filter(Boolean).join(', '),entry.groupSize,entry.status.replaceAll('_',' ')]){const cell=document.createElement('td');cell.textContent=value;row.append(cell);}body.append(row);}
  find('[data-pagination]').textContent=data.total?`${offset+1}–${Math.min(offset+data.entries.length,data.total)} of ${data.total} groups`:'No entries yet.';
  find('[data-previous]').disabled=offset===0;
  find('[data-next]').disabled=offset+50>=data.total;
  const emailLabels={queued:'waiting to send',sending:'sending',sent:'accepted for sending',failed:'failed',needs_review:'awaiting review',expired:'expired before sending',suppressed:'stopped'};
  const emailCounts=Object.entries(emailLabels).filter(([state])=>data.outbox[state]>0).map(([state,label])=>`${data.outbox[state].toLocaleString('en-US')} ${label}`);
  find('[data-email-summary]').textContent=emailCounts.length?`Email status: ${emailCounts.join('; ')}.`:'No emails queued or sent yet.';
}
async function refresh(){const current=session;try{const data=await request(`/api/admin/entries?limit=50&offset=${offset}`,{},current);if(!session||session!==current)return;render(data);await Promise.all([doorAdmin.refresh(),adminAccess.refresh()]);}catch(error){if(session!==current)return;if(error.status===401)signout();throw error;}}
async function action(button,run){button.disabled=true;try{await run();await refresh();}catch(error){status(feedback,message(error),'error');feedback.focus();}finally{button.disabled=false;if(snapshot)render(snapshot);}}
login.addEventListener('submit', event => {
  event.preventDefault();
  withSubmit(login, async () => {
    let attempted = false;
    try {
      const turnstileToken = security.token(); attempted = true;
      await request('/api/admin/login', { method: 'POST', body: { email: login.elements.email.value, turnstileToken } });
      status(feedback, 'If this is an authorized organizer email, a sign-in link will arrive shortly.', 'success');
    } catch (error) { status(feedback, message(error), 'error'); }
    finally { if (attempted) security.reset(); }
  });
});
settingsForm.addEventListener('input', () => {
  status(settingsStatus, '');
  renderPreparation();
});
confirmDraw.addEventListener('change', renderPreparation);
settingsForm.addEventListener('submit', async event => {
  event.preventDefault();
  const { registrationOpen, capacity } = settingsForm.elements;
  const body = { registrationOpen: registrationOpen.checked, capacity: capacity.valueAsNumber };
  await withSubmit(settingsForm, async () => {
    status(settingsStatus, '');
    renderPreparation();
    try {
      await request('/api/admin/settings', { method: 'PATCH', body }, session);
      await refresh();
      status(settingsStatus, 'Registration settings saved.', 'success');
    } catch (error) {
      status(settingsStatus, message(error), 'error');
      settingsStatus.focus();
    }
  });
  if (snapshot) renderPreparation();
});
displayForm.addEventListener('submit', event => {
  event.preventDefault();
  withSubmit(displayForm, async () => {
    const feedback = find('[data-display-status]');
    const body = {};
    if (heroMedia.value !== snapshot.settings.heroMedia) body.heroMedia = heroMedia.value;
    if (!heroCta.disabled && heroCta.value !== snapshot.settings.heroCta) body.heroCta = heroCta.value;
    if (!Object.keys(body).length) return status(feedback, 'No changes to save.');
    const current = session;
    try {
      const { settings } = await request('/api/admin/display', { method: 'PATCH', body }, current);
      if (session !== current) return;
      snapshot.settings.heroMedia = settings.heroMedia;
      snapshot.settings.heroCta = settings.heroCta;
      renderDisplay(settings);
      const saved = body.heroMedia ? `Homepage now shows ${settings.heroMedia === 'channel26' ? 'Channel 26' : 'the chile animation'}.` : 'Homepage button saved.';
      status(feedback, saved + ' Open pages update within a minute.', 'success');
    } catch (error) {
      if (session !== current) return;
      if (error.status === 401) { signout(); status(find('[data-admin-status]'), message(error), 'error'); }
      else status(feedback, message(error), 'error');
    }
  });
});
find('[data-refresh]').addEventListener('click',event=>action(event.currentTarget,async()=>{status(feedback,'Entry list refreshed.','success');}));
find('[data-admin-signout]').addEventListener('click',()=>{signout();status(feedback,'Signed out.');});
prepareButton.addEventListener('click', async () => {
  if (!snapshot.preview && !confirmDraw.checked) return;
  prepareButton.setAttribute('aria-busy', 'true');
  renderPreparation();
  await action(prepareButton, async () => {
    await request('/api/admin/draw/preview', { method: 'POST', body: {} }, session);
    status(feedback, 'Random order prepared. Review the group and guest totals before committing.', 'success');
  });
  prepareButton.removeAttribute('aria-busy');
  if (snapshot) renderPreparation();
});
find('[data-commit]').addEventListener('click', event => action(event.currentTarget, async () => {
  const { previewId, waitlistOnlyOrders } = snapshot.preview;
  await request('/api/admin/draw/commit', { method: 'POST', body: { previewId, waitlistOnlyOrders } }, session);
  status(feedback, 'Drawing committed. Results are not yet published.', 'success');
}));
find('[data-publish]').addEventListener('click',event=>action(event.currentTarget,async()=>{if(!find('[data-confirm-publish]').checked)throw new Error('Confirm that you have reviewed the result and are ready to email guests.');await request('/api/admin/draw/publish',{method:'POST',body:{}},session);status(feedback,'Results published and notification emails queued for delivery.','success');}));
find('[data-export]').addEventListener('click',event=>action(event.currentTarget,async()=>{const csv=await request('/api/admin/entries.csv',{},session);const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='chile-drop-entries.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);status(feedback,'Private guest CSV exported. Store it securely.','success');}));
find('[data-previous]').addEventListener('click',event=>action(event.currentTarget,async()=>{offset=Math.max(0,offset-50);}));
find('[data-next]').addEventListener('click',event=>action(event.currentTarget,async()=>{offset+=50;}));

if(token){status(feedback,'Confirming organizer sign-in…');try{const data=await request('/api/admin/verify',{method:'POST',body:{token}});session=data.accessToken;sessionStorage.setItem(key,session);await refresh();if(session===data.accessToken)status(feedback,'Signed in. No drawing or email publication happens automatically.','success');}catch(error){signout();status(feedback,message(error),'error');}}
else if(session){try{await refresh();}catch(error){status(feedback,message(error),'error');}}
else security.start();

})();
