import type { Db } from '../db.ts'
import { loadSettings } from './settings.ts'

/** A focus or break timer the student started. The server only keeps the moment it ends, so the app can be closed. */
export const MIN_TIMER_MS = 60_000
export const MAX_TIMER_MS = 125 * 60_000
export const MAX_ACTIVE_TIMERS = 5
/** After the end moment, a reminder is no longer worth sending. */
const GRACE_MS = 15 * 60_000

export type TimerResult = 'scheduled' | 'stale' | 'skipped' | 'too-many'

/**
 * Sets (or moves) the end-of-timer reminder for one timer. The student's clock is not trusted: the app sends how much
 * time is left, and the end moment is worked out here. A newer call for the same timer replaces the older one, and an
 * older call that arrives late is ignored. Only the student's own timers can ever be reached, because the key includes
 * the account and the account comes from the session.
 */
export async function setTimer(db: Db, userId: string, timerId: string, phase: 'focus' | 'break', remainingMs: number, seq: number, installationId: string | null, now = Date.now()): Promise<TimerResult> {
  return db.tx(async (t) => {
    // One lock per student, so the cap of running timers cannot be passed by two different timers at once.
    await t.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`timers:${userId}`])
    const settings = await loadSettings(t, userId)
    if (!settings?.categories.pomodoro) return 'skipped'
    const known = await t.query<{ v: string }>("SELECT max(source_version)::text AS v FROM notification_jobs WHERE user_id = $1 AND source_kind = 'pomodoro' AND source_id = $2", [userId, timerId])
    if (known.rows[0]?.v !== null && known.rows[0] !== undefined && Number(known.rows[0].v) >= seq) return 'stale'
    const active = await t.query<{ n: string }>("SELECT count(*) AS n FROM notification_jobs WHERE user_id = $1 AND source_kind = 'pomodoro' AND state IN ('pending', 'retry', 'processing') AND source_id <> $2", [userId, timerId])
    if (Number(active.rows[0]!.n) >= MAX_ACTIVE_TIMERS) return 'too-many'

    await t.query("UPDATE notification_jobs SET state = 'cancelled', updated_at = $3::timestamptz WHERE user_id = $1 AND source_kind = 'pomodoro' AND source_id = $2 AND state IN ('pending', 'retry', 'processing')", [userId, timerId, new Date(now).toISOString()])
    const due = now + Math.min(MAX_TIMER_MS, Math.max(MIN_TIMER_MS, remainingMs))
    await t.query(
      `INSERT INTO notification_jobs (user_id, category, source_kind, source_id, occurrence, dedupe_key, due_at, run_at, expires_at, payload, installation_id, source_version, created_at, updated_at)
       VALUES ($1, 'pomodoro', 'pomodoro', $2, $3, $4, $5::timestamptz, $5::timestamptz, $6::timestamptz, $7, $8, $9, $10::timestamptz, $10::timestamptz)`,
      [userId, timerId, new Date(due).toISOString(), `pomodoro:${timerId}:${seq}`, new Date(due).toISOString(), new Date(due + GRACE_MS).toISOString(), JSON.stringify({ k: 'pomodoro', phase }), installationId, seq, new Date(now).toISOString()],
    )
    return 'scheduled'
  })
}

/** Cancels a timer's reminder (paused, reset, or finished in the app). A marker stays so a late "start" cannot bring it back. */
export async function cancelTimer(db: Db, userId: string, timerId: string, seq: number, now = Date.now()): Promise<void> {
  await db.tx(async (t) => {
    await t.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`timers:${userId}`])
    await t.query("UPDATE notification_jobs SET state = 'cancelled', source_version = GREATEST(source_version, $3), updated_at = $4::timestamptz WHERE user_id = $1 AND source_kind = 'pomodoro' AND source_id = $2 AND source_version < $3 AND state IN ('pending', 'retry', 'processing')", [userId, timerId, seq, new Date(now).toISOString()])
    // A cancel that arrives before its start leaves a marker of its own.
    const has = await t.query("SELECT 1 FROM notification_jobs WHERE user_id = $1 AND source_kind = 'pomodoro' AND source_id = $2 AND source_version >= $3 LIMIT 1", [userId, timerId, seq])
    if (has.rows.length === 0) {
      const at = new Date(now).toISOString()
      await t.query(
        `INSERT INTO notification_jobs (user_id, category, source_kind, source_id, occurrence, dedupe_key, due_at, run_at, expires_at, state, payload, source_version, created_at, updated_at)
         VALUES ($1, 'pomodoro', 'pomodoro', $2, $3, $4, $6::timestamptz, $6::timestamptz, $6::timestamptz, 'cancelled', '{"k":"pomodoro"}', $5, $6::timestamptz, $6::timestamptz)
         ON CONFLICT (user_id, dedupe_key) DO NOTHING`,
        [userId, timerId, at, `pomodoro:${timerId}:cancel:${seq}`, seq, at],
      )
    }
  })
}

/** Cancels the reminders of timers set by one browser, when that browser signs out. */
export async function cancelTimersOf(db: Db, userId: string, installationId: string): Promise<void> {
  await db.query("UPDATE notification_jobs SET state = 'cancelled', updated_at = now() WHERE user_id = $1 AND source_kind = 'pomodoro' AND installation_id = $2 AND state IN ('pending', 'retry', 'processing')", [userId, installationId])
}
