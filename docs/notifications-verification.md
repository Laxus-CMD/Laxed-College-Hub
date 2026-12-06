# Notifications: verification record

What has been checked, by what, and what has **not**. Nothing here is a claim about real devices unless a row says a person did it.

## Automated (run locally and in CI)

| Area | Where | What it proves |
| --- | --- | --- |
| Time zones, DST gap/overlap, midnight, term dates | `server/notify/zoned.test.ts`, `plan.test.ts` | Reminders land at the wall-clock time in the student's zone (Manila, New York) |
| Endpoint allowlist (SSRF) | `endpoint.test.ts`, `transport.test.ts` | Only real push services are ever contacted |
| Subscription lifecycle, isolation, late requests | `push.test.ts` | One account cannot see, move, rename or remove another's device; late register/remove cannot undo each other; removal keeps no keys; sign-out, logout-everywhere and password change remove devices; disabled accounts and idle devices are skipped |
| Planning and cancel/revive | `engine.test.ts` | No duplicates from repeated saves/imports; done/deleted/moved sources cancel; undo revives; non-opted-in students get nothing |
| Dispatch | `engine.test.ts` | Per-device delivery, retry for the failed device only, deadlines, quiet hours, attempt cap, lease recovery, stale claim cannot overwrite, kill switch plans but does not send, no titles in the queue |
| Pomodoro timers | `engine.test.ts` | Set/cancel ordering in both directions, caps, clamping, sign-out cancels the browser's timers |
| Briefing, weekly, batching, controls, pilot | `smart.test.ts` | Counts from saved data, empty day sends nothing, three deadlines become one push, pause and category hold, admin-only switches with audit, pilot group |
| Inbox | `inbox.test.ts`, `src/features/notifications/*.test.tsx` | Own items only, ties at a page edge, optimistic read with rollback, late answers after an account change are ignored, bell hidden for guests |
| Service worker | `tests/pwa.test.ts` | No fetch/cache; shows text only for the stored account fingerprint and unexpired messages; plain notification otherwise; opens only fixed places |
| Real Postgres concurrency | `server/notify/postgres.test.ts` (CI only, needs `TEST_DATABASE_URL`) | Five dispatchers at once send 40 reminders exactly once; concurrent planning, timers and endpoint registration stay consistent. **Skipped locally: not yet run by anyone** |

Local run on 2026-12-06: type check, lint and build clean; all tests pass against the embedded Postgres (PGlite, one connection). The real-Postgres test and the CI jobs have not run yet because nothing is pushed.

## Performance (rough, embedded Postgres)

`node scripts/notify-bench.ts 100 1000` (made-up students: 6 weekly classes, 25 open tasks, 1 device each; embedded single-connection Postgres on a laptop, **not** Neon):

| Students | Reminders queued | Planning | Pushes in 20-job runs |
| --- | --- | --- | --- |
| 100 | 3,300 (33 each) | 1.2 s total (12 ms each) | 1,200 pushes, 61 runs, about 0.33 s per run |
| 1,000 | 33,000 | 63 s total (63 ms each) | 12,000 pushes, 601 runs, about 0.29 s per run |
| 10,000 | not measured | not measured | not measured |

How to read it: planning per student grew with table size on the embedded database, which has no real indexes planner tuning or parallelism; a real Postgres should do better, but that is a guess until `TEST_DATABASE_URL=... node scripts/notify-bench.ts 1000` is run against one. A 20-job run taking about 0.3 s with an instant fake push leaves almost all of a 15 s budget for real network calls. Planning happens after a save (awaited, one student) and in the dispatcher's sweep (25 students per run), so planning 10,000 students for the first time would take many runs. Connection use: one pooled connection per run step (the pool is 5), no transaction held across a network call. These are proposed test sizes, not claims about College Hub's usage. Cost: no paid service is added; the scheduler is a free GitHub schedule; extra database work is the queue tables (about 33 rows per student for two days ahead, deleted after 14 days) and the dispatcher waking Neon about every 10 minutes (compute-hour use not measured).

Client bundle: the notification UI, store and settings are part of the main chunk (the production build was already warning about chunk size before this work). Not measured separately.

## Failure injection

| Scenario | Covered by |
| --- | --- |
| Push service 404/410, 429 with `Retry-After`, 5xx, network error, timeouts | `transport.test.ts`, `engine.test.ts` |
| Invalid subscription, device removed during dispatch, account moved devices | `push.test.ts`, `engine.test.ts` |
| Worker died mid-job, overlapping dispatchers, slow worker that lost its claim | `engine.test.ts`, `postgres.test.ts` (CI) |
| Source deleted/finished/moved, preference or category changed, account disabled meanwhile | `engine.test.ts` |
| Offline edits and delayed saves | The reminders follow saved server data only: a save re-plans after it commits, marks the student dirty in the same transaction, and the dispatcher repairs a lost re-plan (`engine.test.ts`) |
| Notification code failing must not stop core features | The save hook swallows errors, logout swallows device errors, the inbox/bell fail quietly in the app (`store` tests). Not covered: database outage during a dispatch (not simulated) |
| Application update during unsaved edits | The worker never takes over a tab and has no cache (`tests/pwa.test.ts`) |
| Browser storage corruption | The fingerprint and counters degrade to "plain notification" and "start again" (`pushStorage`); not covered by a test |

## Platform matrix: all NOT YET VERIFIED

A person with the real device must tick these. Record date, device, browser version and result.

| Platform | Install | Permission | Subscribe | Foreground | Background | Locked | Tap opens right place | Badge | Revoke | Account switch | Update | Offline/reconnect |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| iPhone, Home Screen app (iOS 16.4+) | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| iPhone, Safari tab (should say install first) | n/a | ☐ | ☐ | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| iPad (Home Screen app) | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Android Chrome (tab) | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Android installed app | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Desktop Chrome | ☐ | ☐ | ☐ | ☐ | ☐ | n/a | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Desktop Edge | ☐ | ☐ | ☐ | ☐ | ☐ | n/a | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| Desktop Safari | ☐ | ☐ | ☐ | ☐ | ☐ | n/a | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ |
| An unsupported browser (graceful message, app still works) | n/a | n/a | ☐ | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | ☐ |

Also check by hand once: the live response headers on `/sw.js` and `/manifest.webmanifest` on a Vercel preview (CSP, `Cache-Control: no-cache`); installability on Android Chrome without a fetch handler (if it fails, add an empty fetch listener that never responds and relax the test); a real push through the real push service for each family (Chrome/FCM, Safari/Apple, Firefox); the bell and settings in a real browser at phone and desktop widths with a keyboard and a screen reader.

## Release blockers (current)

1. Independent Codex review: first pass done on 459b5ab (CHANGES REQUIRED, 17 findings, all fixed, see notifications-security.md). A second pass on the fixes is still needed, and the review itself could not run or inspect real Postgres, devices or Vercel.
2. Physical-device matrix above: not run.
3. Real-Postgres CI job: not yet run.
4. Privacy Policy and Terms not yet updated for notifications.
5. Live Vercel deployment checks (headers, scheduler secret, migrations 011 to 013 in a preview database).
6. Owner decisions: production VAPID keys and `CRON_SECRET`, the scheduler variable, pilot list, activation.
