# Development and validation

[Documentation index](../README.md) · [Source map](ARCHITECTURE.md) · [Release procedures](OPERATIONS.md)

All commands below run from the repository root unless stated otherwise. Shell examples assume macOS/Linux. Never substitute `--remote` into a local test command.

## Setup

Use Git with submodules, Node **26.12.1**, Ruby **3.3** and Bundler to match [CI](../.github/workflows/pages.yml). The API test harness uses `node:sqlite`; older Node versions are not the supported baseline. Dependencies are locked in `package-lock.json` and `Gemfile.lock`; use the lockfiles instead of updating packages as part of setup.

For a new checkout:

```sh
git clone --recurse-submodules https://github.com/aindaco1/nob-hill-chile-drop.git
cd nob-hill-chile-drop
bundle install
npm ci
npx playwright install chromium
```

For an existing checkout, inspect its changes, then initialize the pinned dependency if needed:

```sh
git status --short
git submodule update --init --recursive
git submodule status
```

No Cloudflare/Resend credentials are needed for the static build or automated tests. `api/package.json` has scripts but no separate dependency installation; tooling comes from the root install.

## Build and preview

```sh
npm run dev
```

Open [localhost](http://127.0.0.1:4173/). The local server and browser tests read the base path from `_config.yml`; the custom-domain build uses the root `/`. `dev` builds once and serves `_site` with no-store caching; it does not watch sources. In another terminal, run `npm run build` after an edit, then refresh. Stop the server with Ctrl-C.

`npm run build` prepares generated assets, runs Jekyll and minifies built CSS/JS. Do not invoke Jekyll alone on a fresh checkout: fonts, shared modules and `event.ics` must be prepared first. Files in `_site`, copied fonts/licenses, `assets/js/header-nav.js`, `assets/js/api-client.js` and `event.ics` are generated and ignored.

The default preview points at the production API. Browser API calls from localhost, including the config fetch, are blocked by production CORS, so entry remains unavailable. The public read-only routes can still be inspected with curl. This is expected. Do not add localhost to the production allowlist to make a test pass.

### Photographic chile decoration

[`assets/art/chile-photo-cutout.webp`](../assets/art/chile-photo-cutout.webp) is the transparent photographic asset used by the falling header/hero and Questions/footer backgrounds. It was derived with the built-in imagegen tool from the organizer-supplied nighttime event photo `671202047_18131021524515970_346734437032965875_n.jpg` on November 4, 2026. It is an imagegen extraction, not an untouched pixel crop. The generated PNG was exported to a 640 × 427 WebP (23,358 bytes), retaining alpha. The full source photo is not published. CSS rotates the unchanged asset upright and animates its vertical position in the falling backgrounds; it does not replace the original hero SVG or cursor. The former static Hot Spot repeat was removed at the organizer’s request; that section has a plain dark background.

Edit prompt:

> Use case: background-extraction. Edit target: the supplied square nighttime photo. Extract ONLY the small illuminated red chile with its mint-green stem from the upper-left portion of the photo. Preserve that exact chile's silhouette, proportions, diagonal orientation (point toward lower left, stem toward upper right), red glow, and photographed light texture. Remove all black sky, wires/supports, streetlamp, buildings, and all lettering. Do not redesign it into a different pepper or illustration. Output a single isolated chile centered on a genuinely transparent canvas, with modest transparent padding and no added text, objects, shadows, or backdrop. This is a small repeating decorative website background asset.

Keep the decorative layer out of the accessibility tree and pointer interaction, preserve the opaque form background, and inspect text contrast and forced-colors behavior after changing its opacity or scale.

## Safe service testing

Use the API fixture for complete entry, authentication, drawing and mail flows:

```sh
npm --prefix api test
```

[`api/test/helpers.js`](../api/test/helpers.js) creates an in-memory SQLite database, fake clock and stub mail provider. It does not send email or use production D1. Add cases there for behavior changes; never replace the stub transport with production fetch/credentials.

For a local Workers-runtime check, apply the schema locally and explicitly disable email credentials:

```sh
npx wrangler d1 migrations apply nob-hill-chile-drop --local --config api/wrangler.toml
CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV=false npx wrangler dev \
  --config api/wrangler.toml --local --ip 127.0.0.1 --port 8787 \
  --var ALLOWED_ORIGINS:http://127.0.0.1:4173 \
  --var PUBLIC_SITE_URL:http://127.0.0.1:4173 \
  --var RESEND_API_KEY: --var OUTBOX_ENCRYPTION_KEY:
```

Use a checkout without production `.dev.vars`/`.env` files. The explicit empty credential overrides are intentional. Wrangler persists local D1 under ignored `api/.wrangler/`; `--local` disables remote bindings. From a second terminal:

```sh
curl --fail --silent http://127.0.0.1:8787/health
curl --fail --silent http://127.0.0.1:8787/api/config
```

Expect `ok: true`, `emailConfigured: false` and effective `registrationOpen: false`. Mail readiness gates entry even though the initial database registration flag is open. This checks runtime/schema loading, not a working email flow. A local Worker with real email credentials can still send real messages; `--local` is not an outbound network sandbox.

To preview the browser against that local service, create an ignored Jekyll override:

```sh
mkdir -p work
cat > work/local.yml <<'YAML'
api_base: http://127.0.0.1:8787
YAML
node scripts/prepare-assets.mjs
bundle exec jekyll build --config _config.yml,work/local.yml
node scripts/serve.mjs
```

The form should remain closed in this mail-disabled mode. Stop any server already using port 4173 first, after checking it belongs to this checkout. `npm run build` restores the normal production API configuration. There is no standalone local inbox or full staging environment configured; the injected test fixture is the supported no-mail full-flow harness.

## Verification commands

| Command | What it establishes |
| --- | --- |
| `npm run test:content` | Event constraints, Platform pin, public-build exclusions |
| `npm --prefix api test` | Selection/auth/state/mail/privacy behavior against isolated SQLite and stub transport |
| `npm run build` | Source/assets compile to the static site |
| `npm run test:browser` | Playwright Chromium checks against the **existing** build; build first |
| `npm test` | Content tests, API tests, build, then browser tests |
| `npm run api:check` | Wrangler bundles the Worker into ignored `work/worker`; no deployment |

The baseline at application commit `3b45b14` contains 3 content tests, 23 API tests and 11 browser tests. Counts may change; passing assertions matter more than a fixed total. API coverage includes unbiased ranking, whole-group stopping, verification races, immutable preparation, idempotent publication, bounded mail retries, privacy erasure and CSV safety.

Browser coverage includes root-path assets, responsive overflow, the above-fold hero, mocked entry/admin flows, closed/error states, keyboard navigation, motion controls, axe checks, 200% text enlargement, midnight countdown behavior and no-JavaScript information access. The hero matrix includes 320×568, 375×667, 390×844, 768×1024, 1024×768, 1280×720, 1366×768 and 1440×900.

When comparing paused animation times, wait for both `playState: paused` and the animation's `ready` promise before taking the baseline. CSS can report paused while the compositor still has a pending frame; sampling earlier makes exact-time assertions intermittent in CI.

The OpenStreetMap iframe is stubbed in browser tests to keep CI independent of the map service. For map changes, inspect the real embed separately on desktop and small phones: verify the Hotel Zazz marker, street-label contrast, zoom controls, attribution and larger-map fallback. Keep address/URLs in `_data/event.yml`, preserve lazy loading and a working Referer header, and update the privacy notice if the provider changes. Do not infer event boundaries, parking or street access from the neighborhood map.

The November 4 additions cover required/versioned recording consent, legacy-entry migration preservation, consent-contract release gaps, authenticated display changes after drawing lock/publication, player replacement/removal and retention during config outages. Entry-field reflow checks include field-level overflow at 200% text on 320px and 375px screens. The compact entry card pairs email/group size and city/state only when there is enough space: check desktop, narrow tablet cards, wide single-column cards, phones and 200% text; preserve keyboard order and 48px input targets. Small-phone stream checks require a full-width player above the fold; supporting hero copy can continue below it. Rules and stream layouts are checked at 200% text size. The external player is stubbed in repeatable browser tests; actual playback requires a separate read-only browser check.

[`playwright.config.js`](../playwright.config.js) runs Chromium only, starts the static server, and can reuse a local server outside CI. Check that a reused server serves this checkout rather than stale `_site` content. Failed-test traces go under ignored test artifacts. Mocked tests do not establish actual email delivery, production storage or physical-device acceptance. Visually inspect layout changes on desktop/mobile; check Safari/WebKit separately when relevant.

## Email previews

Run `node scripts/preview-emails.mjs` to write six HTML previews and matching plain-text messages into ignored `work/email-previews/`. Open its `index.html` locally. The script uses in-memory SQLite, synthetic guests and stub transport; it does not contact Resend. Action links use a reserved `example.test` domain. CID QR attachments are replaced with data URLs only in the standalone preview, not in outgoing messages.

Edit access-link copy and the shared shell in `api/src/email-templates.js`, result copy in [`api/src/result-email.js`](../api/src/result-email.js), and weekly-report content in `api/src/mail.js`. Keep the shared reminders aligned with [Hot Spot rules](../hot-spot-rules.html) and free of private links. The Worker build reads hours, venue address and the public contact from event YAML. The ticket module still handles cutoff formatting and QR attachments.

Check solo guests, pairs and larger groups with and without a cutoff in both HTML and plain text. Preserve meaningful subjects, descriptive action links and explicit admission/waitlist wording. Keep link deadlines in sync with token/outbox expiry. Run the required `npm test` and `npm run api:check`. Focused checks are `node --test api/test/email.test.js` and `npx playwright test tests/e2e/email.spec.js` after a build.

Browser coverage checks all six templates at desktop, 375px and 320px widths, 200% text, keyboard focus, contrast/accessibility and absence of remote asset requests. This is Chromium evidence, not Gmail, Outlook, Apple Mail, automatic dark-mode inversion or inbox-placement testing. Real sends require a separately authorized recipient; never use real guest mail as a test.

## Editing content and assets

### Search metadata

[`_includes/head.html`](../_includes/head.html) computes each page's title and description once for search, Open Graph and Twitter. The homepage title derives the event year from `_data/event.yml`; `_config.yml` supplies its description. Public rules/privacy pages supply their own `description` front matter. Canonicals and sitemap URLs use `absolute_url`, preserving the configured origin/base path.

The homepage alone includes [`event-schema.html`](../_includes/event-schema.html). Its Event JSON-LD describes public viewing using the existing event name/date, venue, viewing copy and structured `visit.address` fields in `_data/event.yml`; the visible venue address uses those same fields. The date is December 31 without a start hour: only the Hot Spot's opening time is confirmed, and that is not the start of general public viewing. The midnight drop/countdown retains its precise Mountain Time instant. Do not invent an end time, performers, ticket offers or guaranteed Hot Spot admission. The schema image uses the timeless PNG; social cards retain the current countdown endpoint. See [Google's event guidance](https://developers.google.com/search/docs/appearance/structured-data/event).

Keep public pages crawlable and private pages `noindex`/outside the sitemap. Validate initial HTML metadata and JSON-LD with `npm test`, then check deployed HTML, canonical redirects and the public sitemap. Search Console submission and actual search inclusion/rich results are separate from a successful release.

### Content change checklist

| Change | Files/checks |
| --- | --- |
| Copy, hours, venue, navigation, FAQ | `_data/event.yml`; inspect rendered page and rules/hours includes |
| Footer social links | Edit the URLs in `_data/event.yml`. Check that social navigation wraps independently of the legal links. |
| Partners | Edit the ordered `partners` list in [event.yml](../_data/event.yml). Each entry needs a display `name`, an HTTPS `url` and a `logo` filename without the extension. Store the supplied logo as a metadata-free WebP in [assets/partners/](../assets/partners/). Check the link and logo on the dark background. |
| New date/edition/venue | Also search `api/src/worker.js`, `api/src/mail.js`, `api/src/email-templates.js`, `api/src/tickets.js`, `scripts/prepare-assets.mjs`, `_config.yml`, rules, tests and docs for old values |
| Drawing rules | Public rules/FAQ/form, Worker consent version and validation, algorithm/tests, API and Drawing guides must agree |
| Falling photo backdrops | `_includes/falling-chiles.html`, homepage `chile_backdrops` flag, `_layouts/default.html`, `assets/css/main.scss`, existing lifecycle in `assets/js/main.js`. Keep all decorative layers non-interactive and hidden from assistive technology. Check vertical stem-up motion, synchronized pause (including stream mode), per-section visibility, reduced motion/no-JS stills and forced colors. |
| Artwork | `assets/art/chile-sign.svg`; verify hero, mouse cursor and social card |
| The Chile | [`chile.html`](../chile.html) uses `chile` in `_data/event.yml` for the introduction and dated construction photos. Keep web copies in [`assets/chile/`](../assets/chile/) free of camera/location metadata. The 18.6-second courtyard excerpt uses native controls, a poster and English WebVTT captions. Check playback, seeking and caption timing when replacing it. |
| Homepage film | Approved `film.youtube_id`; adjust the content test that currently asserts it is empty; verify click-to-load and consent/privacy wording |
| Entry fields and group-size limit | `_data/event.yml` `entry_form`, shared location include, entry/edit forms and scripts, Worker validation/status/admin/export/erasure, additive migration, API/Drawing/Privacy guides. Keep form version and max size aligned in YAML and Worker. Test required location, 1–8 boundaries, migration preservation, safe CSV and erasure. |
| Hot Spot rules and recording consent | `hot-spot-rules.html`, `_data/event.yml` `media_consent`, shared checkbox include, Worker consent versions, API/Drawing/Privacy guides. Version material notice changes in YAML and Worker together. Do not backfill existing entrants' consent. |
| Homepage Channel 26 stream | `_data/event.yml` `stream`, `assets/js/hero-media.js`, public config refresh in `entry.js`, separate admin display form and Worker endpoint. Exercise animation → stream → animation, config outages and drawing-locked saves with mocked APIs/player. |
| Homepage button | `_data/event.yml` supplies the button labels and guest directions. The keys in `hero.buttons` match section IDs in `index.html` and allowed choices in the [display API](API.md#organizer-routes). Check the static fallback, live updates, keyboard focus and form removal with the isolated browser tests. |
| CSS/JS release | Bump `_config.yml` `asset_version` when needed to invalidate cached assets |
| Domain/API origin | Follow the coordinated cutover checklist in Operations |

Not all event facts are centralized yet: the API config and email text have hardcoded 2026/2027 details; the calendar generator hardcodes its UID, timestamp and public URL. The generated calendar marks the **one-minute midnight drop**, with opening/alcohol hours in its description. A date change must update all affected surfaces; editing YAML alone is insufficient.

Regenerate the committed social image after relevant art/headline/date changes:

```sh
node scripts/prepare-assets.mjs
npm run social:render
```

Review `assets/art/social-card.png` before committing it. Preserve font licenses and avoid importing unapproved Instagram photos.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Missing shared module/font | Initialize submodule, `npm ci`, then `npm run build` |
| `node:sqlite` import failure | Use the CI Node version |
| Bundler/Jekyll error | Check Ruby/Bundler and install the locked gems; do not broadly update dependencies to bypass setup |
| Browser install missing | `npx playwright install chromium`; Linux CI uses `--with-deps` |
| Old layout after editing | Rebuild; confirm server checkout and subpath; inspect asset version |
| Local entry CORS failure | Expected for production API; use mocks or the local API override above |
| `EADDRINUSE` on 4173/8787 | Identify the owning process; stop only the test server you own |
| iCloud read or npm `ETIMEDOUT` | Check whether files are offloaded (`dataless` in `ls -lO`). Download/keep the project locally or use a non-iCloud clone at the exact commit, carrying over reviewed uncommitted changes. Never interpret a partial copy as authoritative |

## Keeping the handbook current

Update docs in the same commit as the relevant behavior. Check Markdown links, command names, file paths, configuration keys and known limitations. Keep dated production observations in Project distinct from durable procedures; do not mark email delivery, private administration or deployment verified without evidence for that surface.

## Group QR and door changes

Read [Check-in](CHECK_IN.md). Event admission wording starts in `_data/event.yml` and `_includes/admission-rules.html`. Keep [result emails](#email-previews), guest copy in `assets/js/pass.js` / `manage-entry.js`, and calendar wording in `scripts/prepare-assets.mjs` consistent with the whole-group arrival, cutoff, waitlist, wristband and public viewing rules.

The [entry page](../entry.html) and [standalone pass](../pass.html) share [one template](../_includes/group-pass.html) and [one renderer](../assets/js/pass-view.js) for both results. Keep the entry session and owner pass lookup in [manage-entry.js](../assets/js/manage-entry.js), and the private pass credential and QR download in [pass.js](../assets/js/pass.js). Format the cutoff in the event time zone, regardless of device location.

Test both results, a cutoff change on tab return, wristband guidance after check-in, the pass link and sign-out. For deployed layout checks, intercept `/api/entries/status`, `/api/entries/pass` and `/api/pass` with synthetic data in an isolated browser and block other API traffic. Never use a guest link for testing.

QR dependencies are pinned in the root lockfile. `prepare-assets.mjs` copies the QR generator, bundles the scanner as a lazy-loaded browser module and copies licenses. Do not edit the generated QR modules/license output. The current Platform minifier does not preserve `import.meta.url`; use the Liquid-rendered body `data-site-base` for subpath-aware QR URL validation.

Run `npm --prefix api test`, `npm test` and `npm run api:check`. `tests/e2e/admission.spec.js` connects the real Worker to isolated SQLite through intercepted browser requests. Its simulated camera frame proves decoding/interface behavior, not physical camera operation. Sample emails use fake transport and do not establish inbox delivery. Never test check-in against real guest records.

## Local cleanup

Keep the canonical checkout, pinned Platform submodule, installed dependencies, browser test tools, local configuration, private credentials and `api/.wrangler/state` for development. Keep one current `_site` preview; rebuild with `npm run build` after source changes. `npm test` can regenerate its test output.

Old screenshots, logs, validation bundles, disposable fixture databases under `work/`, `api/work/` bundles and completed scratch clones can be moved to a recoverable archive after checking Git status and attached worktrees. Preserve any unique scripts/configuration and record original paths in a private cleanup manifest. Do not blanket-clean ignored files: that can remove credentials and local database state. Private backups and remote production/rehearsal databases are outside routine build cleanup.

Remove a remote branch only after confirming that its work is merged or intentionally superseded and that no active checkout needs it. Retain current dependency caches and the latest Pages artifact; superseded dependency caches and obsolete build artifacts can be removed after the exact release is verified.

## Admin access changes

Keep server role policy in `api/src/admin-access.js` and browser presentation in `assets/js/admin-access.js` / `_includes/admin-access.html`. `scripts/prepare-assets.mjs` copies Platform's pinned confirmation-dialog module; edit the source adapter rather than generated assets. Platform deliberately leaves roles and storage to consumers; its passwordless-session coordinator uses a different cookie/CSRF contract and is not substituted for this site's existing Bearer flow.

Use synthetic `SUPER_ADMIN_EMAILS` in the isolated fixture. Cover anonymous, entry, volunteer and ordinary-admin denial; protected roots; normalization; no client role escalation; no mail on grant/revoke; pending-link/session revocation and re-add; concurrent membership changes at login/exchange; check-in integration; and preservation of all older tables. Browser coverage includes hidden controls for ordinary admins, keyboard/cancel/focus behavior of the shared dialog, stale replies after sign-out, small screens and 200% text. Never commit real admin lists, tokens or database exports.

## Countdown share image

`GET /share/countdown.png` is generated by the existing Worker. `assets/js/countdown.js` supplies the pure calculation used by both `main.js` and `api/src/share-template.js`. The template is also used by `npm run social:render` for the committed, timeless fallback. `_includes/head.html` points Open Graph and Twitter image metadata to the public PNG endpoint.

`scripts/prepare-share.mjs` derives the ignored `api/src/generated/share-data.json` from event YAML and the canonical chile SVG. It runs in the Pages asset build, API pretest, and Wrangler custom build. Run Wrangler from the repository root with `--config api/wrangler.toml`, or use the documented npm scripts (which select that directory). Changes to date, timezone, public labels or artwork require both Worker and Pages releases. Regenerate and inspect the fallback after those changes.

`@resvg/resvg-wasm` is pinned to 2.6.2, the renderer used by Pool. `share-renderer.js` manages WASM/resource lifetime; `share-worker.js` bundles WASM and the existing fontsource WOFF2 files, with no runtime font/image downloads. The DM Sans file's internal family is **DM Sans 9pt**, which the SVG must request to avoid a font fallback. This remains a native module/Worker implementation, with no new framework or Platform pin change.

`api/test/share-card.test.js` covers fake-time boundaries, all four units, crawler GET/HEAD/method handling, no DB/network access, bounded same-second reuse, fallback/retry, and real WASM PNG rendering. Browser coverage checks initial HTML metadata and the ticking shared calculation. Inspect the emitted PNGs under ignored `work/share-countdown/`; run the real local Worker as well to verify bundled WASM/fonts. A local test does not establish any social platform's recrawl timing.

## Turnstile checks

The native module `assets/js/turnstile.js` uses Admin Shell’s interaction-only options for entry and staff sign-in. Background checks leave the usual single gap before Submit. The live region announces progress and completion to screen readers. Show the native challenge when needed, and keep errors and Retry visible. Cloudflare can leave a success badge after a manual check.

Keep the host measurable even when empty. The shared ResizeObserver uses the wrapper’s height for spacing and re-renders only when the host crosses the 300px threshold between flexible and compact sizes, clearing the old token. Preserve the dark theme, native iframe and keyboard focus. Never scale or clip the iframe. Check automatic, interactive and failed verification on desktop, tablet, 320×568 and 375×667, including reduced motion and 200% text.

`api/test/turnstile.test.js` exercises actual Worker routes against isolated SQLite with a stubbed Siteverify transport. `tests/e2e/turnstile.spec.js` covers the frontend/Worker contract, token expiry/reset, blocked-script retry, API network failure, responsive widgets and absence of the script from authenticated staff pages. `turnstile-mock.js` is a deterministic provider stand-in, not proof of real Cloudflare rendering/verification. The API fixture supplies synthetic valid challenges for existing tests; pass `autoChallenge: false` for strict browser-contract tests or an explicit `turnstileToken` property for missing/invalid cases.

For a separate real-widget visual check, use Cloudflare's [official test site key](https://developers.cloudflare.com/turnstile/troubleshooting/testing/) only in a local intercepted config response. Keep production API writes blocked and do not change production hostnames or secrets for tests. Dummy-key Siteverify responses do not establish the production hostname/action contract; preserve those checks in production and mock them only in isolated tests. See [widget dimensions](https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/widget-configurations/).
