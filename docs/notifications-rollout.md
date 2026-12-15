# Notifications: rollout, deployment, rollback and operations

Nothing is switched on by this change. Every step below that touches production needs the repository owner.

## Stages

| Stage | What | How it is held back |
| --- | --- | --- |
| A | Development and mocked delivery | Tests use a fake push service. No keys needed. |
| B | Developer-only real devices | Set `NOTIFICATIONS_ENABLED`, `PUSH_DISPATCH_ENABLED`, VAPID keys and `NOTIFY_PILOT_EMAILS=<your email>` on a deployment with its own database (`NOTIFY_ALLOW_NON_PRODUCTION=true` if it is a preview) |
| C | Internal opt-in pilot | Add volunteers' emails to `NOTIFY_PILOT_EMAILS` (comma separated). Everyone else sees no notification controls and gets nothing |
| D | Limited production | Remove the list only after C's feedback is good; consider starting with category switches (`disabledCategories`) holding briefings and weekly summaries |
| E | General availability | After the release blockers in `notifications-verification.md` are closed and the owner approves |

Participation is voluntary: a student must turn notifications on themselves on their own device; nothing is sent to anyone who has not.

### Pilot feedback to collect

Usefulness, delivery timing (late or missing), accuracy of class/task reminders, ease of installing on iPhone, clarity of the permission step, fatigue or too many, battery or slowness they noticed, duplicates, and missed reminders. Compare with the server numbers in the admin view (below); remember "accepted" is not "shown".

## Environment variables

| Name | Where | Purpose |
| --- | --- | --- |
| `NOTIFICATIONS_ENABLED` | Production | Master switch. Off means no notification endpoint, write or read does anything |
| `PUSH_DISPATCH_ENABLED` | Production | Kill switch for sending. Off: reminders are still planned, nothing is sent |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Production only | Push identity. `VAPID_SUBJECT` is `mailto:you@...` or an `https:` address of whoever runs the site. Generate: `node -e "console.log(require('web-push').generateVAPIDKeys())"`. Never commit |
| `CRON_SECRET` | Production + GitHub secret `CRON_SECRET` | 32+ characters. The scheduler's password |
| `NOTIFY_PILOT_EMAILS` | Production | Optional pilot group |
| `NOTIFY_ALLOW_NON_PRODUCTION` | Previews, local | Only with their own database and keys. Never against a shared database |
| `VERCEL_ENV` | Set by Vercel | Without it (self-hosting, local), notifications stay off unless the allow flag is set |

Keep the private key and `CRON_SECRET` scoped to **Production** in Vercel so previews never have them.

## Deployment order

1. Merge the code. The production build runs migrations `011`, `012` and `013` (all additive) before the new function goes live. An older function ignores the new tables, so a rollback of the code is harmless to the data.
2. In Vercel (Production): add the variables above with `NOTIFICATIONS_ENABLED=true`, `PUSH_DISPATCH_ENABLED=false`, and a pilot list. Redeploy.
3. In GitHub: add the repository variable `NOTIFY_DISPATCH_URL` (`https://<site>/api/internal/dispatch`) and the secret `CRON_SECRET`. The scheduled workflow only runs from the default branch.
4. Test the scheduler by hand: Actions, "Notification dispatch", Run workflow. Expect `HTTP 200` and counts.
5. Real-device checks (see the matrix). Use Settings, Notifications, Send a test.
6. Set `PUSH_DISPATCH_ENABLED=true` when ready for the pilot to receive real reminders. The first run plans every opted-in student.
7. Watch `GET /api/admin/notifications` (admin signed in): jobs by state, late waiting, oldest waiting, deliveries in 24 hours, last run. `displayed` and `opened` are null on purpose: they cannot be known from the server.

### Scheduler honesty

GitHub's schedule is best-effort: runs are often 10 to 30 minutes late, sometimes skipped, and it pauses after about 60 days without repository activity. Vercel Hobby cron is not used (limits unverified). Reminders are therefore "usually within minutes", class reminders with short leads are sometimes dropped as too late, and the app says so. If that is not good enough, the only change needed is a more reliable caller of the same endpoint (a paid cron, or a small always-on scheduler).

## Operator controls (admin only, audited)

`PUT /api/admin/notifications/controls` with `{ "paused": true }` holds every send; `{ "disabledCategories": ["briefing","weekly"] }` holds those categories; send `{ "paused": false, "disabledCategories": [] }` to resume. Held reminders stay queued and expire by their own deadline. Environment switches (`PUSH_DISPATCH_ENABLED`, `NOTIFICATIONS_ENABLED`) are the hard stops and need a redeploy.

## Rollback

| Problem | Do this | Data |
| --- | --- | --- |
| Wrong or too many notifications | Pause (control or `PUSH_DISPATCH_ENABLED=false`). Fix. Resume | Nothing lost. Waiting reminders may expire |
| A bad code release | Roll back the deployment in Vercel. The migrations stay (additive) | No academic data is touched by notifications |
| The service worker itself is faulty | Publish a `public/sw.js` that calls `self.registration.unregister()` and set `ENABLED = false` in `src/pwa/register.ts`. A frontend rollback does **not** remove a worker already installed on devices: it updates on the next load of `sw.js` (served `no-cache` on Vercel; GitHub Pages cannot set headers, so the demo may take longer) | Offline data and unsynced edits live in localStorage/IndexedDB and are untouched |
| Notifications must disappear entirely | `NOTIFICATIONS_ENABLED=false`: every notification endpoint except `GET /config` (which answers `enabled: false`, and is how the app knows to hide the bell) answers 404 | Tables stay; delete later if wanted |

Migrations are not reversed in a rollback. To remove the data later, drop `notification_*` and `push_subscriptions` (a deliberate, separate step; nothing else depends on them).

## Incident response

1. Pause sending (control or variable). 2. Note the time, what was sent (counts from the admin view, no content), and which category. 3. If a secret leaked: rotate it (below). 4. If notifications reached the wrong person: record device and account ids from the audit log (`push.rebound`), remove the device, and tell the affected students. 5. Fix, add a test, resume.

## Queue recovery

A run that dies leaves jobs `processing`; they are claimable again when their 2-minute lease ends, up to 5 attempts. After an outage the backlog is worked off in batches of 20 per run, and anything past its own deadline is marked expired, not sent. To clear a stuck state by hand: mark old `processing` jobs as `failed` (`UPDATE notification_jobs SET state = 'failed' WHERE state = 'processing' AND lease_until < now()`). Cleanup of finished jobs (14 days), inbox rows (90 days), removed devices (7 days) runs inside each dispatch.

## Key rotation

- **`CRON_SECRET`:** change the Vercel variable and the GitHub secret together; a run between the two fails with 401 and is retried by the next schedule.
- **VAPID keys:** change both keys. Every existing subscription becomes invalid (the push services reject the new identity), the sender sees 403/410 and drops them, and each browser subscribes again on its next launch when the public key it holds differs (the reconciler resubscribes only for the account that turned notifications on). Announce it; reminders pause until devices reconnect.

## Production activation checklist

☐ Release blockers closed (`notifications-verification.md`) ☐ Privacy Policy/Terms updated and approved ☐ Codex review done ☐ CI green on the final head ☐ Preview checked on a real iPhone, Android and desktop ☐ Production variables set (private key and secret scoped to Production) ☐ Scheduler variable and secret set, manual run returns 200 ☐ Pilot list set ☐ Pause control tested ☐ Rollback rehearsed ☐ Owner says go

## Draft wording for the Privacy Policy (for the owner to review)

"If you turn on notifications we store a push address and keys for each device you choose, your notification settings and time zone, a short queue of upcoming reminders, and a list of the notifications we sent you (kept 90 days, or until you dismiss them). Reminder text is generic unless you choose to show class and task names. You can remove a device or turn notifications off at any time; removing a device deletes its address and keys. Deleting your account deletes all of this."

## Notes for the operator

- An empty or unset `NOTIFY_PILOT_EMAILS` means **everyone**. Clearing it by mistake opens notifications to all accounts (they still need to turn them on). Check it before and after any change.
- Adding someone to the pilot list takes effect when their reminders are next planned (their next save, or within 6 hours); removing someone stops their sends at once.
- `lateWaiting` and `oldestWaitingSeconds` count held jobs (paused or disabled category) as late. Read them together with the controls.
- Planning is done inside the save request for opted-in students. If saves feel slower for them on the real database, measure it and batch the planning writes.
