# Free group drawing

[Documentation index](../README.md) · [API reference](API.md) · [Email and deployment operations](OPERATIONS.md)

This guide describes the implemented behavior. The public-facing version is [drawing-rules.html](../drawing-rules.html). Entry and selected admission are free; an entry is not a confirmed reservation. The earlier paid-chance/cart proposal is superseded.

## Guest lifecycle

1. Complete the Turnstile security check and submit a name, email, city, state/province, country, group size including the entrant, agreement to the drawing/Hot Spot rules and privacy notice, and separate recording consent. The size must be an integer from 1 through 8; both forms offer only those eight choices. City, State/Province and Country are required free-text fields; Country defaults to USA in the browser. The current entry-form version is required on new entries and owner edits. The Worker requires the current recording-consent version and records its version and timestamp; both agreements are required again for owner edits.
2. Confirm the email through the single-use link within one hour of requesting it. Only verified entries participate in random selection. The private page shows one confirmation: the group is entered in the free drawing, Hot Spot admission is not guaranteed, and the group will receive a selected or waitlisted result by email after the drawing. The group size remains visible. Email is trimmed/lowercased and unique; submitting an existing email sends access to its owner without overwriting their group.
3. Use the private entry page to change name, location and group size while registration is open. Changing the email address is not supported by this form/API.
4. After registration closes, no new entries, first-time verifications or group edits are accepted. Already-verified owners can still request a link to see their status.
5. Publication queues an email and group QR for each selected or waitlisted group. Verified entrants can also use their private entry page. Groups added without verification use the pass link or QR in the waitlist email. A waitlist QR does not guarantee admission; see [Check-in](CHECK_IN.md) for whole-group arrival, the reservation cutoff and volunteer admission.

One entry per email is an ownership/deduplication rule, not proof of one real person or household. There is no stronger identity or cross-address duplicate detection. Link lifetime and rate limits are in [API](API.md).

The November 4 consent migration does not backfill agreement or change existing entrants' eligibility. A duplicate public submission cannot add consent to someone else's entry. An authenticated owner can record it while editing an open entry. The checkbox records only that entrant's agreement; the rules ask them to share the notice with their guests. No retrospective email or new admission/check-in process is triggered.

## Selection algorithm

[`api/src/drawing.js`](../api/src/drawing.js) uses Fisher–Yates with cryptographic random values and rejection sampling to avoid modulo bias. Each verified group receives one position in the random order regardless of size.

Starting at rank 1, select each whole group while it fits. **At the first group that would exceed capacity, stop.** That group and every later group are waitlisted, even if a later smaller group would fit. Capacity is at most 2,000. No group is split and there is no automatic promotion.

Example with capacity 10:

| Rank | Group size | Result | Guests selected so far |
| --- | --- | --- | --- |
| 1 | 4 | Selected | 4 |
| 2 | 5 | Selected | 9 |
| 3 | 2 | Waitlisted; selection stops | 9 |
| 4 | 1 | Waitlisted; cannot skip ahead | 9 |

One place remains unused. Every group has an equal chance at each rank, but unequal sizes can have different final admission probabilities. Do not describe the algorithm as equal odds of admission per group or as maximizing occupancy.

## Waitlist additions for this event

The organizer authorized adding groups that had not confirmed their email at closing to the waitlist after preparation. They receive no draw rank and cannot take an unused place in the drawing. This leaves every verified group’s rank, result and capacity calculation intact. The desk shows the combined waitlist and identifies how many groups were added separately. The verification counts still describe the original entrants who confirmed their email.

Publication includes these groups in the usual waitlist email with a signed pass. A generic greeting avoids disclosing a name to an unconfirmed address. The same whole-group, cutoff and space checks apply to every waitlisted group. Receiving a pass does not verify the email or grant private entry access.

## Organizer workflow

The [organizer desk](https://chiledrop.com/admin/) accepts protected configured organizers and active database admins. Super admins also see **Admin access**, where they can add or remove ordinary admins. Existing configured organizer access and the report destination (`alonso@dustwave.xyz`) remain protected. New admins use their own email to request a sign-in link; adding access does not send an invitation. Requesting a login link sends email; do not use it for unattended smoke tests. See [access management and release](OPERATIONS.md#organizer-access-management).

| Step | Action and consequence |
| --- | --- |
| Review entries | Sign in, inspect verified group/guest totals, paginate entries and review email queue counts. CSV export includes personal data. |
| Set capacity and close entry | Under **Registration**, verify the capacity, uncheck **Accept free group entries**, then choose **Save registration settings**. This stops new entries, edits and first-time verification. You may reopen **only before preparation**. |
| Prepare drawing | Under **Run the drawing**, check that registration is closed and the saved capacity is correct. Check the locking notice to enable **Prepare drawing**. Clicking it permanently fixes the random order and locks registration and capacity. |
| Review fixed result | Reload the page after additions. Review selected and combined waitlist totals, the unranked subset and unused capacity. Repeating preparation returns the same saved order. The API preview response contains the private rank details; the UI shows totals. |
| Commit drawing | Saves the original ranked results and activates the separate waitlist for that preview. Guests still cannot see results and no result emails have been queued. Repeating the same commit is idempotent. |
| Publish | Confirm the publication notice. This makes private results available and atomically queues selected and waitlisted group notifications with QR codes. It does not wait for delivery. Repeating publish does not queue duplicates. |
| Follow through | Check queue/provider status and set the reservation cutoff, approve volunteers and open check-in at the event. Follow [Check-in](CHECK_IN.md) for QR verification and explicit whole-group admission. |

If **Prepare drawing** is disabled, read the status above it. Admins and super admins both need saved, closed registration and at least one verified group. Unsaved settings block preparation and clear the confirmation. If someone else changed the settings, use **Refresh** to reload the saved values before confirming.

Prepare, commit and publish are separate deliberate steps. Nothing schedules or automatically runs the drawing. The configured cron only dispatches mail, cleans expired auth/rate-limit records and queues weekly reports. Closing registration does not cancel a valid already-verified owner's access.

**Homepage display** is independent of these steps. Choose the animation or Channel 26 stream and the **Homepage button**, then select **Save homepage display**. The preview shows the button label, even after the drawing is locked. Changes persist and open, visible homepages update within a minute. The player also links directly to Channel 26 if playback is unavailable in the embed.

- **Automatic** invites visitors to enter while the form is available. After closing, it switches to **Hot Spot check-in**.
- **Hot Spot check-in** takes guests to group pass and arrival instructions. **Where to watch** goes to public viewing and **Getting here** goes to the map and venue details.
- Each explicit choice replaces the form with pass instructions. Hiding the form leaves the registration setting unchanged. Use **Registration** to close entries. No display change can reopen a locked drawing, change a result, send an email or open the volunteer door.

There is no reset/reroll endpoint. Do not delete the preview or change database rows to get a different outcome. If an operational issue arises after preparation, preserve the fixed order and seek an explicit organizer decision before changing its treatment.

## State and concurrency

```mermaid
flowchart LR
  Open[Registration open] --> Closed[Registration closed]
  Closed -->|Before preparation only| Open
  Closed --> Prepared[Fixed order prepared and locked]
  Prepared --> Committed[Results committed privately]
  Committed --> Published[Results published and group emails queued]
```

Preparation captures a settings/entry revision. The database guards against preparing from a stale revision, and commit requires that same revision with registration closed and the reviewed number of waitlist additions. Result insertion and publication mail enqueue use batches and unique IDs. Repeating calls after an uncertain HTTP response must recover the same state, not generate a new order or a new result email key.

The homepage tells visitors to check their email after publication. Only organizers see drawing totals. Private entry status hides selected/waitlisted until publication. Admin records and CSV may show committed results before publication. Treat them as private.

## Privacy requests and exports

Verify the requester's authority to remove an entry before using the admin-only deletion API. The organizer UI currently has no deletion control; [API](API.md) documents `DELETE /api/admin/entries/:id` for an authorized support action.

- Before preparation, erasure deletes the entry, removes its tokens and suppresses its queued mail.
- After preparation, erasure clears location fields and replaces name/email with anonymous placeholders while preserving group size and the fixed rank/result. Tokens are removed and pending mail is suppressed. Capacity is not automatically reallocated.
- Sent jobs retain their sent state but lose payload; other recipient-linked jobs are suppressed and cleared. An already accepted or in-flight provider request cannot be recalled by database erasure.
- CSV exports, provider-held records, backups and inbox copies require separate handling. Do not claim a database operation deleted all external copies.

CSV export includes IDs, name/email, group size, city/state-province/country, creation/verification timestamps, result and rank. Timestamp columns are raw epoch milliseconds; entries are ordered by creation time then ID. Formula-like leading cell content is escaped. Store exports privately; do not commit them, add them to Pages or attach them to public issues.

## Weekly activity

Monday `16:00 UTC` reports go to the configured `REPORT_EMAIL` (9 a.m. MST / 10 a.m. MDT). They contain new/total/verified group and guest counts, registration/capacity and outbox status counts. They contain no guest list, sales or payment amounts. Records retained after anonymization remain in totals.

Report creation is deduplicated by UTC date. There is no automatic end date for reports; remove the weekly trigger when the organizer ends the campaign, retaining the mail-dispatch trigger while queued work remains. `sent` means the provider accepted the message, not that it arrived in an inbox. See [Operations](OPERATIONS.md) for recovery and scheduling details.
