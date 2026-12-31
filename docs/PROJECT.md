# Project decisions and current state

[Documentation index](../README.md) · Last reviewed **November 7, 2026** against application commit `190c4915df6023ad8d4022684dd6a79ded29cedb` and the live read-only checks below.

## Purpose and confirmed event facts

Help visitors understand the event, enter a free group drawing for Hot Spot admission, and distinguish that entry from public viewing. Give organizers a private way to manage entries and publish one reviewed drawing.

| Fact | Current decision |
| --- | --- |
| Name | Nob Hill Chile Drop |
| Event | December 31, 2026, welcoming 2027 |
| Venue | Hotel Zazz, Nob Hill, Albuquerque, New Mexico |
| Hot Spot opens | **10 p.m. Mountain Time**, December 31 |
| Alcohol sales end | **11:30 p.m. Mountain Time**, December 31 |
| Chile drop | Midnight into January 1, 2027 |
| Countdown instant | `2027-01-01T00:00:00-07:00`, equivalent to `2027-01-01T07:00:00Z` |
| Time zone | `America/Denver`; use explicit Mountain Time in visitor copy |
| Admission | Free entry into a drawing; selected groups receive free Hot Spot admission |
| Group size | 1–8 people, including the entrant; required location is city, state/province and country (Country defaults to USA) |
| Capacity | At most 2,000 people, kept in whole groups |
| Administration and weekly reports | `alonso@dustwave.xyz` |
| Closing and drawing | Manual; no announced date |
| Domain | `chiledrop.com` on GitHub Pages; GoDaddy DNS retained; ownership, apex/www DNS, certificate and HTTPS enforcement verified November 17 |

The Hot Spot offers close views, music, alcohol sales for eligible adults and a chance to appear in event coverage. Drinks are purchased separately. Public viewing outside it does not require a drawing entry. The hotel's guest-only upper area is a separate internal access arrangement, not a public lottery tier.

## Decisions future work must preserve

| Decision | Reason or consequence |
| --- | --- |
| Free drawing replaces the earlier $1.50 paid-chance proposal | No checkout, payment collection or sales reporting in this release |
| One email represents one group | Verification is required for random selection and private entry access. A repeated submission cannot overwrite another group |
| One random rank per group | A larger group gets no additional weight; this is not a per-person raffle |
| Stop at the first whole group that does not fit | Smaller later groups do not skip ahead; unused capacity is possible |
| Prepare once, review, commit, publish | Preparing already fixes the random order and locks registration/capacity; there is no reroll/reset endpoint |
| Notify all selected and waitlisted groups privately | For this event, the organizer also included unverified groups on the waitlist after preparation. They get waitlist passes without a draw rank. Keep final group and guest totals private to organizers. |
| Dedicated drawing service with shared Platform primitives | Store's RSVP workflow confirms admission immediately; a pending drawing entry is not an RSVP ticket |
| Jekyll + native JS + small Worker | Preserve the existing structure and keep changes DRY and KISS |

See [Drawing](DRAWING.md) for precise eligibility and capacity behavior. Equal random rank does not imply identical final admission probability for different group sizes.

The entry and owner-edit forms offer only 1–8 in a native group-size dropdown. Required City, State/Province and Country inputs accept free text; Country starts at USA and remains editable. Location is private organizer/entry-owner information, included in the guest CSV and removed by privacy erasure. The 2,000-person event ceiling and selection algorithm are unchanged. See [Operations](OPERATIONS.md#group-size-and-location-release) for the additive location migration and form-contract release.

## Current content and visual direction

- Main title: “Nob Hill Chile Drop.” Intro: “One very Albuquerque way to welcome the new year.” Use direct, useful event copy; avoid generic slogans and filler sections.
- Countdown sits below the header and above the hero. The accompanying label is “Hot Spot opens at 10pm MT.” It still counts down to midnight, not opening time.
- Keep the hero visible above the fold at the supported desktop/mobile test sizes. Maintain readable type instead of shrinking all text to fit.
- Original chile SVG, with navy, lime, red, cream and blue inspired by the event's neon-sign aesthetic. Free, self-hosted Barlow Condensed and DM Sans fonts; licenses copied during the build.
- The chile automatically loops through its drop animation. A pause control remains; there is no “Drop it again” button. Motion pauses offscreen/when the document is hidden and is disabled for reduced motion.
- The homepage header/hero and Questions/footer also reuse the photographic chile as a faint falling backdrop, with the stem kept at the top. Six staggered tracks on desktop (three on phones) move straight down over 24–35 seconds. Header opacity is 10%; other sections are 14%. The existing hero control and new stream/footer controls share pause state. Each background pauses independently when offscreen or the document is hidden; reduced motion and no JavaScript show still chiles, and forced colors hides them. The Hot Spot uses a plain dark background.
- The matching red chile cursor is limited to fine mouse pointers. Native cursor behavior remains for inputs, keyboard/touch use, reduced motion and forced colors.
- No top announcement bar; drawing rules are linked in the footer. Alcohol sales and hours are prominent in the Hot Spot section.
- The [Hot Spot rules](../hot-spot-rules.html) cover bag inspections, prohibited items, conduct and on-site security. These event rules apply to the Hot Spot at Hotel Zazz. The separate recording notice is unchanged.
- [The Chile](../chile.html) at `/chile/` pairs the old Chile with the sketch for the new one, due for New Year's Eve 2026. The four dated photos show construction. The captioned courtyard clip shows the crowd waiting at Hotel Zazz before an earlier drop.
- [Partners](../partners.html) at `/partners/` is linked in the shared footer alongside the rules and privacy pages. Each partner's logo and name form one link that opens the partner's website in a new tab. The grid becomes a list on phones.
- The separate homepage film stays hidden until an approved `film.youtube_id` is set. The YouTube player loads only after a click.
- `preview: false` allows crawling and indexing of public event, Chile, partners, rules and privacy pages. Entry management, admin, passes and check-in remain `private_page: true` with noindex and are excluded from the sitemap. Noindex is not access control.

Visual reference: [event Instagram](https://www.instagram.com/nobhillchiledrop/). Information-structure reference: [One Times Square](https://onetimessquare.com/nye-ball). These references do not establish this event's schedule or grant rights to reuse their media.

## November 4 implementation: rules, consent and homepage stream

These changes are deployed. The refreshed production snapshot below records the latest read-only checks.

- `/hot-spot-rules/` covers event admission/hours, designated-area access, relevant venue conduct/safety policies, belongings, photography and recording. It is linked from the entry forms, drawing rules and footer. Venue terms were reviewed against [Hotel Zazz's policies](https://www.hotelzazz.com/policies) on November 4; room reservations, charges, checkout, room visitors' curfew and hotel check-in age are not event conditions. The service-animal wording follows [DOJ guidance](https://www.ada.gov/topics/service-animals/), without importing room-specific restrictions.
- Registration and owner edits require a separate, unchecked recording-consent checkbox. `_data/event.yml` owns the notice and its version. The notice covers appearance, voice and name in any media, throughout the universe in perpetuity, for event advertising, marketing and promotion. The Worker validates literal agreement and the current version, and records version/time. Existing entries are not retroactively marked as consenting; drawing eligibility is unchanged. The entrant is asked to share the notice with the group, not to claim consent on behalf of every guest.
- **Organizer desk → Homepage display** switches between the chile animation (default) and the supplied Channel 26 player. This setting stays editable after drawing preparation/publication and never changes registration, capacity, ranks or the drawing revision. Visible homepages refresh configuration once a minute and when returning to the tab. A config outage retains the last known display; an initial outage leaves the animation.
- The fixed embed uses Channel 26's own playback controls, a responsive 3:2 frame and an external fallback link. No stream frame loads in animation mode or on private entry/admin pages. Restoring animation removes the player. On narrow phones the stream spans the page width under the title; the player remains above the fold, with supporting hero copy below it. The animation layout retains its existing full-hero viewport fit.
- The form starts with “Enter the drawing,” without a repeated event-name header. The card uses tighter padding and vertical gaps, pairing Email address with People in your group and City with State/Province. Each pair wraps into a single column when the card is narrow or text is enlarged. Field text stays at its existing size, inputs stay at least 48px tall, and all helper/consent text remains visible. The hero has one coral drawing button with a lime offset shadow and a dark arrow badge; public viewing remains in the navigation and Getting here section. The button has no repeating animation.
- The Hot Spot rules include the organizer's non-expired government photo ID policy for alcohol purchases, with photo and birth date proving age 21+. This is the requested event policy, not a statement that state law invalidates expired IDs; [New Mexico ABC guidance](https://www.rld.nm.gov/abc/frequently-asked-questions/for-servers/) allows expired IDs, reviewed November 4.
- Getting here includes a lazy-loaded OpenStreetMap neighborhood embed, a dark color treatment, an event-colored frame, visible attribution and a larger-map link. The address and marker come from [Hotel Zazz's own website](https://www.hotelzazz.com/) (3711 Central Ave NE; 35.080089, -106.602618), reviewed November 4. This locates the hotel; it does not establish event boundaries, parking or arrival instructions. The privacy notice discloses the map connection.
- Getting here uses three columns from 1100px (venue details, smaller map, public viewing information), two on tablets and one on phones. The map is 280px high on larger screens and 260px on phones; surrounding labels and attribution can expand with text size.
- The Hot Spot uses a plain dark background with an opaque entry form. Its static repeating chile pattern was removed at the organizer’s request to keep the falling header/Questions/footer decoration visually distinct. See [asset provenance](DEVELOPMENT.md#photographic-chile-decoration) for the photo used by those falling chiles.
- The separate personal-photos/photoshoot restriction was removed at the organizer's request. Recording-consent wording is unchanged but italicized in the rules, with regular type in the shared form checkbox. Event/access questions on the rules page go to `nobhillabqmainstreet@gmail.com`, owned by `_data/event.yml`; this is distinct from the existing private administration, privacy and report contacts.
- The release uses additive migration `0002_media_consent_and_display.sql`, the Worker and Pages. New forms fail closed against an older consent contract; old forms receive a refresh instruction from the new Worker. See [Operations](OPERATIONS.md#rules-consent-and-stream-release) for sequencing and rollback limits.

## November 18 rules, social link and form security

- The venue's existing fireworks rule explicitly includes poppers (fireworks) and confetti, as requested by the organizer. Recording consent is unchanged.
- The shared footer links Instagram and the organizer-supplied Facebook profile. `_data/event.yml` owns both URLs.
- Public drawing entry, organizer sign-in and volunteer sign-in use Cloudflare Turnstile. The dark widget uses flexible width when its container is at least 300px wide and compact mode below that, including enlarged text layouts. Failure and expiry require a fresh check; an unsuccessful submission retains the entered fields.
- The Worker checks the token with Cloudflare before creating an entry or queuing a sign-in message, including expected hostname and form action. Existing email verification, membership checks and drawing/admission rules remain authoritative. Private link exchange and authenticated staff screens do not load the challenge script. See [release and recovery](OPERATIONS.md#turnstile-form-protection).

## Homepage after the drawing

The **Homepage display** panel also controls the primary button. **Automatic** shows “Enter the free drawing” and the form only when compatible registration is open and the drawing is unlocked and unpublished. Otherwise it shows **Hot Spot check-in**, which jumps to guest instructions at `#arrival`. This is also the static fallback while configuration loads or JavaScript is unavailable. The original `#hot-spot` links still reach the full Hot Spot section.

Organizers can explicitly pick **Hot Spot check-in**, **Where to watch** or **Getting here**. All three remove the entry invitation and form, including the security widget, and leave group pass instructions and private entry recovery available. The public check-in button never opens the volunteer scanner. No choice changes registration, results, the door, email delivery or the homepage media selection. See [the organizer procedure](DRAWING.md#organizer-workflow) and [release notes](OPERATIONS.md#homepage-button-release).

## Organizer access management

Organizer access now has two roles: admins retain the existing entry, drawing, export and volunteer controls; only a configured super admin can manage the admin roster. The roster is private D1 data, with protected configured accounts for recovery. Weekly reporting stays at its existing destination. Platform supplies the API client, crypto/request/mail primitives and confirmation dialog; Chile Drop owns membership, role policy and database/API contracts. See [Operations](OPERATIONS.md#organizer-access-management).

## Remaining decisions and limitations

On November 7, the organizer deferred the items below until later. Keep the current registration, door and retention settings until separately directed. Domain cutover and public indexing were subsequently authorized November 17. These are a handoff list, not authorization to implement or publish them automatically.

| Item | What is still needed |
| --- | --- |
| Registration close/drawing announcement | Organizer-selected dates and public wording; manual controls already exist |
| Arrival and admission fulfillment | Check-in location and final door staffing; QR passes, together-only group arrival, restricted volunteer check-in and organizer-set cutoff are deployed; see [Check-in](CHECK_IN.md) |
| Visitor logistics | Approved public viewing map, parking, street closures/access and accessible routes/restrooms |
| Homepage film | A separate approved YouTube video would be needed to enable the optional homepage player |
| Final visitor logistics | Approved information remains pending; domain cutover and public SEO indexing were authorized November 17 |
| Waitlist | Volunteers may admit whole waitlisted groups at the door after the reservation cutoff when space permits; no automatic promotion, cancellation/reallocation or second drawing workflow |
| Data retention | Organizer-approved retention/deletion schedule; there is no automatic campaign-wide purge |
| Mail observability | Provider acceptance is recorded; no delivery/bounce webhook or automatic inbox-delivery confirmation |
| Future edition | Single-event schema and hardcoded email/API/calendar details need review; do not reset the existing drawing/database |

## November 4 implementation: group QR and volunteer admission

Every verified group receives a selected or waitlisted result email with a group QR when organizers publish. The waitlist message welcomes public attendance while making Hot Spot admission conditional. One code covers the whole group; everyone checks in together, and wristbands handle re-entry.

Organizers add/revoke volunteer emails, set a reservation cutoff in Mountain Time, open/close check-in and view initial-admission totals/recent groups. The cutoff starts unset and check-in starts closed. Selected reservations are held until the cutoff; afterward unused reservations are released and volunteers may admit waitlisted groups at the door when there is room. Staff assess real capacity separately: the counter adds each group's size only on its first admission and does not track occupancy, departures or wristband returns.

A QR scan only verifies. Signed-in volunteers see name, email, party size and status, then confirm the whole group is present and space is available before a guarded server write. Repeated/concurrent scans cannot count a group twice. Volunteers cannot change settings, run the drawing or export guest records. Guest QR links expose pass status but not contact information. See [Check-in](CHECK_IN.md) for procedures, privacy and acceptance limits, and [Operations](OPERATIONS.md#group-qr-and-volunteer-check-in-release) for the separate migration/Worker/Pages release. The production snapshot below records the latest checked release.

November 7 scanner refinement: remove the manual paste-link field and Verify group button. Successful scans bring the result card and its validity badge into view, with keyboard focus on the heading and no animated scrolling for reduced motion. Routine guidance is shortened; both admission confirmations and server checks remain. Capacity and connection-recovery procedures stay in the operator guide, and actual request failures still prompt a rescan.

The organizer confirmed completion of the isolated phone rehearsal on November 7, including selected and waitlisted check-in. This is organizer-reported device acceptance; it does not establish coverage of every phone/browser. Automated tests still use isolated data and stub email. Private rehearsal records remain outside this public repository.

## November 17 custom-domain cutover

The organizer authorized the move to `https://chiledrop.com` and set the GitHub Pages custom domain. The build now uses an empty base path; metadata, assets and the generated calendar follow `_config.yml`. Local preview and browser tests use the configured path. Worker URL configuration sends new access and QR links to the custom domain and accepts the apex, www and previous GitHub origin during the transition. The scanner retains an exact origin/path allowance for older GitHub-address QR images through `legacy_site_base`; signature and staff checks are unchanged.

GoDaddy remains the registrar/DNS host. DNS propagation, GitHub ownership verification, certificate issuance and Enforce HTTPS remain distinct from code deployment; follow [the cutover procedure](OPERATIONS.md#chiledropcom-cutover). The existing noindex setting, API hostname, database, mail sender, signing/encryption keys and event/drawing settings are unchanged. The historical snapshot below remains dated November 7.

Read-only checks at 2:18 p.m. Mountain Time on November 17 confirmed verified domain ownership, valid apex/www DNS, an approved certificate covering both names and HTTPS enforcement already enabled. HTTP and www requests redirect to `https://chiledrop.com/`. The live HTTPS homepage loaded the drawing form with “Entries are open” and all required inputs. This confirms browser access to public configuration; no real entry or test email was submitted.

## Verified production snapshot

Read-only checks on **November 7, 2026** established:

| Surface | Evidence |
| --- | --- |
| Pages application release before this docs update | Commit `190c491`; [successful workflow 42432457669](https://github.com/aindaco1/nob-hill-chile-drop/actions/runs/42432457669) |
| Public health | `/health`: `ok: true`, `emailConfigured: true`, `ticketsConfigured: true` |
| Registration | `/api/config`: `registrationOpen: true`, `capacity: 2000`, `locked: false`, `revision: 0` |
| Form and display | Group-size maximum 8; current location/recording-consent contracts; homepage animation; public Pages still has noindex |
| Published results | `/api/config`: `resultsPublished: false`, `results: null` |
| Worker version | `ff9d70e8-486b-427b-9789-ae619ba29980`, 100% traffic |
| D1 binding | `DB` points to `7afb3b21-843c-4967-bda4-edc5272e9a3c` |
| Schema | No pending D1 migrations |
| Service configuration | Expected D1 binding and mail, outbox and ticket-signing secret names were present |
| Schedules | Every-minute outbox dispatcher and Monday `16:00 UTC` weekly report trigger present |

The production checks above did **not** log in, query private entrants, send email, prove inbox delivery or run a drawing. `emailConfigured` checks configuration shape, not provider validity. Future agents must recheck live state for operational tasks. See [Operations](OPERATIONS.md).

## Source provenance

The starting ZEMA Landing structure was taken from commit `ea02ebc8594569cdeee35a3c959c8196479ea911`. The immutable Platform commit and package versions are recorded in [platform.json](../platform.json). This project does not automatically track either upstream's latest code.

## November 17 countdown share preview

Social previews use a 1200×630 Worker-generated PNG showing days, hours, minutes and seconds until the existing midnight Mountain Time drop. It is a timestamped snapshot when a crawler fetches the image, not an animated clock within an existing post. At midnight the image changes to “Happy New Year, Albuquerque!” Existing shares may retain the social platform's cached image.

The design reuses the chile artwork and brand fonts. The website and image share countdown arithmetic; `_data/event.yml` owns the date/time and public event details. Pool's resvg PNG pattern is reused without campaign storage or financial logic. A timeless image from the same template is the failure fallback. Registration, drawing and event operations are unchanged.

The organizer subsequently authorized public SEO crawling and indexing. Preview mode is disabled: robots.txt allows all crawlers and advertises the sitemap. The sitemap derives public pages from their metadata; private entry/admin/pass/check-in pages retain noindex and are omitted. This supersedes the temporary social-crawler-only exception and the earlier indexing deferral. Actual search inclusion and timing remain up to search engines.

The homepage search title includes Albuquerque, New Year's Eve and the event year. Public rules/privacy pages have distinct summaries reused in social metadata. Homepage Event markup describes the public celebration, using the existing December 31 date and venue address; it does not present the Hot Spot drawing as a guaranteed ticket offer. Public viewing's start hour and the event end time remain unannounced. See [Development](DEVELOPMENT.md#search-metadata) for the shared metadata sources.
