# Roadmap

## Heather's Ralston Valley SD queue status
- [x] Load every page of judge panel statuses so large events cannot show submitted SD scores as pending; use a submission-scoped lookup for scoring-screen locks. Verified Heather's live queue: Ralston Valley Small Varsity DI Game Day shows Scored/Submitted, not Pending. All 230 tests pass; no scores changed. Publish required for the live portal.

## UCA December Dropbox export stuck at 374 of 377
- [x] Three videos failed with Dropbox download_failed although each file downloads in full from the video host; resending them succeeded (377 of 377). Export now resends such failures automatically, up to three attempts; the automatic resend is covered by a rule test only, not a live transfer.

## Scoresheet preview fails on invisible characters
- [x] All PDF builders (scoresheet download/preview, emailed scoresheet, standings, averages) clean undrawable characters before drawing; 17 UCA December comments had hidden control characters removed with visible text unchanged.

## Current division scoresheet templates
- [x] Downloads, email attachments, standings and averages use the current division template with corresponding saved entries; current field IDs take precedence over historical copies, and old-only criteria never add maximums.
- [x] 214 tests pass. Signed-in downloads verified Gremlins/Jr. Midgets at 42.50 and Shade at 92.00; Gremlins Jumps is 2.00 + 1.30 and standings match 88.69%. All 14 PDF pages visually checked with no clipping/overlap. Browser/email renderers produced identical submitted-fixture text; email sender deployed, but no real email was sent. Preview can still include drafts; downloads and emails use submitted scores only. Full review-resolver consolidation remains outside this request.

## Portal spinning across multiple accounts (Dec 16)
- [x] Hosted backend recovered and now responds normally; database and connection pool are up with low connection usage. Signed-in admin dashboard and public sign-in page both loaded with no spinner, runtime errors or server failures; no app-code or data changes were needed.

## All Star Non-Tumbling stunt difficulty values
- [x] Align the seven Stunts difficulty choices (0, 8.5, 9.0, 9.5, 10.0, 10.5, 11.0) with the other International templates; verify saved scores remain unchanged.

## All Star Elite dropdown values
- [x] Recovered the exact original Running/Standing Tumbling choices by storing the dropdown option ID; recovery left score points, totals and statuses unchanged. Both scoring forms persist exact choices for future saves; 203 tests passed and the signed-in Apex admin window showed both original 1.5 selections with no test writes or runtime errors. Josh's admin account later re-saved Apex with both corrected choices at 1.5.
- [x] Audited every B1/T1 dropdown on International Level 1 and International Level 2-7; corrected 24 numeric option values so labels equal awarded points.
- [x] Applied guarded template-only migration 0022; current-event checksums stayed identical for all 37 scores and 125 score details. All 189 tests passed; signed-in Apex B1/T1 controls displayed corrected options with no runtime errors and no score saves.
- [x] Judge/admin dropdowns now display an older unmatched saved value instead of a blank Choose prompt; verified both Apex T1 fields still show Saved score 2.50. Publish to put this display safeguard on the live site.

## Scoring-interruption safeguards
- [x] Judge scoring: device backup of unsaved entries with restore after reload, automatic retry on connection failures with a persistent Not saved banner, submission confirmed by read-back, offline indicator and leave warnings. 185 tests pass; simulated-outage browser run verified restore, retry, failure banner, confirmed save and leave prompt with all writes stubbed (no real score saved).
- [x] Admin scoring window: persistent Not saved banner with Try again, offline indicator and close-tab warning (no device backup or auto-retry there). Not exercised in the running app.
- [x] Published commit 4f312a2 at 2026-12-16 05:23 UTC so the live admin and judge screens recover exact saved choices and retain the interruption safeguards; a real judge save on the live database has not been exercised.

## Portal access denied for all accounts
- [x] Restore hosted backend connectivity, then verify admin and judge roles load without Access Denied.
- [x] Backend restarted and reported healthy; roles intact (32 admin, 154 judge, 803 gym_coach, 3 portal_admin). Signed-in check loaded the admin and judge portals with no Access Denied and no console errors; live portal pages all respond. Mobile coach app uses its own sign-in and was not exercised.

## Revenue report event status
- [x] Add stored event status to the existing atomic aggregate and preserve it in endpoint validation, without changing credentials, access or counting rules.
- [x] All 162 tests pass, including SQL-to-response checks for open_for_scoring/completed/archived and exact pre/post field/count equality. Deployed revenue-report; live SQL definition/grants verified, all 12 event counts/months unchanged, wrong credentials return 401. Successful live dashboard-secret call remains unexercised because its value is unavailable.

## AccuScore Scoresheet & Delivery
- [x] Add reviewed-only standalone sending, confirmed delivery status, and fresh PDF preview/download on the request page; response sends include the updated sheet and stay on the request page.
- [x] Verified Osseo's completed UCA request: DELIVERED reads from saved provider status, fresh three-page PDF downloads, confirmation names actual team/recipient, controlled send failure stays on page; mobile fits, no runtime errors, 13 tests passed. No coach emails or score changes made.

## Requested sample scoresheet email
- [x] Sent one reviewed South Fulton UCA sample with PDF and existing AccuScore link to jrowzee@cheerathletics.com; email service accepted it. Team delivery records and receipts remain absent; inbox delivery awaits recipient confirmation. Fixed the PDF date's unsupported narrow space exposed by the real send; nineteen targeted tests passed.

## UCA and USA pre-send audit
- [x] Checked all 134 registered teams: linked coach emails present, valid syntax and matching registration contacts; enabled forms UCA five/USA three. All three existing coach links open signed out on the published domain, mobile fits, no runtime errors.
- [x] Fixed and deployed cutoff-format crash, canonical public email links and checked token persistence; corrected both PDF renderers to show the event timezone. Twenty-eight tests passed; generated real UCA and USA PDFs without sending mail.
- [ ] Administrator readiness: complete/review remaining sheets (latest UCA one pending, USA twelve pending); confirm November 12 2026 3 pm Eastern AccuScore cutoff permits the planned send. No event dates or reviews were changed.
- [ ] Actual sender-domain verification, quota and inbox/delivery/bounce confirmation require a controlled real email/provider check; no coach emails were sent and no delivery records yet exist. Existing external email service retained unchanged.

## Bulk unsent scoresheets
- [x] Add reviewed-only event-wide bulk send, confirmation and per-team progress; skip accepted emails and continue after individual failures.
- [x] Persist sending/failure outcomes and deploy real provider status checks; keep accepted and delivered distinct, and show check failures without mislabeling delivery as failed.
- [x] Twenty-one targeted tests passed; signed-in UCA bulk control stays disabled for its incomplete sheet, status endpoint returns success, desktop/mobile checked. Intercepted-email browser flow verified confirmation, sequential sends, two SENT/one FAILED and retry-only selection without contacting coaches.
- [ ] Confirm actual provider delivery/bounce readback after a real scoresheet send: no existing email receipts were available to check, and no production emails were sent during testing.

## Duplicate panel score save
- [x] Applied panel-scoped uniqueness to the live database without modifying scores; four database regression tests passed, and signed-in Rockwall SD panel shows existing J1 90.00/J2 86.60 intact with no runtime errors. No production score was saved during verification.

## Wrapped comment bullets
- [x] Align wrapped bullet text in editors, previews, and both PDF renderers; seven tests passed, signed-in desktop/mobile editing verified without saving scores, email renderer deployed.

## Dropbox current status and UCA retry
- [x] Correct partial status writes and deploy; seven tests passed and real UCA dialog now reads back 20 completed and 62 failed instead of 82 transferring.
- [ ] Retry UCA exports: blocked pending confirmation because the requested Retry failed (33) is now Retry failed (62), including missing-job responses that do not establish whether files already exist; no new transfers started.

## Unsaved scoring refresh protection
- [x] Initialize judge/admin editable scores only when their scoring context changes, after assignments and saved drafts load; keep validation stable through background refreshes.
- [x] Sixteen targeted tests passed, including retained edits, context switches and live-lock behavior; real USA admin scoring retained an unsaved 7.5 through refresh without saving any score. Judge-account browser verification is unavailable for the requesting account because it has no judge assignments.

## Dropbox tab-return continuity
- [x] Keep protected pages mounted during same-account login refreshes while rechecking server roles.
- [x] Five regressions passed (two reproduced the original unmount); real USA export window remained mounted during tab return and delayed session recheck with no runtime errors. Existing transfer completion was not asserted or new transfers started.

## AccuScore and audio security
- [x] Restrict form configuration to administrators and direct audio access to administrators/recording judges; all three targeted findings cleared on rescan.
- [x] Deploy token-validated coach audio signing and update the review page; four regression tests passed, administrator form access and anonymous denial verified against hosted data.
- [ ] Verify real coach audio playback: blocked because there are currently no review tokens or critique recordings; no production scores or coach links were fabricated.

## Admin scoring assignments
- [x] Resolve judges and panel titles for the submission's division and level; refresh after assignment edits.
- [x] Verify UCA Virtual's Elliott County pop-up and panel switching at desktop and 873px width; six assignment regression tests passed.

## Registered-team export
- [x] Add CSV export with current video status, respecting table search and sorting.
- [x] Verify status tests and signed-in download with real registrations: 13 tests passed; 102-team full export and 2-team searched export match table statuses and division order.

## Monitoring review
- [x] Verify all 12 findings: 8 confirmed, 3 stale, 1 intentional whole-panel admin override.
- [x] Fix scoring input loops/validation and comment line breaks; browser regressions and tests passed.
- [x] Fix email receipts, admin provenance for judge lockout, coach performance display, offline footage retention, and manual-upload retry eligibility.
- [x] Validate changes: 33 tests passed, preview builds clean, signed-in scoring dialog opens with live video and no page errors.
- Live email delivery and coach review with real scores remain unexercised: no existing submitted scores or review tokens; no production scores/emails were created for testing.

## Done
- Compact registered teams table with gray capture-started, yellow awaiting-approval, and green approved rows; status tests passed and live gray/green rows, search, edit, and narrow-screen layout verified.
- Judge portal gap fixes: judge Settings page (profile + avatar + password change), judge top bar aligned with admin, judge Help articles, downloadable judge manual PDF with Help download button.

## Open / blocked
- Training video link pending (admin_settings key training_video_url)
- Test division stand-in (Junior Coed Level 1) — user may name a specific one
- "Password Protection Disabled" security warning unresolved
- Score History hidden from judges (for now): nav link, route, help article and manual section removed; src/pages/judge/ScoreHistory.tsx kept so it can be restored on request
- Chrome error report not reproduced (awaiting exact error/screenshot)

## All Star tumbling point correction (Dec 16)
- [x] 8 submitted T1 scores (3rd Degree, Apex, Bad Legends, Frenzy, Gossip, Int3grity, STEEL, Xcellence) stored tumbling points 1.0 above the selected choice; 16 entries lowered by 1.0 and panel totals recalculated (previous totals: 105.71, 100.95, 97.14, 107.62, 106.67, 103.33, 106.67, 108.10). No mismatches or over-maximum dropdown points remain.

## Scoresheet send readiness check (Dec 16)
- [x] Rehearsed all 677 December scoresheet emails without sending: 650 built with no errors (largest PDF 38 KB), 27 have no submitted scores yet; coach addresses, sender domain and email limits checked.
- [x] Interrupted sends (SENDING for 5+ minutes or UNCONFIRMED) can be resent from the row's Send button with a duplicate warning; bulk sends still skip them.
- [ ] Owner actions before sending: set AccuScore cutoffs on the six December events; assign judges for UCA Medium Varsity (Charlotte) and Super Varsity Non Tumbling Game Day (Marble Falls); finish scoring and reviews; publish.

## Judge queue and standings completeness (Dec 17)
- [x] Audited all 2,833 judge queue entries in the six open events against saved scores: every submitted score shows as scored once the page is refreshed. Standings, division reports, event reports, the submissions list and user lists now read every row (UCA has 1,454 scores; one response holds 1,000).
- [ ] Owner decision: NCA Jenks High School J1 was submitted by Jarett Waters, but J1 for that division is now assigned to Austin Schuetzle-Ellis, whose queue shows it as pending.
- [x] Row-limit audit (Dec 17): all 165 list reads in the portal and its functions compared with live row counts. Standings and the scoring control panel for all six open events were loaded with real data and matched the database exactly (UCA: 1,459 submitted scores, 5,831 entries, 377 teams). Registrations, organizations, invite history and broadcast counts now read every row.
