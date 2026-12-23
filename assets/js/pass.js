import { request, status, message } from './api.js';
import { takeTicketCode } from './ticket-code.js';
import qrcode from './qr-code.js';
const page = document.querySelector('.pass-page');
const field = name => page.querySelector(`[data-pass-${name}]`);
const feedback = field('status');
const headings = {
  selected: { title: 'Your Hot Spot pass.', label: 'Free admission', door: 'Checking in' },
  waitlisted: { title: 'Hot Spot waitlist.', label: 'Waitlist only', door: 'How the waitlist works' },
  used: { title: 'You’re checked in.', label: 'Checked in', door: 'Coming back in?' }
};

const incoming = takeTicketCode();
const hasTicket = () => new URLSearchParams(location.hash.slice(1)).has('ticket');
const supplied = hasTicket();
const credential = supplied ? incoming : sessionStorage.getItem('chile-drop-group-pass') || '';
if (incoming) sessionStorage.setItem('chile-drop-group-pass', incoming);
else if (supplied) sessionStorage.removeItem('chile-drop-group-pass');
if (location.hash) history.replaceState(null, '', location.pathname + location.search);

function cutoffTime(timestamp) {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone: page.dataset.timezone, month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit'
  });
  const parts = Object.fromEntries(format.formatToParts(timestamp).map(({ type, value }) => [type, value]));
  return `${parts.hour}:${parts.minute} ${parts.dayPeriod === 'AM' ? 'a.m.' : 'p.m.'} Mountain Time on ${parts.month} ${parts.day}`;
}

function showArrival(selected, solo, party, cutoff) {
  const when = cutoff ? cutoffTime(cutoff) : '';
  const reminder = 'Check back here before you head out.';
  field('cutoff').textContent = when
    ? `${selected ? 'Check in before' : 'Stop by after'} ${when}.`
    : 'We haven’t set the reservation cutoff yet.';
  if (selected) {
    const hold = when ? 'At the cutoff, we release any unclaimed spots.'
      : `${reminder} We’ll hold your ${solo ? 'spot' : 'spots'} until the cutoff.`;
    field('reservation').textContent = `${hold} After that, we can only let you in if there’s room for ${party}.`;
    field('instructions').textContent = solo
      ? 'Show this code to a volunteer and wait for them to confirm you’re checked in.'
      : 'Meet up before you get in line. You’ll check in together with this one code. Show it to a volunteer and wait for their go-ahead.';
  } else {
    field('reservation').textContent = when
      ? 'That’s when we release unclaimed spots and can start letting people in from the waitlist.'
      : `${reminder} We can only let people in from the waitlist once we release unclaimed spots at the cutoff.`;
    const arrival = solo ? 'Show this code to a volunteer at the door.' : 'Come to the door together and show this code to a volunteer.';
    field('instructions').textContent = `${arrival} If there’s room for ${party}, you can check in for free.`;
  }
}

function render({ status, groupSize: size, checkedInAt, selectedCutoffAt }) {
  const selected = status === 'selected';
  const used = Boolean(checkedInAt);
  const solo = size === 1;
  const count = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'][size] ?? String(size);
  const party = solo ? 'you' : size === 2 ? 'both of you' : `all ${count} of you`;
  const listed = solo ? 'You’re' : size === 2 ? 'You’re both' : `All ${count} of you are`;
  const state = used ? 'used' : status;
  const { title, label, door } = headings[state];
  page.dataset.state = state;
  field('heading').textContent = title;
  field('door').textContent = door;
  field('group').textContent = `${label} · ${solo ? '1 person' : size + ' people'}`;
  field('intro').textContent = used ? 'This code has already been used for admission.' : selected
    ? `You’re in! We’ve saved ${solo ? 'a spot' : 'spots'} for ${party}.`
    : `${listed} on the list. This code doesn’t guarantee admission.`;
  field('arrival').hidden = used;
  field('public').hidden = selected || used;
  if (!used) showArrival(selected, solo, party, selectedCutoffAt);
  const bands = solo ? 'wristband' : 'wristbands';
  const reentry = used ? `Show your ${bands} at the door.` : `${selected ? 'Once you’re in' : 'If you get in'}, keep your ${bands} on.`;
  field('bands').textContent = `${reentry} You can come back in as long as there’s room.`;
  const guide = solo ? 'Before you go' : size === 2 ? 'For both of you' : 'What to share with your group';
  field('guide').textContent = used ? 'Hot Spot reminders' : guide;
  field('share').hidden = solo || used;
  const share = selected ? 'Share these reminders with' : 'If you’re planning to try for the Hot Spot, share these reminders with';
  field('share').textContent = `${share} ${size === 2 ? 'the person coming with you.' : 'your group before you leave home.'}`;
  field('manage').textContent = solo ? 'Manage your entry ↗' : 'Manage your group ↗';
  field('card').hidden = false;
}

async function load() {
  try {
    if (!credential) throw new Error('Open the group QR link from your results email, or request a private link to your entry.');
    const { pass } = await request('/api/pass', { method: 'POST', body: { ticket: credential } });
    if (!field('image').src) {
      const scan = new URL('../check-in/', location.href);
      scan.hash = `ticket=${credential}`;
      const qr = qrcode(0, 'M');
      qr.addData(scan.href);
      qr.make();
      field('save').href = field('image').src = qr.createDataURL(5, 20);
    }
    render(pass);
    status(feedback, '');
  } catch (error) { status(feedback, message(error), 'error'); }
}
load();
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
// Opening a second pass in the same tab can change only the fragment.
window.addEventListener('hashchange', () => { if (hasTicket()) location.reload(); });
