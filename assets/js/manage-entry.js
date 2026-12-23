import { request, status, message, takeLinkToken, withSubmit } from './api.js';
import { renderPass } from './pass-view.js';
(async () => {
const feedback = document.querySelector('[data-page-status]');
const linkForm = document.querySelector('[data-entry-link]');
const editForm = document.querySelector('[data-edit-entry]');
const result = document.querySelector('[data-entry-result]');
const signout = document.querySelector('[data-entry-signout]');
const key = 'chile-drop-entry-session';
let session = sessionStorage.getItem(key) || '';
function render(entry) {
  result.hidden = false; linkForm.hidden = true; signout.hidden = false;
  if (['selected', 'waitlisted'].includes(entry.status)) {
    editForm.hidden = true;
    const outcome = entry.status === 'selected' ? 'Selected for free Hot Spot admission' : 'On the Hot Spot waitlist';
    result.textContent = `${outcome} · ${entry.groupSize === 1 ? '1 person' : entry.groupSize + ' people'}`;
    loadPass();
    document.addEventListener('visibilitychange', () => { if (!document.hidden && session) loadPass(); });
    return;
  }
  const labels = { entered: 'Your group’s entry in the free drawing is confirmed. This does not guarantee Hot Spot admission. We’ll email you the result after the drawing, whether your group is selected or waitlisted.', pending_verification: 'Your email needs confirmation.' };
  result.textContent = `${labels[entry.status] || 'Your group entry is recorded.'} Group size: ${entry.groupSize}.`;
  const compatible = entry.requiredMediaConsentVersion === editForm.elements.mediaConsent.value && entry.requiredEntryFormVersion === editForm.dataset.formVersion && entry.maxGroupSize === Number(editForm.elements.groupSize.dataset.maxGroupSize);
  editForm.hidden = !entry.canEdit || !compatible;
  if (entry.canEdit && !compatible) result.textContent += ' Group editing is temporarily unavailable while the entry form is updated. Please refresh in a moment.';
  editForm.elements.name.value = entry.name;
  editForm.elements.groupSize.value = entry.groupSize;
  editForm.elements.city.value = entry.city ?? '';
  editForm.elements.stateProvince.value = entry.stateProvince ?? '';
  editForm.elements.country.value = entry.country ?? 'USA';
}
async function loadPass() {
  try {
    const { pass } = await request('/api/entries/pass', {}, session);
    if (!pass) throw new Error('Pass unavailable');
    renderPass(pass);
    result.hidden = true;
    status(feedback, '');
  } catch(error) {
    if (error.status === 401) return signOut();
    status(feedback, 'Your result is saved, but the pass could not load. Refresh to try again.', 'error');
  }
}
async function load() {
  try { render((await request('/api/entries/status', {}, session)).entry); }
  catch (error) {session = ''; sessionStorage.removeItem(key); status(feedback, message(error), 'error'); linkForm.hidden = false;}
}
const token = takeLinkToken();
if (token) {
  status(feedback, 'Confirming your private entry link…');
  try {
    const response = await request('/api/entries/verify', { method: 'POST', body: { token } });
    session = response.accessToken; sessionStorage.setItem(key, session);
    status(feedback, '');
    render(response.entry);
  } catch (error) {status(feedback, message(error) + ' Request a fresh link below if this one has expired.', 'error');}
} else if (session) await load();
linkForm.addEventListener('submit', event => {
  event.preventDefault();
  withSubmit(linkForm, async () => {
    try {await request('/api/entries/link', {method:'POST',body:{email:linkForm.elements.email.value}}); status(feedback, 'If that email has an entry, a private link will arrive shortly. Check your inbox and spam folder.', 'success');}
    catch (error) {status(feedback, message(error), 'error');}
  });
});
editForm.addEventListener('submit', event => {
  event.preventDefault();
  withSubmit(editForm, async () => {
    try {const data = await request('/api/entries', {method:'PATCH',body:{name:editForm.elements.name.value,city:editForm.elements.city.value,stateProvince:editForm.elements.stateProvince.value,country:editForm.elements.country.value,entryFormVersion:editForm.dataset.formVersion,groupSize:Number(editForm.elements.groupSize.value),consent:editForm.elements.consent.checked,mediaConsent:editForm.elements.mediaConsent.checked,mediaConsentVersion:editForm.elements.mediaConsent.value}}, session); render(data.entry); status(feedback, 'Your group details have been saved.', 'success');}
    catch (error) {status(feedback, message(error), 'error');}
  });
});
function signOut() { sessionStorage.removeItem(key); session=''; location.reload(); }
signout.addEventListener('click', signOut);

})();
