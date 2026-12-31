# Architecture and source map

[Documentation index](../README.md) · Contract details: [API](API.md) · Behavior: [Drawing](DRAWING.md)

## Runtime boundaries

```mermaid
flowchart LR
  Source[Liquid templates + event YAML + assets] --> Build[Jekyll + Platform minifier]
  Build --> Pages[GitHub Pages static files]
  Pages --> Browser[Visitor or organizer browser]
  Browser -->|JSON + Origin; private routes use Bearer| Worker[Cloudflare Worker]
  Worker <--> D1[(D1 entries, tokens, drawing, outbox)]
  Cron[Cloudflare cron triggers] --> Worker
  Worker -->|Encrypted outbox decrypted for send| Resend[Resend]
  Resend --> Inbox[Guest or organizer inbox]
  Inbox -->|Single-use link with fragment token| Browser
```

Pages contains no database, secrets or server-side application runtime. The Worker owns validation, eligibility, permissions and drawing state. Hiding a button is not authorization. Pages and the Worker have separate deployment lifecycles.

## Where to make changes

| Area | Source |
| --- | --- |
| Public facts, labels, navigation, FAQ | [`_data/event.yml`](../_data/event.yml) |
| Hosting, API URL, indexing, cache version | [`_config.yml`](../_config.yml) |
| Homepage structure | [`index.html`](../index.html) |
| The old and new Chile | [`chile.html`](../chile.html), [self-hosted photos, sketch, video and captions](../assets/chile/) |
| Partners | [`partners.html`](../partners.html) renders the `partners` list from [`_data/event.yml`](../_data/event.yml) with [local logos](../assets/partners/) |
| Venue map | Native OpenStreetMap iframe in [`index.html`](../index.html); address/URLs in [`_data/event.yml`](../_data/event.yml); frame and color treatment in [`assets/css/main.scss`](../assets/css/main.scss) |
| Shared page chrome and metadata | [`_layouts/default.html`](../_layouts/default.html), [`_includes/head.html`](../_includes/head.html) |
| Entry form and shared hours | [`_includes/entry-form.html`](../_includes/entry-form.html), [`_includes/hot-spot-hours.html`](../_includes/hot-spot-hours.html) |
| Visual system, responsive layout, animation CSS | [`assets/css/main.scss`](../assets/css/main.scss) |
| Falling photographic chile decoration | [`_includes/falling-chiles.html`](../_includes/falling-chiles.html), opted in by homepage front matter; shared lifecycle in `main.js`, CSS rotation/vertical translation reuse the existing WebP |
| Countdown, animation lifecycle, cursor, video | [`assets/js/main.js`](../assets/js/main.js) |
| Form security | [`assets/js/turnstile.js`](../assets/js/turnstile.js), [`_includes/turnstile.html`](../_includes/turnstile.html), [`api/src/turnstile.js`](../api/src/turnstile.js); Cloudflare Siteverify before registration/staff login side effects |
| Public registration | [`assets/js/entry.js`](../assets/js/entry.js) |
| Homepage media and public config refresh | [`assets/js/hero-media.js`](../assets/js/hero-media.js), [`assets/js/entry.js`](../assets/js/entry.js) |
| Recording-consent copy and reusable checkbox | [`_data/event.yml`](../_data/event.yml), [`_includes/media-consent.html`](../_includes/media-consent.html) |
| Private entry page | [`entry.html`](../entry.html), [`assets/js/manage-entry.js`](../assets/js/manage-entry.js) |
| Selected and waitlisted results on the entry and pass pages | [Shared pass markup](../_includes/group-pass.html) and [presentation logic](../assets/js/pass-view.js). Each page handles its own credentials and QR source. |
| Group passes and volunteer door | [`api/src/tickets.js`](../api/src/tickets.js), [`api/src/door.js`](../api/src/door.js), [`pass.html`](../pass.html), [`check-in.html`](../check-in.html), `assets/js/pass.js`, `check-in.js`, `admin-door.js`; [behavior and API](CHECK_IN.md) |
| Organizer UI | [`admin.html`](../admin.html), [`assets/js/admin.js`](../assets/js/admin.js) |
| Organizer access management | [`api/src/admin-access.js`](../api/src/admin-access.js), [`_includes/admin-access.html`](../_includes/admin-access.html), [`assets/js/admin-access.js`](../assets/js/admin-access.js) |
| Browser API wrapper, token handling, status helpers | [`assets/js/api.js`](../assets/js/api.js) |
| Public rules and privacy notice | [`drawing-rules.html`](../drawing-rules.html), [`hot-spot-rules.html`](../hot-spot-rules.html), [`privacy.html`](../privacy.html) |
| Canonical illustration | [`assets/art/chile-sign.svg`](../assets/art/chile-sign.svg) |
| Asset/font/calendar generation | [`scripts/prepare-assets.mjs`](../scripts/prepare-assets.mjs) |
| Social image generation | [`api/src/share-card.js`](../api/src/share-card.js), [`share-template.js`](../api/src/share-template.js), [`share-renderer.js`](../api/src/share-renderer.js); [`scripts/render-social.mjs`](../scripts/render-social.mjs) generates the timeless fallback from the same template |
| Local static server | [`scripts/serve.mjs`](../scripts/serve.mjs) |
| Request handling, auth and state transitions | [`api/src/worker.js`](../api/src/worker.js) |
| Random order and capacity calculation | [`api/src/drawing.js`](../api/src/drawing.js) |
| Outbox encryption, dispatch and reports | [`api/src/mail.js`](../api/src/mail.js) |
| Branded email layout and access links | [`api/src/email-templates.js`](../api/src/email-templates.js), [result messages and shared rules](../api/src/result-email.js), [QR attachments and cutoff formatting](../api/src/tickets.js) |
| Database schema | [`api/migrations/0001_drawing.sql`](../api/migrations/0001_drawing.sql), [`0002_media_consent_and_display.sql`](../api/migrations/0002_media_consent_and_display.sql) |
| Worker infrastructure | [`api/wrangler.toml`](../api/wrangler.toml) |
| CI and Pages release | [`.github/workflows/pages.yml`](../.github/workflows/pages.yml) |

## Shared Platform and generated files

The submodule at `shared/dust-wave-platform` is pinned by Git and [platform.json](../platform.json). Current consumers use:

| Package | Reuse |
| --- | --- |
| `site-shell` | Browser navigation |
| `design-core` | Layout/design mixins |
| `build-core` | CSS/JS asset minification |
| `test-core` | Consumer-pin and browser rendering assertions |
| `admin-shell` | Browser API client and accessible confirmation-dialog control; event-specific roles, routes and authorization remain here |
| `worker-core` | Email normalization, tokens/hashes, bounded request/response parsing, email preparation, outbox IDs/retries and Resend failure classification |

`npm run build` first copies font files/licenses and the shared navigation/API modules, then generates `event.ics`, builds Jekyll into `_site`, and minifies assets there. These copied outputs are ignored by Git. `scripts/prepare-share.mjs` also derives the Worker's ignored public event/art payload from YAML and the canonical SVG; Wrangler runs it before bundling. The public PNG route uses the same countdown calculation as the website, bundled fonts/art and Pool's resvg rendering pattern, without D1 or external fetches. The timeless fallback PNG is a separate, explicit render step and is committed when updated. Edit the source SVG/template, not the generated image, for art changes.

The site has no runtime React/Vue framework. Keep reusable primitives in Platform and event-specific behavior here. Store RSVP/cart modules are not connected to the drawing.

## Database model

The schema supports **one event and one drawing**. SQL timestamps are epoch milliseconds unless a field explicitly stores a date string.

| Table | Purpose and invariants |
| --- | --- |
| `settings` | Singleton `id=1` with registration flag, capacity 1–2000, revision, `hero_media` and [`hero_cta`](../api/migrations/0007_homepage_button.sql). Display updates do not advance the drawing revision. |
| `entries` | UUID, unique normalized email, name, group size, nullable city/state-province/country, rules consent version, nullable media-consent version/time, creation/update/verification/deletion timestamps. New entries and owner edits require location and a group size of 1–8. Legacy rows keep null location until supplied by the owner, and null media consent until the owner explicitly agrees during an edit. |
| `tokens` | SHA-256 hashes of link/session tokens, type, subject, expiration and single-use consumption state |
| `admin_access` | Normalized organizer email, active flag and update time; additive migration 0005. Super-admin and protected legacy identities remain in Worker configuration. |
| `rate_limits` | Hashed identity/time buckets and counts; no raw IP/email key |
| `draw_preview` | Singleton immutable UUID, capacity, captured revision and ranked results JSON |
| `drawing` | Singleton committed preview reference and optional publication time |
| `results` | One rank/status per randomly ranked group, with a foreign key to entries |
| `waitlist_additions`, `group_results` | [Migration 0006](../api/migrations/0006_waitlist_additions.sql) stores organizer-approved unranked groups separately. The view combines them with ranked results only once the matching preview is committed. Publication, QR validation and admission use this view. |
| `outbox` | Deduplicated mail jobs, encrypted payload or deferred winner ID, attempts, leases, provider receipt and bounded error evidence |
| `door_settings`, `door_staff`, `door_tokens` | Separate check-in gate/cutoff/revision, approved volunteer access and revocable staff links/sessions; additive migration 0004 |
| `admissions` | One atomic initial-admission record per whole group; actor, timestamp, group size, request ID and admission classification |
| `audit` | Admin action requests, actor and limited identifiers/settings; not a copy of entry records |

Entry insert/delete and changes to size/verification advance the settings revision. Preparation records it, and commit checks it. Related writes use D1 batches so token creation/mail enqueue and result publication/results enqueue stay together. Audit actions ending in `_requested` describe requests; inspect the resulting state before treating them as completed transitions.

See [Drawing](DRAWING.md) for post-preparation erasure: rank/size remain while personal details are anonymized. No automatic global retention purge exists.

## Authentication and privacy

Links carry random tokens in URL fragments (`#token=…`). Browser code removes the fragment before exchanging the token; the server stores token hashes. Successful exchange creates a role-specific Bearer session saved in `sessionStorage`, never a cookie or persistent `localStorage`. UI sign-out clears the browser copy; it does not revoke the server token before expiry. Do not introduce third-party scripts into private link exchange or authenticated workspaces. The requested Turnstile integration loads its official script only on public entry and anonymous staff sign-in screens, after URL fragments have been cleared; it is not loaded when restoring or exchanging a staff session. Leaving an authenticated staff workspace reloads an anonymous document before loading Turnstile, discarding previous private DOM.

Allowed origins are exact origins, not URL prefixes. Private GETs also require an allowed `Origin` header. Bearer auth and current configured/database organizer membership protect private records; CORS alone does not. Super-admin-only roster operations check the configured super-admin identities on the server. All projects on `https://aindaco1.github.io` share an origin, so the project path is not a security boundary.

Entry names/status text are rendered with `textContent`; CSV cells neutralize leading spreadsheet formulas. The API bounds JSON bodies and returns private/no-store responses with noindex and no-referrer headers. Mail payloads use AES-GCM with the job ID authenticated as associated data. Encryption protects queued payloads, not every database column: entry names/emails are available to authorized administration.

Group QR credentials are separately HMAC-signed using `TICKET_SIGNING_KEY`; they never authorize attendance writes or expose contact details publicly. Approved staff must explicitly check a group in. QR rendering and camera decoding run locally without a third-party QR service; see [Check-in](CHECK_IN.md).

No payment/card information is collected. Fonts/art are self-hosted; the optional YouTube video is click-to-load. When organizers choose Channel 26, the homepage loads its third-party iframe immediately, without requesting autoplay. The iframe URL is fixed in event YAML, not accepted from admin API input. The site installs no advertising or analytics cookies; the streaming provider handles its own player requests. GitHub, Cloudflare and Resend process data needed to provide hosting/API/email services. The public [privacy notice](../privacy.html) must stay aligned with implementation.

## Test boundaries

[`api/test/helpers.js`](../api/test/helpers.js) creates an in-memory SQLite database from all numbered migrations in filename order and injects a fake clock/mail transport into `createWorker`. It emulates the D1 methods used here; it is not a remote D1 environment. Browser tests intercept API calls, so their success does not establish production persistence, email delivery or organizer authentication.

Use [Development](DEVELOPMENT.md) for commands and [Operations](OPERATIONS.md) to distinguish local, CI and production verification.

## Public sharing

The home page shares its canonical address. Instagram prepares artwork locally and keeps a separate copy action. The asset preparation script copies Site Shell from the reviewed Platform pin.
