import { setupTurnstile } from './turnstile.js';
import { request, status, message, withSubmit } from './api.js';
import { renderHeroMedia } from './hero-media.js';
(async () => {
const button = document.querySelector('[data-home-button]');
const buttons = JSON.parse(button.dataset.homeButton);
const card = document.querySelector('#arrival');
const title = card.querySelector('h3');
const intro = card.querySelector('[data-entry-intro]');
const details = card.querySelector('[data-arrival-details]');
const groupLink = card.querySelector('[data-group-link]');
const template = card.querySelector('[data-entry-template]');
const form = template.content.querySelector('[data-entry-form]');
const security = setupTurnstile(form, 'entry');
const availability = document.querySelector('[data-registration-status]');
const feedback = form.querySelector('[data-entry-status]');
let refreshing = false;
function renderEntry(config) {
  const compatible = config.mediaConsentVersion === form.elements.mediaConsent.value && config.entryFormVersion === form.dataset.formVersion && config.maxGroupSize === Number(form.elements.groupSize.dataset.maxGroupSize);
  const automatic = (config.heroCta ?? 'auto') === 'auto';
  const open = automatic && config.registrationOpen === true && !config.locked && !config.resultsPublished && compatible;
  const target = open ? 'hot-spot' : Object.hasOwn(buttons, config.heroCta) ? config.heroCta : 'arrival';
  if (button.hash !== '#' + target) {
    button.setAttribute('href', '#' + target);
    button.querySelector('[data-button-label]').textContent = open ? button.dataset.drawingLabel : buttons[target];
  }
  if (form.isConnected !== open) {
    const moveFocus = form.contains(document.activeElement);
    title.textContent = open ? title.dataset.drawingTitle : title.dataset.arrivalTitle;
    intro.hidden = !open;
    details.hidden = open;
    groupLink.className = open ? 'text-link' : 'button button--dark';
    if (open) {
      template.after(form);
      security.start(config);
    } else {
      security.stop();
      form.remove();
    }
    if (moveFocus) card.focus({ preventScroll: true });
  }
  let notice = '';
  if (open) notice = 'Entries are open. Join the free drawing below.';
  else if (config.resultsPublished) notice = availability.dataset.result;
  else if (!config.registrationOpen || config.locked) notice = 'Entries are closed. Check back for drawing news.';
  else if (automatic && !compatible) notice = 'Entry is temporarily unavailable while the entry form is updated. Please refresh in a moment.';
  if (notice !== availability.textContent) status(availability, notice, open ? 'success' : 'info');
}
async function refreshConfig(initial = false) {
  if (refreshing) return;
  refreshing = true;
  try {
    const config = await request('/api/config');
    renderHeroMedia(config.heroMedia);
    renderEntry(config);
  } catch (error) { if (initial) status(availability, message(error), 'error'); }
  finally { refreshing = false; }
}
await refreshConfig(true);
// Keep visitors at the event in sync without interrupting an unchanged stream.
setInterval(() => { if (!document.hidden) refreshConfig(); }, 60_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshConfig(); });
form.addEventListener('submit', event => {
  event.preventDefault();
  if (!form.isConnected) return;
  withSubmit(form, async () => {
    const fields = new FormData(form);
    if (fields.get('website')) return;
    let attempted = false;
    try {
      const turnstileToken = security.token();
      attempted = true;
      await request('/api/entries', { method: 'POST', body: { turnstileToken, name: fields.get('name'), email: fields.get('email'), city: fields.get('city'), stateProvince: fields.get('stateProvince'), country: fields.get('country'), entryFormVersion: form.dataset.formVersion, groupSize: Number(fields.get('groupSize')), consent: fields.get('consent') === 'on', mediaConsent: form.elements.mediaConsent.checked, mediaConsentVersion: fields.get('mediaConsent') } });
      status(feedback, 'Check your inbox for a private link to confirm or manage your group entry. Your email must be confirmed before the drawing.', 'success');
      form.reset();
      feedback.focus();
    } catch (error) { status(feedback, message(error), 'error'); feedback.focus(); }
    finally { if (attempted) security.reset(); }
  });
});

})();
