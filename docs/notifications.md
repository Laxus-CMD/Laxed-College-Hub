# Notifications: design and operation

Delivery is **best-effort and at-least-once**. Nothing here promises exact timing or exactly-once delivery. "Accepted" means the browser's push service took the message, not that a screen showed it.

## Principles

- Reminders are a **derived** subsystem. The student's saved data stays the only source of truth; jobs are computed from it (`server/notify/plan.ts`) and can always be recomputed.
- Server-confirmed data only. Guests get no background notifications and nothing is uploaded for them.
- A push subscription belongs to a **browser**, not an account. Every path that changes who is signed in removes or re-binds it (see Account isolation).
- Off by default. `notifyEnv` (`server/notify/env.ts`) needs `NOTIFICATIONS_ENABLED`, a production deployment (or `NOTIFY_ALLOW_NON_PRODUCTION` with its own database and VAPID keys) for anything to run, and also VAPID keys plus `PUSH_DISPATCH_ENABLED` to send. Where `VERCEL_ENV` is not set (self-hosting or a local run) it stays off unless `NOTIFY_ALLOW_NON_PRODUCTION` is set, so a local `.env` pointing at production data cannot send. A preview that shares the production database touches no notification table.
- Payloads and queue rows carry ids and generic text. The words are written when a reminder fires, from the saved data and the student's preview choice (private by default).

## Data (migrations `011`, `012`, `013`, additive only)

| Table | Purpose |
| --- | --- |
| `push_subscriptions` | One row per browser. `endpoint_hash` unique: one endpoint, one account. A revoked row keeps no address or keys (CHECK). `client_seq` orders a browser's register/remove requests. `last_reconciled_at` is refreshed on each launch; devices silent for 30 days are skipped. |
| `notification_settings` | One JSON row per account, created when notifications are first turned on (that is the opt-in). Read back safely (invalid fields fall back to defaults). |
| `notification_jobs` | The queue. Unique `(user_id, dedupe_key)`. `run_at` (next attempt) is separate from `due_at` (intended time) and `expires_at` (after this it is dropped, never sent late). States: pending, processing, sent, retry, failed, cancelled, expired. `claim_id` + `lease_until` guard a claim. Ids and numbers only in `payload`. |
| `notification_deliveries` | One row per job per device, so one device accepting says nothing about the others. |
| `notifications` | The in-app inbox, written when a reminder fires (not for timers). `job_id` is `ON DELETE SET NULL` so cleaning old jobs keeps the inbox. |
| `notification_controls` | Operator switches (`paused`, `disabled_categories`) and the last dispatcher run (013) |
| `notification_state` | `dirty_since` (set in the same transaction as a save) and `last_materialized_at`. |

All reference `users` with `ON DELETE CASCADE`, so deleting an account deletes its devices, settings, jobs and inbox. Source ids (class, task) are deliberately not foreign keys.

## API

`/api/notifications` (signed in; whose data it is only ever comes from the session): `GET /config`, `PUT/DELETE /subscription`, `GET /devices`, `PATCH/DELETE /devices/:id`, `GET/PATCH /settings` (omitted = unchanged, `null` = reset to default), `PUT/DELETE /timers/:timerId` (Pomodoro), `GET /inbox`, `POST /inbox/read`, `POST /inbox/dismiss`, `POST /test` (3 per hour). Rate limits use the shared database limiter, per account. Body shapes are strict Zod schemas.

`POST /api/internal/dispatch` runs one dispatcher run. Bearer `CRON_SECRET` only: no cookie, no session; mounted before the CSRF/session middleware; secrets compared as SHA-256 digests with `timingSafeEqual`; 404 when no secret is set or notifications are off; failed attempts rate-limited per IP. Returns counts only.

`POST /api/auth/logout` accepts an optional `{endpoint, seq}` so the server removes that browser's subscription (and its running timers) in the same request.

### Endpoint safety (SSRF)

Only `https` addresses on `fcm.googleapis.com`, `updates.push.services.mozilla.com`, `push.services.mozilla.com`, `*.push.apple.com` and `*.notify.windows.com`; no credentials, no IP literals, port 443 only, at most 2048 characters. Checked at registration (400) and again at the moment of sending. The sender never follows redirects and times out.

## Delivery

`PushTransport` (`server/notify/transport.ts`): `web-push` 4.0.0 (MPL-2.0; deps `jws`, `asn1.js`, `http_ece`, `https-proxy-agent`) behind an interface, with a fake for tests. 404/410 revoke the device; 429, 5xx and network errors retry; 400/401/403 fail without revoking. Payload `{v, t, tag, cat, title, body, route, exp}`. `t` is a short hash of the account id; `route` is one of `overview|schedule|tasks|notifications`.

### Account isolation

- **Sign-out (any path)**: one reconciler (`src/pwa/pushReconciler.ts`) watches the signed-in account id. When it changes or ends (sign out, another tab, an ended session, a deleted account) the browser first unsubscribes locally and clears its fingerprint, with no network needed, so a push still on its way is refused by the push service. `signOut` also sends the endpoint to `/auth/logout`.
- **Sign out everywhere and password change** revoke every device of the account (this device registers again when next opened).
- **Another account on the same browser**: registering an endpoint that belongs to someone else moves it (`push.rebound` is logged, without the address) and the old account can never be sent to it: the send query joins the subscription to the job's account and to an active user.
- **Late requests**: every register/remove carries the browser's own increasing number; an older one is ignored, and a removal leaves a keyless marker for 7 days so a delayed registration cannot undo it.
- **Service worker** (`public/sw.js`): shows the text only when the message's account fingerprint equals the one the page stored (from the server's answer, never from the page's saved sign-in) and the message has not expired. Anything else, including garbage, is shown as a plain "College Hub" notification (a browser asked for visible pushes must show something). The worker stores only that fingerprint and no academic data.
- **Residual risk**: if a browser is signed out while offline and its push service is unreachable too, messages for the old account could be delivered, but as plain notifications. The registration is dropped on the next send (410) or after 30 days idle.

## Engine

- **Plan** (`plan.ts`, pure): class reminders (lead 5/15/30/60 minutes, inside the student's time zone, honoring term dates, expiring at class start), assignment and task reminders (lead hours; a date without a time is due 23:59; exams count as assignments), optional overdue reminders. A row that cannot be read is skipped.
- **Materialize** (`materialize.ts`): one transaction that locks the student's `notification_state` row, upserts wanted jobs (a cancelled one that is wanted again is revived), cancels waiting jobs that are no longer wanted, and clears only the dirt it saw. After a save the route re-plans (awaited, errors swallowed) and the save also marks the student dirty in its own transaction, so a lost re-plan is repaired by the next dispatcher run.
- **Dispatch** (`dispatch.ts`): expire; plan dirty/stale students (only those who opted in); claim a bounded batch with `FOR UPDATE SKIP LOCKED` and commit before any network call; per job re-check the account is active, the category is on, and the job is still in the plan; hold during quiet hours (or drop if that would pass the deadline); write the inbox row; send per device; finish only if the claim is still the same. Time-budgeted (12 s by default; the function is built with `maxDuration` 30 in `scripts/build-vercel.ts`, which should still be confirmed live). Retries use exponential backoff with jitter, honor `Retry-After`, never pass the deadline, and stop after 5 attempts.
- **Timezones**: UTC instants; class times are wall-clock in the account zone (`Asia/Manila` only until the student picks one); DST gaps resolve forward, overlaps to the first occurrence (`zoned.ts`, tested with New York and Manila).
- **Pomodoro** (`timers.ts`): the app tells the server how much time is left; the server stores the end moment as a job, with the browser's own sequence number so a late request cannot revive a cancelled timer. Not held by quiet hours; no inbox row. A timer's alert is kept for 15 minutes after its end; with a 10-minute best-effort scheduler some will arrive late or be skipped, so the app should say timer alerts are not exact.

### Smart notifications (phase 6)

- **Daily briefing and weekly summary** are planned like any reminder (`day` jobs at the student's chosen time, good for 3 and 6 hours) and counted from the saved data when they go out (`summaryWords`): classes (respecting term dates), assignments due and tasks due. Plain arithmetic, no model, no completed-task statistics (tasks have no completion time). An empty day sends nothing. Private mode shows counts only; detailed mode adds the first class time.
- **Fewer notifications**: three or more deadline reminders (assignment, task, overdue) for one student in one run go out as a single push; each keeps its own inbox entry. Classes and timers are never combined. Quiet hours, per-category switches and expiry already limit the rest; there is no hidden suppression of a reminder the student asked for.
- **Controls** (`notification_controls`, migration 013): `paused` and `disabled_categories`, set by an admin (`PUT /api/admin/notifications/controls`, audited); held reminders stay queued. `GET /api/admin/notifications` returns counts; `displayed` and `opened` are `null` because they cannot be observed here. The last run is recorded.
- **Pilot**: `NOTIFY_PILOT_EMAILS` limits notifications to listed accounts (others see nothing, and their reminders are dropped at send time).

Rollout, deployment, rollback and incident steps: [notifications-rollout.md](notifications-rollout.md). Threats and retention: [notifications-security.md](notifications-security.md). What has and has not been verified: [notifications-verification.md](notifications-verification.md).

### Race windows that cannot be closed

A push accepted by the push service just before a cancel; a crash after sending and before the job is finished (may send twice). Mitigated by the notification `tag`/`Topic` (the device replaces rather than stacks) and per-device delivery rows.

## Scheduler (Vercel Hobby)

No Vercel cron is configured: Hobby limits were not verified and an unsupported entry can fail a deploy. `.github/workflows/notify-dispatch.yml` calls the endpoint every 10 minutes and does nothing until the repository variable `NOTIFY_DISPATCH_URL` and the secret `CRON_SECRET` are set. GitHub scheduled runs are best-effort: often late, sometimes skipped, and paused after about 60 days without repository activity. A 15-minute class reminder will sometimes arrive late or be dropped as expired; the app must say reminders are best-effort. The dispatcher also runs the cleanup of expired sessions, old jobs (14 days), old inbox rows (90 days) and removed devices (7 days).

## Operating it

Environment: `NOTIFICATIONS_ENABLED`, `PUSH_DISPATCH_ENABLED` (kill switch: with it off, jobs are still planned and wait or expire), `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (`mailto:` or `https:`), `CRON_SECRET` (32+ characters), `VERCEL_ENV` (set by Vercel), `NOTIFY_ALLOW_NON_PRODUCTION`. Keep the private key and `CRON_SECRET` scoped to Production; the build check already refuses a bundle containing the values of variables whose names contain SECRET, PRIVATE and similar. Generate keys with `node -e "console.log(require('web-push').generateVAPIDKeys())"` and never commit them. Rotating the VAPID keys invalidates every subscription: browsers must subscribe again (the app does so on next open when the public key changed).

The first time sending is enabled in production, run the dispatcher once: it plans every student who opted in.
