# API reference

[Documentation index](../README.md) · [Drawing behavior](DRAWING.md) · [Operations](OPERATIONS.md)

Implementation: [`api/src/worker.js`](../api/src/worker.js). Group pass, volunteer and door-admin routes are documented in [Check-in API](CHECK_IN.md#api). Production base: `https://nob-hill-chile-drop-api.jogo.workers.dev`. These routes are unversioned; coordinate browser and Worker releases for contract changes. This is a reference, not permission to mutate production.

## Requests, authentication and responses

- `GET /health` and `GET /api/config` can be read without an Origin header. All other routes require an exact allowed `Origin`, including authenticated GETs. The cutover configuration allows `https://chiledrop.com`, `https://www.chiledrop.com`, and temporarily `https://aindaco1.github.io` (origins only, no paths).
- JSON bodies must be objects with `Content-Type: application/json`, with a maximum body size of 8,192 bytes. Empty draw actions still send `{}`. The deletion route has no JSON body requirement.
- Private requests use `Authorization: Bearer <accessToken>`. Entry and admin tokens are distinct roles. No cookies are used; the browser wrapper sets `credentials: 'omit'` and a 20-second request timeout.
- `OPTIONS` responds 204 for an allowed origin and permits GET, POST, PATCH, DELETE and OPTIONS with Content-Type/Authorization headers. Origin checks are not a substitute for Bearer authorization.
- JSON errors have `{ "error": "Readable message", "code": "machine_code" }`. Internal exceptions become generic 503 `service_error`; no stack, SQL or provider payload is returned.
- Responses use `Cache-Control: private, no-store`, `Vary: Origin`, no-referrer, nosniff and noindex headers. CSV is the sole non-JSON success response.

## Turnstile protection

`POST /api/entries`, `/api/admin/login` and `/api/door/login` require `turnstileToken` (a nonblank string of at most 2,048 characters). The Worker calls Cloudflare Siteverify with an eight-second timeout and no redirects. Success must include an allowed `TURNSTILE_HOSTNAMES` hostname and the matching action: `entry`, `admin_login` or `volunteer_login`. Rate limits still apply. Missing/invalid, expired or provider-rejected reused tokens return 400 `turnstile_failed`; missing configuration or provider/network failure returns 503 `turnstile_unavailable`. Neither case creates entries, auth links or mail jobs. Tokens and provider details are never returned or logged.

The browser refreshes the challenge after every attempted API submission and on expiry, and retains form fields on errors. Tokens expire after five minutes; Cloudflare's replay detection is eventually consistent, so Turnstile is not an application idempotency or identity guarantee. Existing entry uniqueness, auth and outbox protections remain. See [Cloudflare validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/). Private link exchanges, authenticated edits/actions and entry-owner recovery retain their existing contracts.

## Public and entry routes

| Method and route | Auth | Body | Success |
| --- | --- | --- | --- |
| `GET /health` | None | — | 200 `{ok, emailConfigured, ticketsConfigured, turnstileConfigured}`; reads settings and checks mail configuration shape |
| `GET /api/config` | None | — | 200 public settings and event metadata, below |
| `POST /api/entries` | Origin | `{turnstileToken, name, email, city, stateProvince, country, entryFormVersion, groupSize, consent: true, mediaConsent: true, mediaConsentVersion}` | 202 generic acknowledgment; requires `turnstileToken` and queues a verification/access link |
| `POST /api/entries/link` | Origin | `{email}` | 202 same generic acknowledgment whether an entry exists or not |
| `POST /api/entries/verify` | Origin | `{token}` | 200 `{accessToken, expiresAt, entry}` |
| `GET /api/entries/status` | Entry Bearer + Origin | — | 200 `{entry}` |
| `PATCH /api/entries` | Entry Bearer + Origin | `{name, city, stateProvince, country, entryFormVersion, groupSize, consent: true, mediaConsent: true, mediaConsentVersion}` | 200 `{entry}`; only while verified, open and unlocked |

`name` is trimmed, 1–120 characters with control characters rejected. `email` is normalized and validated, at most 254 characters. `groupSize` must be a JSON integer, 1–8 (not a numeric string); `consent` and `mediaConsent` must be literal `true`. `mediaConsentVersion` must match `hot-spot-media-2026-11-04`; missing, false or stale recording agreement fails with 400 before an entry or mail job is created. New entries and owner edits store the version and acceptance time. Duplicate public registration never updates these fields on an existing entry. Email cannot be changed with PATCH.

`city`, `stateProvince` and `country` are required strings, trimmed to 1–120 characters, with control characters rejected. Country defaults to USA only in the browser; the API does not invent missing location values. `entryFormVersion` must match `group-location-2026-11-04`; missing/stale versions receive a 400 refresh instruction. Owner status/verification/edit responses expose the three location fields, `requiredEntryFormVersion` and `maxGroupSize: 8`. Admin entries and CSV include location; public config does not. Legacy location columns remain null until an authenticated owner supplies them. Migration does not change existing eligibility or ranks, and privacy erasure clears all three columns.

The generic acknowledgment intentionally avoids account enumeration:

```json
{
  "ok": true,
  "message": "If this address can receive a link, check your email. Links may take a few minutes."
}
```

A 202 does not prove eligibility, provider acceptance or inbox delivery. Duplicate registration does not overwrite an existing group's name/size/location. First verification is blocked after closing/preparation; previously verified owners can still exchange a fresh link for status access.

Public config contains:

| Field | Meaning |
| --- | --- |
| `registrationOpen` | Stored registration flag **and** mail readiness; can be false even if the stored flag is open |
| `capacity`, `locked`, `revision` | Current capacity, whether an immutable preview exists, and settings/entry revision |
| `freeEntry`, `priceCents`, `maxGroupSize` | `true`, `0`, `8` |
| `entryFormVersion` | Required field contract: `group-location-2026-11-04` |
| `consentVersion` | Current rules consent revision: `free-drawing-2026-11-04` |
| `mediaConsentVersion` | Required recording-consent revision: `hot-spot-media-2026-11-04` |
| `turnstileSiteKey` | Public widget key when all Turnstile settings are present; otherwise null. The secret is never returned. |
| `heroMedia` | `animation` (default) or `channel26`; a display choice, independent of drawing state |
| `heroCta` | Saved homepage button choice. `auto` (default) follows entry availability. `arrival`, `watch` and `visit` point to the corresponding homepage sections and hide the form. |
| `resultsPublished`, `results` | Publication flag and a compatibility field that stays null. Only the authenticated organizer desk receives drawing totals. |
| `eventDate`, `dropTime`, `timezone` | Event date, explicit midnight instant and IANA zone; currently hardcoded in Worker source |

An entry object contains `id`, `name`, `email`, `groupSize`, `verified`, `status`, `canEdit`, `createdAt` and `requiredMediaConsentVersion` (the current recording-consent contract, not proof of the entry's past acceptance). Status is `pending_verification`, `entered`, `selected` or `waitlisted`. Entrants see only `entered` until results are published. Returned `createdAt`/`expiresAt` values are ISO timestamps; database and CSV timestamps use epoch milliseconds. The new forms hide submission/editing if the service reports an incompatible or missing recording-consent version.

## Organizer routes

| Method and route | Auth | Body/query | Success |
| --- | --- | --- | --- |
| `POST /api/admin/login` | Origin | `{email, turnstileToken}` | 202 generic acknowledgment; only allowlisted emails receive a link |
| `POST /api/admin/verify` | Origin | `{token}` | 200 `{accessToken, expiresAt}` |
| `GET /api/admin/session` | Admin Bearer + Origin | — | 200 `{email, role, canManageAdmins}` |
| `GET /api/admin/access` | Super-admin Bearer + Origin | — | 200 `{admins: [{email, role, protected}]}` |
| `POST /api/admin/access` | Super-admin Bearer + Origin | `{email, active: boolean}`; no other fields | 200 current admin list; adds/reactivates or revokes ordinary admin access |
| `GET /api/admin/entries` | Admin Bearer + Origin | `limit` 1–200, default 50; `offset` ≥0, default 0; both integers | 200 dashboard snapshot |
| `GET /api/admin/entries.csv` | Admin Bearer + Origin | — | 200 private `text/csv` attachment |
| `PATCH /api/admin/settings` | Admin Bearer + Origin | `{registrationOpen?: boolean, capacity?: integer}`; at least one field | 200 `{settings}`; immutable once prepared |
| `PATCH /api/admin/display` | Admin Bearer + Origin | `{heroMedia?: "animation" \| "channel26", heroCta?: "auto" \| "arrival" \| "watch" \| "visit"}` with at least one field | 200 `{settings}` before or after preparation/publication |
| `POST /api/admin/draw/preview` | Admin Bearer + Origin | `{}` | 200 fixed preview; **first call prepares and locks the drawing** |
| `POST /api/admin/draw/commit` | Admin Bearer + Origin | `{previewId, waitlistOnlyOrders}` with the reviewed count (defaults to zero) | 200 `{ok, previewId, committedAt, published}` |
| `POST /api/admin/draw/publish` | Admin Bearer + Origin | `{}` | 200 `{ok, publishedAt, queuedResultEmails}`; repeat returns `alreadyPublished: true` |
| `DELETE /api/admin/entries/:id` | Admin Bearer + Origin | UUID path parameter | 200 `{ok, action: "deleted"}` before preparation, or `"anonymized"` afterward |

Display changes update only the supplied `settings.hero_media` and/or `settings.hero_cta` fields and add a `display_updated` audit record in one batch. An older media-only save preserves the button. Empty requests, extra fields, custom URLs, HTML and unknown values receive 400. The dashboard and public config return the saved choice. With `auto`, the browser falls back to guest check-in instructions when entry is unavailable. This never advances the drawing revision, changes entries, capacity, registration or door settings, or queues messages.

The dashboard snapshot contains:

- `viewer`: `{email, role, canManageAdmins}` for the authenticated organizer. This controls presentation only; the Worker independently checks every management request.
- `entries`: page of `{id, name, email, groupSize, verified, createdAt, status, rank}`, newest first; rank may be null.
- `total`, `counts`: total orders/people and verified orders/people. “Orders” is the internal name for group entries, not purchases.
- `settings`: the same effective registration/capacity/lock/revision view as public config.
- `preview`: null or `previewId` plus drawing totals.
- `drawing`: null or `{previewId, committedAt, publishedAt}` (publication time may be null).
- `outbox`: object mapping existing mail statuses to counts; absent status keys mean zero.

The desk and preview include `waitlistOnlyOrders` and `waitlistOnlyPeople`. Both are included in the waitlisted totals. Only ranked groups count toward `eligibleOrders`. Additional groups have `rank: null` and `status: "waitlisted"` in the preview and committed results. Their email verification remains false. A stale count on first commit returns 409 `stale_preview`. Reload the page and review again.

The preview response includes `previewId`, `createdAt`, `capacity`, `eligibleOrders`, `selectedOrders`, `selectedPeople`, `waitlistedOrders`, `waitlistedPeople`, `unusedCapacity`, and private `results`. Each result includes `entryId`, `rank`, `status`, `groupSize`, `name`, `email`. Repeating preview returns the saved result; it does not reroll. Admin result visibility is independent of guest publication.

## Token lifetimes and limits

Organizer access is the union of protected `ADMIN_EMAILS`, protected `SUPER_ADMIN_EMAILS` and active `admin_access` rows. Only `SUPER_ADMIN_EMAILS` grants `super_admin`; all other organizers have role `admin`. Missing super-admin configuration grants no management authority. Email normalization applies before lookup and updates. Roles cannot be assigned in a request body. Regular admins receive 403 `admin_access_forbidden` for roster reads or writes; attempts to change a protected account receive 409 `protected_admin`.

The roster contains active accounts only. Add/reactivate is idempotent and sends no email. Removal deactivates the row and deletes organizer links/sessions and door links/sessions for that email in the same database batch, with an audit event containing a target-email hash. A later re-add does not revive deleted tokens. Pending mail is not rewritten or resent; old links may still arrive but cannot sign in. Separate volunteer approval remains independent. Role checks happen on login, exchange and each authenticated request; dynamic membership is also checked in token-creation/exchange and check-in SQL guards. Already-authorized in-flight operations may finish.

| Credential | Lifetime | Behavior |
| --- | --- | --- |
| Entry link | 1 hour | Single use; emailed in URL fragment; measured from the request |
| Organizer link | 15 minutes | Single use; allowlist checked again on exchange |
| Entry session | 24 hours | Bearer access to that entry |
| Organizer session | 2 hours | Bearer admin access; allowlist rechecked on each request |

Entry links and their queued messages share the same one-hour deadline from the request, not delivery. Links issued before the lifetime change retain their original expiry; an expired link requires a new request. Volunteer links remain 15 minutes; see [Check-in](CHECK_IN.md).

Tokens are 32 random bytes encoded as 43 base64url characters; only SHA-256 hashes are stored in the token table. Link consumption and session creation are atomic. UI sign-out clears `sessionStorage`, not the server session. Expired token/rate-limit rows are cleaned by scheduled work after a one-day grace period; expired tokens already fail auth immediately.

Mutating requests are limited to 60 per IP per 15-minute bucket. Entry registration/link requests share a 3-per-email hourly bucket; organizer login has its own 3-per-email hourly bucket. Hashes incorporate the outbox key. Rate limits are abuse controls, not household identity verification.

## Common failure handling

| Status/code | Client or operator response |
| --- | --- |
| 400 `invalid_request` | Correct the supplied fields; preserve useful form input |
| 401 `unauthorized` / `invalid_token` | Clear stale browser session; obtain a fresh link when appropriate. First verification may already be closed. |
| 403 `origin_forbidden` | Check the exact browser origin and allowlist; do not weaken production CORS for local testing |
| 409 `registration_closed` | Stop accepting edits/entries and refresh config/status |
| 409 `registration_open` | Close registration before preparation, only with organizer direction |
| 409 `drawing_locked` | Preparation already fixed registration/capacity; do not reset it |
| 409 `no_entries` | There are no verified eligible groups |
| 409 `stale_preview` / `drawing_committed` / `drawing_missing` | Refresh the saved state and follow the existing transition; do not manufacture a new preview |
| 413 / 415 | Send a bounded JSON object with the required content type |
| 429 `rate_limited` | Wait for the rate bucket to expire; do not loop login/registration attempts |
| 503 `email_unavailable` | Mail configuration is incomplete; registration/publication fail closed |
| 503 `service_error` | Inspect service health/configuration and private diagnostics; an uncertain mutation may already have succeeded |

Use [the isolated fixture](../api/test/helpers.js) for write examples and regression tests. Safe production probes are the two read-only routes shown in [Operations](OPERATIONS.md). Do not paste live tokens into shell history, docs or support threads.

Publication returns `queuedResultEmails` (selected plus waitlisted) on first publication; repeats return `alreadyPublished` without queuing duplicates. Health additionally returns `ticketsConfigured`, which checks the independent ticket-signing key configuration.

## Countdown share image

`GET /share/countdown.png` returns a 1200×630 `image/png` snapshot of the event countdown, including days/hours/minutes/seconds and an “as of” Mountain Time timestamp. `HEAD` returns PNG headers without rendering a body; other methods return 405 with `Allow: GET, HEAD`. This exact public path works without Origin/auth, before the private API's Origin gate. It reads no entry data and does not change any state.

Time and content come exclusively from the Worker clock and the build-generated event/art payload. Query parameters are ignored. The website uses the same countdown helper. At the midnight instant the card switches to the New Year greeting. Responses use `Cache-Control: public, max-age=0, must-revalidate`; one bounded in-memory render is shared within the same countdown second. This cannot force social platforms to update already-cached previews.

If PNG generation fails, the handler returns a 302 with `Cache-Control: no-store` to the configured public site's timeless `/assets/art/social-card.png`. API auth, CORS, drawing and email contracts are unchanged.
