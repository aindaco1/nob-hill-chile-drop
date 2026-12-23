// The signed-in entry and the private pass share one result card.
const page = document.querySelector('[data-pass-page]');
const field = name => page.querySelector(`[data-pass-${name}]`);
const openPass = page.querySelector('[data-owner-pass-link]');
const headings = {
  selected: { title: openPass ? 'You’re in!' : 'Your Hot Spot pass.', label: 'Free admission', door: 'Checking in' },
  waitlisted: { title: openPass ? 'You’re on the waitlist.' : 'Hot Spot waitlist.', label: 'Waitlist only', door: openPass ? 'Trying for the Hot Spot?' : 'How the waitlist works' },
  used: { title: 'You’re checked in.', label: 'Checked in', door: 'Coming back in?' }
};

function cutoffTime(timestamp) {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone: page.dataset.timezone, month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit'
  });
  const parts = Object.fromEntries(format.formatToParts(timestamp).map(({ type, value }) => [type, value]));
  return `${parts.hour}:${parts.minute} ${parts.dayPeriod === 'AM' ? 'a.m.' : 'p.m.'} Mountain Time on ${parts.month} ${parts.day}`;
}

function showArrival(selected, solo, party, cutoff) {
  const when = cutoff ? cutoffTime(cutoff) : '';
  const reminder = openPass ? 'Check your pass before you head out.' : 'Check back here before you head out.';
  field('cutoff').textContent = when
    ? `${selected ? 'Check in before' : 'Stop by after'} ${when}.`
    : 'We haven’t set the reservation cutoff yet.';
  if (selected) {
    const release = openPass ? 'That’s when we release unclaimed spots.' : 'At the cutoff, we release any unclaimed spots.';
    const hold = when ? release : `${reminder} We’ll hold your ${solo ? 'spot' : 'spots'} until the cutoff.`;
    field('reservation').textContent = `${hold} After that, we can only let you in if there’s room for ${party}.`;
    field('instructions').textContent = solo
      ? `Show ${openPass ? 'your QR code to a volunteer at the door' : 'this code to a volunteer'} and wait for them to confirm you’re checked in.`
      : 'Meet up before you get in line. You’ll check in together with this one code. Show it to a volunteer and wait for their go-ahead.';
  } else {
    field('reservation').textContent = when
      ? 'That’s when we release unclaimed spots and can start letting people in from the waitlist.'
      : `${reminder} We can only let people in from the waitlist once we release unclaimed spots at the cutoff.`;
    const code = openPass ? 'your waitlist code' : 'this code';
    const arrival = solo ? `Show ${code} to a volunteer at the door.` : `Come to the door together and show ${code} to a volunteer.`;
    field('instructions').textContent = `${arrival} If there’s room for ${party}, you can check in for free.`;
  }
}

function introduction(selected, size, party) {
  const solo = size === 1;
  const who = party[0].toUpperCase() + party.slice(1);
  if (openPass) {
    if (selected) return `${who} get to watch the chile drop up close from the Hot Spot at ${page.dataset.venue}.`;
    const list = solo ? 'This code confirms your place on the waitlist.' : `This waitlist code covers ${party}.`;
    return `${list} It doesn’t guarantee Hot Spot admission.`;
  }
  if (selected) return `You’re in! We’ve saved ${solo ? 'a spot' : 'spots'} for ${party}.`;
  const listed = solo ? 'You’re' : size === 2 ? 'You’re both' : `${who} are`;
  return `${listed} on the list. This code doesn’t guarantee admission.`;
}

export function renderPass({ status, groupSize: size, checkedInAt, selectedCutoffAt, qrDataUrl, url }) {
  const selected = status === 'selected';
  const used = Boolean(checkedInAt);
  const solo = size === 1;
  const count = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'][size] ?? String(size);
  const party = solo ? 'you' : size === 2 ? 'both of you' : `all ${count} of you`;
  const state = used ? 'used' : status;
  const { title, label, door } = headings[state];
  page.dataset.state = state;
  field('heading').textContent = title;
  field('door').textContent = door;
  field('group').textContent = `${label} · ${solo ? '1 person' : size + ' people'}`;
  field('intro').textContent = used ? 'This code has already been used for admission.' : introduction(selected, size, party);
  field('arrival').hidden = used;
  field('instructions').hidden = used;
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
  if (openPass) {
    page.classList.add('pass-page');
    page.querySelector('[data-entry-eyebrow]').hidden = true;
    page.querySelector('[data-owner-eyebrow]').hidden = false;
    page.querySelector('[data-owner-title]').textContent = solo ? 'Your entry' : 'Your group’s entry';
    field('image').src = qrDataUrl;
    openPass.href = url;
    openPass.textContent = !selected && !used ? 'Open your waitlist pass ↗' : solo ? 'Open your pass ↗' : 'Open your group pass ↗';
  } else {
    field('manage').textContent = solo ? 'Manage your entry ↗' : 'Manage your group ↗';
  }
  field('card').hidden = false;
}
