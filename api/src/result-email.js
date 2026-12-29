import { action, emailDocument, escapeHtml, paragraph } from './email-templates.js';
import event from './generated/share-data.json' with { type: 'json' };

const { address, contact_email, date, venue } = event;
const opens = `${event.opens_label} Mountain Time`;
const rules = [
  ['Pack light for the Hot Spot.', 'Security may check any bag. Leave outside drinks, folding chairs, other seating and wagons at home. No weapons, open flames, fireworks or sparklers. Please skip the confetti, confetti cannons, streamers and party poppers, too.'],
  ['It’s a family-friendly celebration.', 'Children 12 and under need adult supervision. Pets need to stay home. Service animals are welcome.'],
  ['Buying alcohol?', `You’ll need to be 21 or older and bring an unexpired government-issued photo ID with your birth date. Drinks cost extra. Alcohol sales end at ${event.alcohol_ends_label} Mountain Time.`],
  [`We’re guests at ${venue}.`, 'Stay in the event area, keep exits clear and follow directions from staff and security. No smoking or vaping. If you’re visibly intoxicated, you can’t enter or stay. Security may turn you away or ask you to leave for aggressive, disruptive or inappropriate behavior.'],
  ['You might be on camera.', 'We may photograph, film or livestream the celebration and use those images and recordings to promote the Chile Drop. Please read the full Hot Spot rules and recording notice before you come.']
];

function link(url, label) {
  return `<a href="${escapeHtml(url)}" style="color:#101921;font-weight:bold;text-decoration:underline">${escapeHtml(label)}</a>`;
}

function qrCard(label, instruction) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="margin:24px 0;border:1px solid #cad0bc;background-color:#ffffff;color:#101921">
<tr><td align="center" style="padding:20px 12px">
<p style="margin:0 0 16px;font-size:16px;line-height:1.5;font-weight:bold">${escapeHtml(label)}</p>
<img src="cid:group-qr" alt="Your Hot Spot QR code" width="280" height="280" style="display:block;max-width:100%;height:auto;image-rendering:pixelated">
<p style="margin:16px 0 0;font-size:16px;line-height:1.5">${escapeHtml(instruction)}</p>
</td></tr></table>`;
}

export function resultMessage({ name, group_size: size, status }, passUrl, cutoff) {
  const selected = status === 'selected';
  const solo = size === 1;
  const count = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'][size] ?? String(size);
  const party = solo ? 'you' : size === 2 ? 'both of you' : `all ${count} of you`;
  const subject = selected ? 'You’re in! Your Hot Spot pass for the Nob Hill Chile Drop'
    : `${solo ? 'You’re' : 'Your group is'} on the Hot Spot waitlist — Nob Hill Chile Drop`;
  const title = selected ? 'See you at the Hot Spot!' : 'You’re on the Hot Spot waitlist';
  const preview = !selected ? 'You can watch the drop for free from the public viewing areas. Here’s how the waitlist works.'
    : solo ? 'Your free admission pass and details for New Year’s Eve are inside.'
    : `One QR code covers ${party}. Meet up before you get in line.`;

  // Keep the two formats in the same order, including instructions when images are blocked.
  const text = [], html = [];
  function add(copy, markup = paragraph(copy)) {
    text.push(copy);
    html.push(markup);
  }
  function heading(label) {
    add(label, `<h2 style="font-size:21px;line-height:1.3;margin:24px 0 12px;color:#101921">${escapeHtml(label)}</h2>`);
  }
  function lead(label, copy) {
    add(`${label} ${copy}`, paragraph(copy, label));
  }

  add(name ? `Hi ${name},` : 'Hello,');
  if (selected) {
    const who = party[0].toUpperCase() + party.slice(1);
    add(`We drew your name! ${who} get to watch the chile drop up close at ${venue} this New Year’s Eve. Admission is free.`);
    lead(`${date} · Doors open at ${opens}.`, `${venue} · ${address.street}, ${address.city}`);
    if (!solo) add(`Pick a place to meet before you get in line. One QR code covers ${party}, so you’ll need to check in together.`);
    const spots = solo ? 'spot' : 'spots';
    const reminder = cutoff ? 'Check your pass for updates before you head out.'
      : 'We’ll post the time on your pass once we’ve set it, so take a look before you head out.';
    lead(`We’re saving your ${spots}.`, `Please check in before ${cutoff || 'the reservation cutoff'}. ${reminder}`);
    lead('Running late?', `At the cutoff, we’ll release any unclaimed spots and start letting people in from the waitlist as space allows. You can still get in with the same pass if there’s room for ${party}.`);
  } else {
    add(`${solo ? 'You weren’t' : 'Your group of ' + count + ' wasn’t'} selected for the Hot Spot, but we’d still love to count down with you in Nob Hill on ${date}.`);
    heading('Where to watch for free');
    add(`You can watch the chile drop at midnight from the public viewing areas along Central Avenue in front of ${venue} or on the adjacent streets. No ticket or QR code needed.`);
    heading('Want to try for the Hot Spot?');
    add(`The Hot Spot opens at ${opens} at ${venue}, ${address.street}. We’ll hold spots for selected guests until the reservation cutoff.`);
    lead('Check your pass before you head out.', cutoff ? `The reservation cutoff is ${cutoff}.` : 'We’ll post the cutoff time there once we’ve set it.');
    lead('After the cutoff,', `we’ll offer any unclaimed spots to people on the waitlist. Come to the door${solo ? '' : ' together'} and show your waitlist QR code to a volunteer. If there’s room for ${party}, we can check you in for free.`);
  }

  const label = `HOT SPOT ${selected ? 'ADMISSION' : 'WAITLIST'} · ${solo ? '1 PERSON' : 'GROUP OF ' + size}`;
  const instruction = !selected ? 'This code confirms your waitlist entry. It does not guarantee Hot Spot admission.'
    : solo ? 'Show this code to a volunteer at the door.' : `Show this code to a volunteer when ${party} are together.`;
  const button = solo ? 'View or save your pass' : 'View or save your group pass';
  add(`${label}\n${instruction}\n${button}\n${passUrl}`, qrCard(label, instruction) + action(passUrl, button));
  const bands = solo ? 'wristband' : 'wristbands';
  add(selected ? `If you step out, keep your ${bands} on. You can come back in as long as there’s room.`
    : `If you get in, keep your ${bands} for re-entry, space permitting.`);

  heading(solo ? 'Before you go' : 'What to share with your group');
  const privacy = 'Keep your pass and QR code private.';
  add(solo ? privacy : privacy + (selected ? ' You can copy this part into the group chat.'
    : ' If you’re thinking of trying at the door, send everyone these reminders.'));

  const rulesUrl = new URL('../hot-spot-rules/', passUrl).href;
  const rulesText = rules.map(([label, copy]) => `${label} ${copy}`).join('\n\n');
  const rulesHtml = rules.map(([label, copy]) => paragraph(copy, label)).join('');
  add(`${rulesText}\n\n${rulesUrl}`, `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 20px;border-left:4px solid #d0ec91"><tr>
<td bgcolor="#ffffff" style="padding:18px 16px;background-color:#ffffff;color:#101921;font-size:16px;line-height:1.6">${rulesHtml}${link(rulesUrl, rulesUrl)}</td></tr></table>`);
  const question = 'Questions about getting in?';
  add(`${question} ${contact_email}`, `<p style="margin:0 0 20px;font-size:16px;line-height:1.6">${question} ${link('mailto:' + contact_email, 'Email the event team')}.</p>`);
  const closing = selected ? 'See you at midnight!' : 'Hope to see you in Nob Hill!';
  const team = 'The Nob Hill Chile Drop team';
  add(`${closing}\n${team}`, `<p style="margin:0 0 20px;font-size:16px;line-height:1.6">${closing}<br>${team}</p>`);
  return { subject, text: text.join('\n\n'), html: emailDocument({ title, preview, body: html.join('') }) };
}
