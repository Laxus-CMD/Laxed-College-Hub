import type { Db, Queryable } from '../db.ts'
import { planJobs, type ClassRow, type TaskRow, type Wanted } from './plan.ts'
import { loadSettings, type NotificationSettings } from './settings.ts'

/** The rows reminders are derived from, read fresh from the saved data. */
export async function loadSources(db: Queryable, userId: string): Promise<{ classes: ClassRow[]; tasks: TaskRow[] }> {
  const active = "COALESCE((SELECT workspace->>'active' FROM student_profiles WHERE user_id=$1),'first')"
  const classes = await db.query<ClassRow>(`SELECT id, days, start_time, starts_on, ends_on FROM class_sessions WHERE user_id = $1 AND course_id IN (SELECT id FROM courses WHERE user_id=$1 AND COALESCE(term_id,'first')=${active})`, [userId])
  const tasks = await db.query<TaskRow>(`SELECT id, kind, due, done, category FROM tasks WHERE user_id = $1 AND done = false AND due IS NOT NULL AND COALESCE(term_id,'first')=${active}`, [userId])
  return { classes: classes.rows.map((c) => ({ ...c, days: Array.from(c.days, Number) })), tasks: tasks.rows }
}

export const planFor = async (db: Queryable, userId: string, settings: NotificationSettings, now: number): Promise<Wanted[]> =>
  planJobs({ ...(await loadSources(db, userId)), settings, now })

export interface MaterializeResult {
  wanted: number
  created: number
  cancelled: number
}

const ts = (ms: number) => new Date(ms).toISOString()

/**
 * Brings one student's reminder jobs in line with their saved data, in one transaction that first takes a lock
 * on the student's planning row, so two saves finishing out of order, or a save and the dispatcher, take turns
 * and the last one reads fresh data.
 *
 * - Reminders that should exist are added (the same reminder is never added twice).
 * - One that was cancelled and is wanted again (a task un-ticked, a date moved back) is brought back.
 * - A reminder that is waiting and no longer wanted (the task was finished, moved or deleted, the class
 *   removed, a setting changed) is cancelled. Sent, failed and expired ones are never touched.
 * - A student who never turned notifications on has no jobs at all.
 */
export async function materialize(db: Db, userId: string, now: number = Date.now(), pilot: Set<string> | null = null): Promise<MaterializeResult> {
  // Someone who never turned notifications on, or who is outside a pilot group, gets no planning row, no lock and no jobs.
  const outside = pilot !== null && !(await db.query<{ email: string }>('SELECT email FROM users WHERE id = $1', [userId])).rows.some((r) => pilot.has(r.email.toLowerCase()))
  if (outside || (await loadSettings(db, userId)) === null) {
    const gone = await db.query("UPDATE notification_jobs SET state = 'cancelled', updated_at = $2::timestamptz WHERE user_id = $1 AND state IN ('pending', 'retry') AND source_kind IN ('class', 'task', 'day') RETURNING id", [userId, ts(now)])
    return { wanted: 0, created: 0, cancelled: gone.rows.length }
  }
  return db.tx(async (t) => {
    await t.query('INSERT INTO notification_state (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [userId])
    const state = await t.query<{ dirty_since: Date | null }>('SELECT dirty_since FROM notification_state WHERE user_id = $1 FOR UPDATE', [userId])
    const startedDirty = state.rows[0]?.dirty_since ?? null
    const settings = await loadSettings(t, userId)
    const wanted = settings ? await planFor(t, userId, settings, now) : []

    let created = 0
    for (const w of wanted) {
      const { rows } = await t.query<{ created: boolean }>(
        `INSERT INTO notification_jobs AS j (user_id, category, source_kind, source_id, occurrence, dedupe_key, due_at, run_at, expires_at, payload, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz, $7::timestamptz, $8::timestamptz, $9, $10::timestamptz, $10::timestamptz)
         ON CONFLICT (user_id, dedupe_key) DO UPDATE SET
           -- Brought back if it was cancelled; otherwise it only moves, which is what a time zone change does to a waiting reminder.
           state = CASE WHEN j.state = 'cancelled' THEN 'pending' ELSE j.state END,
           attempts = CASE WHEN j.state = 'cancelled' THEN 0 ELSE j.attempts END,
           claim_id = CASE WHEN j.state = 'cancelled' THEN NULL ELSE j.claim_id END,
           lease_until = CASE WHEN j.state = 'cancelled' THEN NULL ELSE j.lease_until END,
           due_at = excluded.due_at, run_at = excluded.due_at, expires_at = excluded.expires_at, updated_at = excluded.updated_at
         WHERE (j.state = 'cancelled' AND excluded.expires_at > $10::timestamptz)
            OR (j.state IN ('pending', 'retry') AND j.due_at <> excluded.due_at)
         RETURNING true AS created`,
        [userId, w.category, w.sourceKind, w.sourceId, w.occurrence, w.dedupeKey, ts(w.dueAt), ts(w.expiresAt), JSON.stringify(w.payload), ts(now)],
      )
      if (rows.length) created++
    }

    const gone = await t.query(
      `UPDATE notification_jobs SET state = 'cancelled', updated_at = $3::timestamptz
       WHERE user_id = $1 AND state IN ('pending', 'retry') AND source_kind IN ('class', 'task', 'day')
         AND NOT (dedupe_key = ANY($2::text[]))
       RETURNING id`,
      [userId, wanted.map((w) => w.dedupeKey), ts(now)],
    )

    // A save that arrives while this runs marks the student dirty again; only the dirt this run saw is cleared.
    await t.query(
      `UPDATE notification_state SET last_materialized_at = $2::timestamptz,
         dirty_since = CASE WHEN dirty_since IS NULL OR dirty_since <= $3::timestamptz THEN NULL ELSE dirty_since END
       WHERE user_id = $1`,
      [userId, ts(now), startedDirty ? startedDirty.toISOString() : ts(now)],
    )
    return { wanted: wanted.length, created, cancelled: gone.rows.length }
  })
}

/** Marks a student's reminders as out of date. Called inside the save transaction. Does nothing for a student without a planning row. */
export async function markDirty(t: Queryable, userId: string): Promise<void> {
  await t.query('UPDATE notification_state SET dirty_since = COALESCE(dirty_since, now()) WHERE user_id = $1', [userId])
}

/** Students whose reminders need working out again: changed since, never planned, or not refreshed for a while. Only those who opted in. */
export async function studentsToPlan(db: Queryable, now: number, limit: number, pilot: Set<string> | null = null): Promise<string[]> {
  const { rows } = await db.query<{ user_id: string }>(
    `SELECT s.user_id FROM notification_settings s LEFT JOIN notification_state n ON n.user_id = s.user_id
     JOIN users u ON u.id = s.user_id AND u.is_active
     WHERE (n.user_id IS NULL OR n.dirty_since IS NOT NULL OR n.last_materialized_at < $1::timestamptz)
       AND ($3::text[] IS NULL OR lower(u.email) = ANY($3::text[]))
     ORDER BY COALESCE(n.dirty_since, n.last_materialized_at) NULLS FIRST LIMIT $2`,
    [ts(now - 6 * 3600_000), limit, pilot ? [...pilot] : null],
  )
  return rows.map((r) => r.user_id)
}
