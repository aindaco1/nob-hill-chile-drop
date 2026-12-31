# Deployment and operations

[Documentation index](../README.md) · [Organizer workflow](DRAWING.md) · [Current verified snapshot](PROJECT.md)

## Services and configuration

| Service | Current identity / source |
| --- | --- |
| Static host | GitHub Pages, repository `aindaco1/nob-hill-chile-drop`, branch `main`, Actions deployment |
| Public URL | `https://chiledrop.com/` |
| Worker | `nob-hill-chile-drop-api`, `https://nob-hill-chile-drop-api.jogo.workers.dev` |
| Cloudflare account | `fee6147787ab9025e9fd8e6e8fd76910` in `api/wrangler.toml` |
| D1 | `nob-hill-chile-drop`, binding `DB`, ID `7afb3b21-843c-4967-bda4-edc5272e9a3c` |
| Email | Resend; sender `Nob Hill Chile Drop <events@dustwave.xyz>` |
| Platform | Git submodule and `platform.json`; upgrade intentionally, not during deployment |

Resource IDs and URLs are identifiers, not secrets. Recheck the live account/bindings before remote operations.

| Configuration | Purpose |
| --- | --- |
| `_config.yml`: `url`, `baseurl` | Static canonical origin and project path |
| `_config.yml`: `api_base` | Worker URL used by browser modules |
| `_config.yml`: `asset_version` | Public CSS/JS cache invalidation value |
| `_config.yml`: `preview` | Indexing flag; true currently emits noindex |
| Worker `ALLOWED_ORIGINS` | Comma-separated exact origins: `https://chiledrop.com`, `https://www.chiledrop.com`, and temporarily `https://aindaco1.github.io` |
| Worker `PUBLIC_SITE_URL` | `https://chiledrop.com`; used in emailed access and group QR links |
| Worker `ADMIN_EMAILS` | Protected legacy organizer allowlist; currently `alonso@dustwave.xyz` |
| Secret `SUPER_ADMIN_EMAILS` | Comma-separated protected super-admin identities; privately provisioned, not published in source |
| Worker `REPORT_EMAIL` | Weekly report destination and reply-to; currently the same organizer |
| Worker `EMAIL_FROM` | Verified sender identity |
| Worker `TURNSTILE_SITE_KEY`, `TURNSTILE_HOSTNAMES` | Public widget key and exact allowed Siteverify hostnames (`chiledrop.com,www.chiledrop.com`) |
| Secret `TURNSTILE_SECRET_KEY` | Server-side Siteverify credential for that widget; never in Pages/Git/logs |
| Secret `RESEND_API_KEY` | Provider credential; never in Git/Pages |
| Secret `TICKET_SIGNING_KEY` | Independent 32 random bytes as unpadded base64url; signs event/group QR credentials. Preserve it after passes are issued. |
| Secret `OUTBOX_ENCRYPTION_KEY` | 32 random bytes as unpadded base64url (43 characters); encrypts queued private payloads |

Secrets are installed in Cloudflare. Retrieve/manage them only through the organizer's approved private credential workflow. Do not print them, copy them into a public issue, or publish a backup in this repository. Ignored local files are not a substitute for secure storage. Do not rotate the outbox key while encrypted jobs require it; rotation needs a migration/recovery plan. The key also salts rate-limit hashes.

## Read-only smoke checks

These do not register entrants or send email:

```sh
curl --fail --silent https://nob-hill-chile-drop-api.jogo.workers.dev/health
curl --fail --silent https://nob-hill-chile-drop-api.jogo.workers.dev/api/config
curl --fail --silent --head https://chiledrop.com/
```

Health reads D1 settings and validates the shape/presence of mail configuration. It does not send through Resend. Public config reports effective registration, capacity/lock state and whether results are published. The `results` field stays null even after publication. Check totals in the authenticated organizer desk.

For CORS, inspect a read-only config response with `Origin: https://chiledrop.com`, or an OPTIONS preflight. The allow-origin response must match exactly. Check live Pages HTML/assets separately from API health. To establish real organizer access or email delivery, use an explicitly authorized controlled check and record what was observed; do not infer it from a passing build or health response.

## Release the static site

1. Inspect the diff and run checks required by [AGENTS.md](../AGENTS.md). For application changes, `npm test`; for API changes, also `npm run api:check`.
2. Commit the reviewed change and push the intended branch. Pushing `main` runs [the Pages workflow](../.github/workflows/pages.yml); pull requests run verification without deployment. Follow the current user's requested release scope.
3. Check that **the exact pushed commit** passed verification and Pages deployment in [Actions](https://github.com/aindaco1/nob-hill-chile-drop/actions/workflows/pages.yml). A successful earlier run is not evidence for this release.
4. Inspect the live page and changed assets at the custom-domain root; verify important links, responsive layout and no unexpected indexing change. Allow for CDN propagation; use a fresh reload when inspecting cached assets.

CI uses Node 26.12.1, Ruby 3.3, recursive submodules, locked dependencies, Chromium tests, the full `npm test` and Worker dry-run checks. It uploads `_site` only after verification. Documentation, backend source, dependencies and tests are excluded by Jekyll configuration. **CI does not deploy the Worker or migrate D1.** A docs-only main push also runs the full pipeline.

## Release the Worker or schema

These commands can change production. Use them only for an authorized service release, from the reviewed checkout and correct authenticated Cloudflare account.

1. Review `api/wrangler.toml` and pending migrations. Keep the existing production D1 identity. Never create a replacement database as a routine deploy step.
2. Run isolated tests and a dry run:

```sh
npm --prefix api test
npm run api:check
```

3. For schema changes, create a **new** migration; do not edit an already-applied migration. Review its effect on entries, fixed ranks, mail jobs and rollback compatibility. Test on local D1. The in-memory test helper applies all `.sql` migrations in filename order.
4. Before a remote migration, arrange a private database backup/recovery point. `wrangler d1 export` can produce a full SQL export; consult `npx wrangler d1 export --help` for the installed version and choose protected storage outside the repo/public artifacts. An export contains personal data, token hashes and encrypted mail; treat it accordingly. Check recovery procedures before a destructive migration.
5. Apply pending reviewed migrations **only if needed**, then deploy:

```sh
npm --prefix api run migrate:remote
npm --prefix api run deploy
```

6. Record the returned Worker version ID. Inspect live bindings, secret **names**, traffic deployment and schedules. Run health/config probes and the task-specific read-only checks. Keep browser/API changes backward compatible across the independent releases.

The dry run bundles code only. Migration success does not deploy new code; a successful upload does not prove the browser is using it, cron is configured, or mail is delivered.

## Rules, consent and stream release

The November 4 feature requires Pages, Worker and additive migration [`0002_media_consent_and_display.sql`](../api/migrations/0002_media_consent_and_display.sql). This procedure is for an authorized release; local tests are not release evidence.

1. Follow the private backup/recovery-point procedure above. Apply the migration to the existing database. It adds nullable media-consent version/time without backfilling agreement and a homepage display column defaulting to `animation`. It does not change registration, capacity, ranks, results, outbox jobs or drawing revision. The old Worker is compatible with these added columns.
2. Release and verify Pages, then promptly release the Worker. New forms wait for a matching media-consent contract; during the gap registration/edit submission is temporarily unavailable in the new UI, without changing the stored registration flag. Existing old pages receive a refresh instruction once the new Worker is live. Do not weaken consent validation to bridge the gap.
3. Read `/health` and `/api/config`; verify `mediaConsentVersion: "hot-spot-media-2026-11-04"` and `heroMedia: "animation"`, plus unchanged registration/capacity/lock/revision relative to the release snapshot. Verify the exact Pages commit, public rules links, required unchecked checkbox, privacy notice and asset version. Do not register a real group or request a login email as a smoke test.
4. The organizer can use **Homepage display** in an existing authenticated session to select Channel 26 and save, then restore animation at any time. A release does not itself enable the stream. This is separate from drawing controls and remains available after the drawing locks. Visible homepages poll once a minute; hidden tabs refresh when revisited. Verify actual stream playback separately from an embed loading or a mocked browser pass.

Rollback can retain the additive columns. A Worker rollback to the old consent contract makes the new forms wait, and old pages can still accept legacy entries; those records must never be described as having recording consent. Prefer a forward fix that preserves required agreement. Do not drop columns, restore a stale database, mark old entries as consenting or change drawing eligibility as a code rollback. The default animation remains available when configuration cannot be loaded initially; a later config failure retains the last known display and the direct stream link stays available for player problems.

## Homepage button release

Run the full suite and Worker dry run. Test [migration 0007](../api/migrations/0007_homepage_button.sql) locally. Check the active Worker, database binding, scheduled jobs, pending migrations and public configuration. Make a fresh protected D1 export outside the repository and verify a private SQLite restore before applying the additive column to the existing database.

Apply only the reviewed migration, then deploy the Worker and verify the new `heroCta` field, unchanged event settings and live bindings. Release Pages and check the exact workflow, public button destination, group recovery link and absence of the entry form after publication. Use isolated fixtures for authenticated saves. No production login, entry, drawing, admission or mail action is needed.

Keep the column on rollback. An older Worker ignores it and cannot save button settings. The new interface defaults to automatic behavior if the field is absent and disables the button selector until the Worker supports it. Older Pages may still invite visitors to enter a closed drawing, so prefer a forward fix.

## Group size and location release

The eight-person group cap and required city/state-province/country fields require additive migration [`0003_entry_location.sql`](../api/migrations/0003_entry_location.sql), Pages and the Worker. Make a fresh private backup and verify it can be restored to isolated SQLite before applying the migration to the existing D1 database. Check the count of existing groups over eight privately; do not truncate, remove or change their drawing eligibility as part of a code release.

The migration adds nullable location columns without backfilling USA or changing existing entries, settings, revision or fixed ranks. Test both fresh installation and legacy migration locally. The prior Worker remains compatible with the additional columns.

Release and verify Pages, then promptly deploy the Worker. New forms wait for matching `entryFormVersion: "group-location-2026-11-04"`, `maxGroupSize: 8` and the recording-consent version. Stale clients receive a refresh instruction from the new Worker. This short release gap does not change the stored registration flag. Verify the exact Pages workflow, public health/config, required location fields, editable default Country USA, the 1–8 dropdown in both forms, and regular checkbox type. Use isolated tests for submissions and owner edits, not real registration or login emails.

Keep the additive columns on rollback. A rollback of only the Worker hides the new forms; a rollback of both Worker and Pages restores the old permissive entry contract. Prefer a forward fix retaining the required location and eight-person limit. Never restore stale data or backfill unprovided location to make old code appear compatible.

## Group QR and volunteer check-in release

1. Run the full tests and Worker check. Read [Check-in](CHECK_IN.md). Review additive migration `0004_group_admission.sql`: it creates only new tables, with check-in closed, cutoff unset, no volunteers and no admissions. Test legacy preservation and apply all migrations to isolated local D1.
2. Refresh live health/config, bindings, traffic and schedules. Confirm whether results have already been published: this release does not backfill or resend historical results. Any such recovery requires organizer direction. Create a fresh protected D1 export outside the repo and restore it to isolated SQLite to verify integrity before migrating.
3. Provision the independent `TICKET_SIGNING_KEY` secret with 32 cryptographically random bytes, base64url encoded without padding (43 characters), through the approved credential workflow. Never print or commit it. Keep a protected recovery copy. This does not replace or rotate `OUTBOX_ENCRYPTION_KEY`. Preserve this signing key for the lifetime of issued passes.
4. Apply migration 0004 to the existing D1. Verify prior tables/config are unchanged and new tables are empty with defaults. Deploy the new Worker and confirm `health.ticketsConfigured` and `health.emailConfigured`; verify live traffic, bindings and cron. Do not open check-in, set a real cutoff, grant volunteers, publish results or send email as part of deployment.
5. Release Pages at the exact tested commit and verify its workflow and changed public artifacts. Inspect `/check-in/` and `/pass/` on desktop/phones without signing in or creating a production entry. Check that anonymous access cannot read guest details or change attendance using read-only unauthorized probes; use isolated fixtures for writes.
6. After release, organizers configure volunteer emails and the cutoff and explicitly open check-in at the appropriate time. Actual email delivery and physical-phone camera/re-entry/capacity procedures require a separate authorized rehearsal.

Rollback retains the additive tables and signing key. Before any new results jobs or admissions exist, an old Worker remains compatible with the unchanged existing tables. Once `waitlist` jobs, issued QR codes or admissions exist, rolling back to an old Worker can fail to materialize new jobs and disables ticket/door routes; prefer a forward fix or keep the door closed while resolving. Never reset the drawing, delete admissions, rotate the signing key, or restore a stale database to make old code appear compatible. Existing frozen/attempted mail payloads must remain unchanged.

## Organizer access management

Super admins sign in at the same organizer page with their own email. **Admin access** lists active admins, accepts new email addresses and confirms removals using the shared Platform dialog. Ordinary admins retain all existing organizer/drawing permissions but cannot read or change this roster. Adding an admin does not send an invitation; share the organizer sign-in URL separately if requested. Protected configured accounts cannot be removed or promoted in this interface. Keep super-admin identities out of public docs and provision `SUPER_ADMIN_EMAILS` privately as a Worker secret.

Release procedure for migration `0005_admin_access.sql`:

1. Run `npm test` and `npm run api:check`. Inspect role-denial, revocation, race and migration-preservation evidence. Platform remains pinned; the copied confirmation control comes from that exact pin.
2. Inspect live Worker identity, bindings, schedules, public config and pending migrations. Export D1 to protected storage outside the repository and restore the export into isolated SQLite to check integrity before applying the additive migration.
3. Apply only migration 0005 to the existing D1. It creates an empty `admin_access` table and changes no existing rows. Provision the explicitly authorized super-admin secret, preserving all existing secret values and variables. Do not add personal administrator addresses to the migration, static assets or public repository.
4. Deploy the reviewed Worker before the new Pages interface, then provision only the specifically approved ordinary-admin memberships. Use parameterized statements against the new table for an initial authorized deployment, recording a private audit event; routine later changes use the super-admin dashboard. Do not run registration/login/drawing/mail actions as smoke tests.
5. Verify exact Worker/Pages revisions, protected settings and private expected memberships. Isolated tests establish role workflows; real inbox delivery requires a separately authorized check.

Removal revokes existing organizer and check-in links/sessions for that address. Independent volunteer access is unchanged; it can permit a fresh volunteer login. Frozen/pending mail is preserved, so a revoked link may still be delivered but cannot be exchanged. In-flight authorized operations can complete; later requests recheck access. Protected accounts are managed through controlled configuration changes, not the dashboard.

Rollback keeps the additive table and existing data. An older Worker recognizes only the legacy `ADMIN_EMAILS` allowlist, so it temporarily disables database admins and super-admin management; it does not erase them. Prefer a forward fix. Do not copy the private roster into public config, drop the table, restore stale guest data, rotate keys or reset mail as a rollback step.

## Waitlist additions before commit

[Migration 0006](../api/migrations/0006_waitlist_additions.sql) creates an empty table and a combined results view. Use the backup, isolated validation and deployment procedure above. Apply the migration before the Worker. Check the new Worker and organizer interface before asking anyone to commit. An older Worker omits the supplemental list from publication and QR validation.

Only with explicit organizer direction, use a reviewed, single guarded insert into `waitlist_additions` for the matching uncommitted preview. Check the closed state, revision, expected group and guest totals, no saved results or result jobs, and an empty supplement. Exclude erased, verified and already ranked entries. Verify the added count, no overlap, unchanged original totals and no new result mail. Keep private evidence outside the repository. Never update verification timestamps or rewrite the fixed order.

Reload the organizer page to review the combined totals. Commit and publication remain separate organizer actions. Once the list is in use, preserve the table and the combined view through any rollback. Do not roll back to code that would omit these passes, or replay a publication.

## Email queue and recovery

Implementation: [`api/src/mail.js`](../api/src/mail.js). Creation of verification/login tokens and their encrypted mail jobs is batched. Entry/login requests schedule a prompt background send attempt; result publication only queues IDs, with delivery performed by cron. Results jobs freeze their encrypted payload before the first provider request and reuse it on retries.

Entry verification/access links expire one hour after the request, with the same deadline on the token and mail job. Organizer and volunteer links still expire after 15 minutes. A code release does not extend previously issued links or rewrite queued payloads. Results that have not yet materialized use the current template; frozen payloads keep their original content on retry. Do not resend historical messages to apply a visual update.

All six message types (entry link, organizer link, volunteer link, selected result, waitlisted result and weekly report) use the shared inline-styled layout in [`email-templates.js`](../api/src/email-templates.js), with a complete plain-text alternative. Branding uses text, system fonts and event colors; no remote branding images, web fonts or tracking pixels are added. Result emails retain their attached CID QR and private pass-link fallback. Keep the verified sender, reply-to, domain authentication and disabled open/click tracking intact. Use [isolated previews](DEVELOPMENT.md#email-previews) for routine changes; browser rendering and provider acceptance do not establish inbox delivery or rendering in every mail client.

Jobs use stable IDs as Resend idempotency keys, including `winner:<preview UUID>:<entry UUID>` and `waitlist:<preview UUID>:<entry UUID>`. A database lease prevents concurrent dispatchers from taking the same job. Dispatch runs every minute, handles at most 10 jobs per invocation within a 20-second budget, and prioritizes admin/volunteer/entry links before reports and results. A large winner batch may take hours to drain; publication is not immediate bulk delivery.

The organizer desk shows readable email-status counts for all message types. “Accepted for sending” maps to `sent` and does not confirm inbox delivery; “stopped” maps to `suppressed`. Empty queues show “No emails queued or sent yet.” Refresh updates these counts without sending or retrying any messages.

Review current provider quotas and Worker execution limits before a large publication. The 2,000-winner test uses local SQLite and stub email; it does not establish production throughput or delivery capacity. No paid-plan upgrade is assumed by the implementation.

| Outbox state | Interpretation / action |
| --- | --- |
| `queued` | Waiting for a due attempt/retry; inspect schedules and sanitized failure evidence if stuck |
| `sending` | Leased to a dispatcher; allow the two-minute lease to expire before diagnosing a stalled attempt |
| `sent` | Resend returned a provider message ID; encrypted payload was cleared. This means **accepted**, not delivered. |
| `failed` | Non-retryable provider failure; fix the cause and review safe recovery before requeueing |
| `needs_review` | An attempted job exceeded its expiry/retry window; acceptance may be uncertain. Reconcile with provider evidence. |
| `expired` | An unattempted job expired; its payload was cleared. An expired access link needs a new user-requested link. |
| `suppressed` | Erased/unavailable recipient; payload cleared. Do not revive it. |

Network errors, retryable provider responses and conflicts use bounded exponential retry delays. Attempts stop after 23 hours from the first attempt (or earlier job expiry). This stays within [Resend's documented 24-hour idempotency window](https://resend.com/docs/dashboard/emails/idempotency-keys), checked October 28, 2026; recheck provider behavior before changing retry policy.

When diagnosing a failure:

1. Inspect queue counts and sanitized `last_error` codes/stages. Do not dump encrypted payloads, recipient lists, tokens or raw exception causes into logs/chat.
2. Check the Worker version, sender/domain authorization, credential presence and provider response/message evidence privately. `emailConfigured: true` alone cannot validate credentials or delivery.
3. For `needs_review` or an uncertain HTTP outcome, reconcile by job idempotency key/provider ID before any resend. Do not reset `first_attempt_at`, invent a new key or replay outside the provider window to force success.
4. Any manual remediation must preserve the exact payload/key where applicable, respect privacy suppression, and have organizer direction for sending. There is no public retry/requeue endpoint or UI.

Provider requests are restricted in code to Resend's email endpoint with manual redirect handling. Failure evidence records fixed stages, safe exception names or HTTP status, never raw recipient/credential-bearing messages. No delivery/bounce webhook is implemented; consult Resend for downstream delivery status.

## Schedules and campaign close

[`api/wrangler.toml`](../api/wrangler.toml) declares two UTC cron triggers:

| Trigger | Job |
| --- | --- |
| `* * * * *` | Outbox dispatch and expired token/rate-limit cleanup |
| `0 16 * * MON` | Queue a deduplicated weekly activity report, then dispatch/cleanup |

The report goes at 9 a.m. MST / 10 a.m. MDT. There are no automatic registration close, drawing or publication schedules. Do not simulate cron on production to test email behavior.

At the organizer-directed campaign end, remove the weekly report trigger and deploy/verify the schedule change. Keep dispatch active until remaining authorized mail is resolved. Decide and implement retention separately: the service has no automatic whole-campaign deletion or archive policy.

## Rollback and incidents

- **Static regression:** revert the specific faulty commit on the intended release branch and let Pages redeploy. Preserve unrelated work; do not reset shared history. Verify the new workflow/live assets.
- **Worker regression:** identify a previously working version and its schema/secret compatibility. `npx wrangler rollback --help` describes rollback for the installed CLI; target `api/wrangler.toml` and the verified version for an authorized rollback. Then check traffic, health/config and schedules again.
- **Database or drawing incident:** code rollback does not undo a migration, result publication, email acceptance or real entries. Preserve evidence and the fixed random order. Do not restore a stale database blindly: it may discard entries or replay mail. Plan a forward fix or controlled recovery with the organizer.
- **Leaked credential/token:** prevent further exposure, use private incident handling, and distinguish provider-key revocation from outbox-key rotation. Existing browser sign-out does not revoke a server token. Removing an organizer from the live allowlist blocks their existing sessions on subsequent requests.

## Launch or custom-domain cutover

Before final launch, resolve the outstanding organizer decisions in [Project](PROJECT.md), verify public facts/rules/privacy, and decide whether `preview` should become false. Noindex removal does not open registration; those are independent settings.

A domain move requires confirmed ownership/access, Pages domain/DNS/HTTPS configuration, `_config.yml` `url`/`baseurl`, Worker `PUBLIC_SITE_URL` and `ALLOWED_ORIGINS`, plus calendar URL generation, metadata, local-server/test subpaths and documentation. Audit hardcoded references. Preserve the old address or redirect behavior as needed for already-issued links; do not strand entry access. Test both origins and links during the transition, then remove obsolete allowances deliberately. The organizer set `chiledrop.com` in GitHub Pages on November 17, 2026. DNS, certificate issuance and public cutover require separate verification; a successful Pages build alone does not establish them.


### chiledrop.com cutover

- Keep GoDaddy nameservers. GitHub Pages remains the static host; the Worker stays on its existing workers.dev address and uses the existing D1 and secrets. No schema migration or registration/drawing action is part of this change.
- Deploy the root-path build and Worker URL/CORS configuration, then verify the exact Pages workflow and live Worker origins before the organizer changes DNS. `preview: true` stays in place; indexing is a separate decision.
- At GoDaddy, replace the WebsiteBuilder apex A record with `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153` (four `@` records), and set the `www` CNAME to `aindaco1.github.io`. Leave the other records intact.
- GitHub account **Settings → Pages → Add a domain** generates the ownership TXT challenge. Use the exact generated value at `_github-pages-challenge-aindaco1`, then verify it and retain the TXT record. This is separate from the repository custom-domain setting.
- After DNS propagation, check apex and www, enable Enforce HTTPS when the certificate is ready, and verify root assets, canonicals, calendar and private-page paths. Check the old GitHub address redirects `/nob-hill-chile-drop/entry/`, `/admin/`, `/pass/` and `/check-in/` to the corresponding root paths, preserving query strings and URL fragments. Use dummy fragments with requests intercepted for browser tests, never real tokens.
- Keep the old origin allowed until transition checks pass and old clients no longer need it. Existing sessions are scoped to the browser origin, so staff may need a fresh sign-in on the new domain. Preserve queued mail payloads, idempotency keys and the ticket-signing key.
- Keep `_config.yml` `legacy_site_base` while old QR images may be presented. The camera decodes the URL locally, so a server redirect alone cannot make an old-domain QR pass the scanner's URL validation. Only the exact former origin and pass/check-in paths are accepted; test this with isolated signed passes.
- For rollback, coordinate DNS and the GitHub custom-domain setting with the prior static configuration and Worker URL/CORS values. Revert only the domain change; never restore D1 or replay messages.

## Countdown share-preview release

The public `GET`/`HEAD /share/countdown.png` endpoint has no auth or Origin requirement and does not use D1, email, or external assets. It serves a timestamped PNG of the countdown to the YAML-owned midnight instant. Query parameters cannot set the image text, time, target or asset URLs. HTTP responses require revalidation; same-second requests in one Worker isolate share one render. Social apps can retain their own cached previews independently.

Run the full tests, Worker dry run and real local Worker PNG check. Review the normal, final-second, New Year and timeless fallback images. Capture live health/config, bindings, secret names and schedules before release. No migration, DNS change, new secret, scheduled job or entry/drawing action is needed. Deploy the Worker first, inspect an anonymous PNG GET/HEAD and verify health/config and existing configuration are unchanged, then release Pages and verify the exact workflow and server-rendered OG/Twitter metadata. Preserve the existing static fallback URL for older shares and render failures.

A render failure returns a non-cacheable redirect to the timeless fallback; it does not publish a false countdown. The normal success response is PNG, not an SVG or browser-rendered HTML. Test real provider previews only with read-only inspectors or explicitly authorized posts; a successful direct image request does not prove Facebook, X, messages or other services have refreshed their cache. Rollback can restore static `og:image`/`twitter:image` metadata independently of the additive public Worker route.

Public SEO indexing was authorized November 17. Keep `preview: false`: robots.txt allows crawling and advertises the canonical sitemap; public pages have no noindex directive. `private_page: true` is the shared source for private-page noindex and sitemap exclusion. Keep that flag on entry/admin/pass/check-in pages. Allow crawlers to read those pages’ noindex tags; actual entry and staff data remain behind Worker authorization. Verify rendered robots.txt, public/private metadata and sitemap membership after a change. Search engines control crawl/index timing; deployment does not prove search inclusion.

## Turnstile form protection

Provision a Managed Turnstile widget for `chiledrop.com` (which also permits subdomains) with pre-clearance disabled. Keep the exact backend allowlist `chiledrop.com,www.chiledrop.com`. Do not authorize localhost or GitHub's shared hosting origin in this production widget. Set the public site key and hostname list in `api/wrangler.toml`; install its corresponding secret as `TURNSTILE_SECRET_KEY` through the private credential workflow. Do not rotate existing mail/ticket secrets or alter D1.

Run `npm test` and `npm run api:check`. Capture live health/config, Worker bindings/secret names, deployment version and schedules. Release Pages and promptly deploy the Worker from the same reviewed commit: Pages obtains its site key from `/api/config`, so the security check is temporarily unavailable until the Worker is updated. Existing cached pages lacking a token are rejected after the Worker deploys; refreshing loads the new form. Do not disable verification to bridge the gap. No migration, drawing operation, real entry or login-email probe is required.

Verify the exact Pages workflow and Worker traffic version, `health.turnstileConfigured`, public `turnstileSiteKey`, all three live widget layouts and unchanged registration/capacity/lock/revision/display/results. Anonymous GET/config checks are sufficient for routine release. Use isolated database/stub mail tests for form submissions; no production sign-in or registration smoke sends. Check the provider widget without submitting real forms. Record physical-device/Safari and actual provider-token acceptance limits honestly.

If the script is blocked or verification fails, users can retry the security check without losing form input; an API submission refreshes the token. Diagnose widget hostnames, site-key/secret pairing, Cloudflare availability and script blockers. Missing configuration fails closed. Prefer a forward fix; rolling back the Worker to a pre-Turnstile version removes server enforcement and must be an explicit security decision. Keep old unrelated secret values, queued mail, drawing and entry data intact.
