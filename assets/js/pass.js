import { request, status, message } from './api.js';
import { takeTicketCode } from './ticket-code.js';
import qrcode from './qr-code.js';
import { renderPass } from './pass-view.js';

const feedback = document.querySelector('[data-pass-status]');
const image = document.querySelector('[data-pass-image]');
const incoming = takeTicketCode();
const hasTicket = () => new URLSearchParams(location.hash.slice(1)).has('ticket');
const supplied = hasTicket();
const credential = supplied ? incoming : sessionStorage.getItem('chile-drop-group-pass') || '';
if (incoming) sessionStorage.setItem('chile-drop-group-pass', incoming);
else if (supplied) sessionStorage.removeItem('chile-drop-group-pass');
if (location.hash) history.replaceState(null, '', location.pathname + location.search);

async function load() {
  try {
    if (!credential) throw new Error('Open the group QR link from your results email, or request a private link to your entry.');
    const { pass } = await request('/api/pass', { method: 'POST', body: { ticket: credential } });
    if (!image.src) {
      const scan = new URL('../check-in/', location.href);
      scan.hash = `ticket=${credential}`;
      const qr = qrcode(0, 'M');
      qr.addData(scan.href);
      qr.make();
      document.querySelector('[data-pass-save]').href = image.src = qr.createDataURL(5, 20);
    }
    renderPass(pass);
    status(feedback, '');
  } catch (error) { status(feedback, message(error), 'error'); }
}
load();
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
// Opening a second pass in the same tab can change only the fragment.
window.addEventListener('hashchange', () => { if (hasTicket()) location.reload(); });
