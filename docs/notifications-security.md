# Notifications: threat model and privacy

Scope: the subsystem described in [notifications.md](notifications.md). Written for the owner and reviewers. "Mitigation" names where it lives; "residual" is what is left.

| # | Threat | Mitigation | Residual risk |
| --- | --- | --- | --- |
| 1 | **Broken access control**: reading or changing another student's devices, settings, inbox, timers or reminders | Every query is keyed by the user id taken from the session, never from the request. Device ids, inbox ids and timer ids from the request are only ever matched together with that user id. Tests: `push.test.ts` (isolation), `inbox.test.ts`, `engine.test.ts` | None known. Postgres row-level security is not used. |
| 2 | **Cross-account leakage on a shared browser** | One reconciler unsubscribes the browser the moment the signed-in account changes or ends, before any network call; the server removes the device on logout, logout-everywhere and password change; a device that moves to another account is re-bound and cannot be reached for the old one (send query joins device, job owner and `is_active`); the service worker shows text only if the message's account fingerprint matches the fingerprint the page stored from the server's answer; inbox state is memory only and cleared on account change; a "wanted" marker lets only the same account re-subscribe silently (a subscription left over from an unfinished sign-out, with no marker, is adopted by the next account to sign in and the server logs the move) | Signed out offline while the push service is also unreachable: messages for the old account may still be delivered, as plain "College Hub" notifications (the fingerprint is gone). The device is removed on the next 410 or after 30 idle days. |
| 3 | **Subscription hijack / tampering** | The endpoint is a capability, so it is never returned by any API, never logged (only its SHA-256), blanked on revoke (database CHECK). A late or replayed register/remove is ordered by the browser's own sequence number; a removal leaves a keyless marker for 7 days | Someone who already holds a victim's endpoint **and** auth secret could register it under their own account. Those only ever live in the victim's browser and this database. Re-binding is logged (`push.rebound`, without the address). |
| 4 | **SSRF through a stored endpoint** | Host allowlist of real push services, `https`, port 443, no credentials, no IP literals; checked at registration and again at send; no redirects; 8 s timeout plus a 10 s hard cap | A push service host being compromised or sold. Accepted. |
| 5 | **Unauthorized dispatch / scheduler abuse** | `POST /api/internal/dispatch` needs `Authorization: Bearer $CRON_SECRET` (32+ characters), compared as SHA-256 digests in constant time; 404 when unset; failed attempts rate-limited per IP; mounted outside cookie/session handling, so CSRF does not apply; response is counts only; a dispatch is idempotent so extra calls only cost compute | A leaked secret lets someone trigger runs (not send arbitrary content: content comes from the database). Rotate by changing the variable and the repository secret together. |
| 6 | **Secret exposure** | VAPID private key and `CRON_SECRET` only in server environment; never in a response; build fails if a bundle contains the value of a variable whose name contains SECRET/PRIVATE/etc. (`scripts/secrets.ts`); `.env` is not tracked; nothing is logged from config | Misconfigured Vercel scope (a preview getting production keys). The guard below limits what a preview can do. |
| 7 | **Malicious payloads / XSS / open redirect** | Payload is built by the server from fixed fields, clipped, with a route from a fixed list; the worker ignores anything that does not have the exact shape, never uses a URL from a message, opens only its own scope plus `?open=<fixed list>`; the app follows only the same list; React escapes all text; the inbox shows server-written text | None known. |
| 8 | **Service worker cache poisoning** | No fetch handler, no caches (a test fails if one appears). Updates never take over an open tab | None. |
| 9 | **Notification spam / abuse** | Per-account database rate limits (changes 30/min, test 3/h, timers 60/min, inbox reads 120/min); 10 devices per account; 5 running timers; `expires_at` drops late reminders; per-category switches; quiet hours | A student can still spam themselves with timers within limits. |
| 10 | **Denial of service** | Bounded batches and a time budget per run; leases so a dead run does not hold jobs; 4 concurrent sends; failures retried with backoff and a cap of 5; kill switch (`PUSH_DISPATCH_ENABLED`) | A very large backlog after an outage is worked off in bounded batches over several runs. |
| 11 | **Previews and local runs touching production data** | `notifyEnv` needs `VERCEL_ENV=production` (or an explicit allow flag with its own database and keys); every notification write and read, including the save hook and logout, is skipped otherwise | Setting the allow flag against a shared database. Documented as forbidden. |
| 12 | **Sensitive lock-screen content** | Private by default: generic text ("Class starting soon"); class and task names only if the student chooses "Class and task names"; queue rows hold ids, not titles | The detailed mode puts names in the push payload (encrypted to the browser) and the inbox. It is opt-in. |

## Privacy and retention

| Data | Kept for | Notes |
| --- | --- | --- |
| Push subscription (address, keys, device label) | While the device is active; address and keys are deleted when it is removed, goes silent for 30 days is skipped, or the account is deleted (cascade) | Keyless marker for 7 days to order late requests |
| Notification settings | Until the account is deleted | Includes time zone |
| Reminder queue (`notification_jobs`) | Waiting jobs until their deadline; finished, failed, cancelled or expired jobs 14 days | Ids and numbers only |
| Delivery records | With their job (14 days) | Status code only |
| Inbox (`notifications`) | 90 days, or until dismissed | Holds the text shown; detailed mode stores names |
| Security log entries for re-binding | 90 days, with the rest of the audit log | No endpoint |
| Logs | Request line and status only, as before | No bodies, endpoints, keys or notification text |

The Privacy Policy (`public/privacy.html`) must be updated to mention notifications, devices and these periods before notifications are switched on for anyone.

## Account deletion and device removal

Deleting an account cascades to devices, settings, jobs, deliveries, inbox and planning state. Removing a device (list, sign-out) drops its address and keys immediately. Signing out everywhere removes all devices.

## Open items

- Review by Codex (independent) is pending and required before release.
- A security review of the real push path needs a physical device and the real push services.
- Privacy Policy update (above).

## Independent review (Codex), 2026-12-06

The first independent review of branch head 459b5ab returned CHANGES REQUIRED with 17 findings (N01 to N17). All were checked against the code and treated as valid. Fixed in the commit that follows it:

| Finding | Fix |
| --- | --- |
| N01 stale registration restores the old account's fingerprint | Every registration carries the account it was started for and the server refuses it under any other cookie; work that starts before a sign-out or switch writes nothing and is undone (generation marker); push changes are serialized across tabs with Web Locks |
| N02 a browser can undo a remote device removal | A refresh (the app saying it is still there) can no longer create, move or bring back a device; only an explicit enrol can. A removed device makes the browser let go and forget its choice |
| N03 a send result mutating a moved device | Every device update and delivery record is conditioned on the registration the send was started for, and the device is re-checked just before each send |
| N04 logout under a newer session | The logout is sent at once, before any browser work, using the device address kept at set-up |
| N05, N06 batch followers | Handed back when the run runs out of time, and held to the carrier's retry time |
| N07 timers | A claimed timer alert is cancelled by a pause; the alert re-checks its timer version just before sending (this narrows, but cannot close, the window: a request already on the wire cannot be recalled); the cap is one lock per student |
| N08 time zone change | A waiting reminder moves to its new time instead of staying at the old one |
| N09 settings race | Read, change and write happen under one lock; turning on never resets existing settings |
| N10 test button bypasses the pause | The test button honors the pause and the system hold, and fails closed |
| N11 late sends | Expiry and time-to-live are worked out per request; jitter is applied before the push service's minimum |
| N12 function budget | Test sends run in parallel with a deadline; cleanup is skipped when the run took long |
| N13 saves depending on notifications | The save hook only runs for eligible (pilot) students and once the tables exist |
| N14 lost timer stop | The latest timer instruction is kept on the device until the server has it and re-sent on reconnect |
| N15 VAPID rotation | A subscription made with an old key is replaced, for the same account only |
| N16 inbox rollback | A failed dismissal puts back only its own item |
| N17 weak race test | The real-Postgres registration race uses distinct numbers and checks the winner |

Still open from that review: UNVERIFIED items (real Postgres, devices, Vercel, live browser behavior) and the owner decisions. A second independent pass on the fixes is recommended.

Second-pass review notes (code-reviewer on the fixes): a browser whose own address changed carries on as the same device; the old address is removed on the server after a key rotation; the browser's permission prompt is shown before the lock so it cannot hold up a sign-out in another tab; an empty daily briefing ends instead of being cancelled and revived; housekeeping is skipped when a dispatch ran 18 s or more, so a consistently slow dispatcher would stop cleaning up (watch `last_run`). The concurrency tests that rely on advisory locks (settings race, timer cap) only prove anything on real Postgres, which is CI-only; Web Locks across tabs is untested in jsdom.
