import { escapeIcsText, foldIcsLine } from '../shared/dust-wave-platform/packages/worker-core/src/icalendar.js';
import { build } from 'esbuild';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { parse } from 'yaml';
import './prepare-share.mjs';

await mkdir('assets/fonts', { recursive: true });
const fonts = [['barlow-condensed', '700'], ['dm-sans', '400'], ['dm-sans', '600']];
for (const [family, weight] of fonts) {
  const file = `${family}-latin-${weight}-normal.woff2`;
  await copyFile(`node_modules/@fontsource/${family}/files/${file}`, `assets/fonts/${file}`);
}
for (const family of ['barlow-condensed', 'dm-sans']) {
  await copyFile(`node_modules/@fontsource/${family}/LICENSE`, `assets/fonts/OFL-${family}.txt`);
}
await copyFile('shared/dust-wave-platform/packages/site-shell/src/header-nav-browser.js', 'assets/js/header-nav.js');
await copyFile('shared/dust-wave-platform/packages/admin-shell/src/turnstile-browser.js', 'assets/js/turnstile-browser.js');
await copyFile('shared/dust-wave-platform/packages/admin-shell/src/turnstile.js', 'assets/js/turnstile-options.js');
await copyFile('shared/dust-wave-platform/packages/admin-shell/src/api-client.js', 'assets/js/api-client.js');
await copyFile('shared/dust-wave-platform/packages/admin-shell/src/confirmation-dialog.js', 'assets/js/confirmation-dialog.js');
await copyFile('node_modules/qrcode-generator/dist/qrcode.mjs', 'assets/js/qr-code.js');
await build({ entryPoints: ['node_modules/jsqr/dist/jsQR.js'], bundle: true, format: 'esm', minify: true, outfile: 'assets/js/qr-reader.js' });
await mkdir('assets/vendor-licenses', { recursive: true });
await copyFile('licenses/qrcode-generator.txt', 'assets/vendor-licenses/qrcode-generator.txt');
await copyFile('node_modules/jsqr/LICENSE', 'assets/vendor-licenses/jsqr.txt');
const event = parse(await readFile('_data/event.yml', 'utf8'));
const config = parse(await readFile('_config.yml', 'utf8'));
const siteUrl = `${config.url.replace(/\/$/, '')}${config.baseurl || ''}/`;
const timestamp = date => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
const start = new Date(event.drop_at);
// The calendar marks only the drop, not an invented arrival time.
const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Nob Hill Chile Drop//Event//EN', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT', 'UID:nob-hill-chile-drop-2027@dustwave.xyz', 'DTSTAMP:20261028T000000Z', `DTSTART:${timestamp(start)}`, `DTEND:${timestamp(new Date(start.getTime() + 60000))}`, `SUMMARY:${escapeIcsText(event.name + ' — midnight drop')}`, `LOCATION:${escapeIcsText(event.venue + ', ' + event.location)}`, `DESCRIPTION:${escapeIcsText(`The chile drops at midnight Mountain Time. The Hot Spot opens at ${event.access.opens_label}; alcohol sales stop at ${event.access.alcohol_ends_label} Mountain Time. Hot Spot admission requires a selected group QR or volunteer-approved waitlist admission after the reservation cutoff. Whole groups check in together.`)}`, `URL:${siteUrl}`, 'END:VEVENT', 'END:VCALENDAR'];
await writeFile('event.ics', lines.map(foldIcsLine).join('\r\n') + '\r\n');

await mkdir('assets/share', { recursive: true });
for (const file of ['share-links-browser.js', 'share-bar-browser.js', 'share-icons.svg', 'share-bar.css']) {
  await copyFile('shared/dust-wave-platform/packages/site-shell/src/' + file, 'assets/share/' + file);
}
