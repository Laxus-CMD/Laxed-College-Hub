import { randomUUID } from 'node:crypto'
import type { Db } from '../db.ts'
import { loadControls, recordRun } from './controls.ts'
import { loadSources, materialize, planFor, studentsToPlan } from './materialize.ts'
import { buildPayload, type Category, type Route } from './payload.ts'
import { loadSettings, inQuietHours, quietEndMinute, zoneOf, type NotificationSettings } from './settings.ts'
import { activeSubscriptions, markDelivered, markGone, purgeSubscriptions, stillSubscribed } from './subscriptions.ts'
import type { PushTransport, SendResult } from './transport.ts'
import { addDays, dayKey, localTime, parseDay, weekdayOf, zonedInstant } from './zoned.ts'

export const MAX_ATTEMPTS = 5
/** How long a worker may hold a job. More than the time budget plus a send, so a slow worker is not mistaken for a dead one. */
export const LEASE_MS = 2 * 60_000
const CONCURRENCY = 4

export interface DispatchOptions {
  now?: number
  /** How long this run may take. The platform allows 30 seconds, so the default leaves room. */
  budgetMs?: number
  batch?: number
  sweepBatch?: number
  /** Lower-cased emails of a pilot group: everyone else's reminders are not sent. Null means everyone. */
  pilot?: Set<string> | null
}

export interface DispatchSummary {
  planned: number
  claimed: number
  sent: number
  retried: number
  failed: number
  cancelled: number
  expired: number
  deferred: number
  /** Jobs or students that threw. They are tried again on a later run. */
  errors: number
  /** False when no transport is available: reminders were planned but nothing was sent. */
  sending: boolean
}

interface Job {
  id: string
  user_id: string
  category: Category
  source_kind: string
  source_id: string
  dedupe_key: string
  due_at: Date
  expires_at: Date
  attempts: number
  claim_id: string
  source_version: string
  batch_id: string | null
  installation_id: string | null
  payload: Record<string, unknown>
  /** Several deadline reminders for one student in one run go out as one push. The first carries it; the rest only go to the inbox. */
  batchCount?: number
  suppressPush?: boolean
  /** The other reminders that go out in this job's push. They are finished only if it is sent, and handed back otherwise. */
  followers?: Job[]
}

const ts = (ms: number) => new Date(ms).toISOString()

/** Minutes to wait before the next try: grows with each attempt, never shorter than the push service asked, with some jitter. */
export function retryDelayMs(attempt: number, retryAfterSeconds?: number, random: () => number = Math.random): number {
  const base = Math.min(60, 5 * 2 ** Math.max(0, attempt - 1)) * 60_000
  // Jitter first, then never sooner than the push service asked.
  return Math.round(Math.max(base * (0.8 + random() * 0.4), (retryAfterSeconds ?? 0) * 1000))
}

const ROUTE_OF: Record<Category, Route> = { class: 'schedule', assignment: 'tasks', task: 'tasks', overdue: 'tasks', pomodoro: 'overview', briefing: 'overview', weekly: 'overview', system: 'notifications' }

/** The next moment (UTC) the student's wall clock reaches the end of quiet hours. */
function quietEnds(settings: NotificationSettings, now: number): number {
  const zone = zoneOf(settings)
  const l = localTime(now, zone)
  const end = quietEndMinute(settings.quiet)
  const today = { year: l.year, month: l.month, day: l.day }
  for (const day of [today, addDays(today, 1)]) {
    const t = zonedInstant({ ...day, hour: Math.floor(end / 60), minute: end % 60 }, zone)
    if (t > now) return t
  }
  return now + 12 * 3600_000
}

/** The words, written when the reminder fires, from the saved data and the student's preview choice. Private is generic. */
async function words(db: Db, job: Job, settings: NotificationSettings): Promise<{ title: string; body: string } | null> {
  const p = job.payload as { k?: string; id?: string; lead?: number; phase?: string; title?: string; body?: string }
  const detailed = settings.preview === 'detailed'
  if (p.k === 'class') {
    const lead = p.lead ?? 0
    if (detailed) {
      const { rows } = await db.query<{ code: string; name: string; room: string | null; start_time: string }>(
        `SELECT c.code, c.name, s.room, s.start_time FROM class_sessions s JOIN courses c ON c.user_id = s.user_id AND c.id = s.course_id WHERE s.user_id = $1 AND s.id = $2`,
        [job.user_id, p.id],
      )
      const c = rows[0]
      if (c) return { title: `${c.code || c.name} in ${lead} minutes`, body: `${c.start_time}${c.room ? ` · ${c.room}` : ''}` }
    }
    return { title: 'Class starting soon', body: `You have a class in ${lead} minutes.` }
  }
  if (p.k === 'task' || p.k === 'overdue') {
    if (detailed) {
      const { rows } = await db.query<{ title: string; due: string | null }>('SELECT title, due FROM tasks WHERE user_id = $1 AND id = $2', [job.user_id, p.id])
      const t = rows[0]
      if (t) return p.k === 'overdue' ? { title: t.title, body: 'This was due earlier. Mark it done, or move the date.' } : { title: t.title, body: `Due ${t.due?.replace('T', ' ') ?? 'soon'}` }
    }
    return p.k === 'overdue' ? { title: 'Something is overdue', body: 'A task has passed its due date.' } : { title: 'Due soon', body: 'A task or assignment is due soon.' }
  }
  if (p.k === 'briefing' || p.k === 'weekly') return summaryWords(db, job.user_id, settings, p.k, String(p.id))
  if (p.k === 'pomodoro') return p.phase === 'break' ? { title: 'Break is over', body: 'Ready for another focus session?' } : { title: 'Focus session complete', body: 'Nice work. Time for a break.' }
  return { title: p.title?.slice(0, 80) || 'College Hub', body: p.body?.slice(0, 160) || 'You have an update in College Hub.' }
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/**
 * The daily briefing and the weekly summary, counted from the saved data with plain arithmetic (no model, no guessing).
 * Nothing is said that the data cannot support, and an empty day sends nothing.
 */
export async function summaryWords(db: Db, userId: string, settings: NotificationSettings, kind: 'briefing' | 'weekly', dayText: string): Promise<{ title: string; body: string } | null> {
  const start = parseDay(dayText)
  if (!start) return null
  const { classes, tasks } = await loadSources(db, userId)
  const days = kind === 'briefing' ? [start] : Array.from({ length: 7 }, (_, i) => addDays(start, i))
  const keys = new Set(days.map(dayKey))
  let meetings = 0
  let first: string | null = null
  for (const d of days) {
    for (const c of classes) {
      if (!c.days.includes(weekdayOf(d))) continue
      if ((c.starts_on && dayKey(d) < c.starts_on) || (c.ends_on && dayKey(d) > c.ends_on)) continue
      meetings++
      if (kind === 'briefing' && (!first || c.start_time < first)) first = c.start_time
    }
  }
  const due = tasks.filter((t) => t.due && keys.has(t.due.slice(0, 10)))
  const assignments = due.filter((t) => t.kind === 'assignment' || t.category === 'exam').length
  const others = due.length - assignments
  if (meetings + due.length === 0) return null
  const parts = [plural(meetings, 'class', 'classes'), `${plural(assignments, 'assignment', 'assignments')} due`, `${plural(others, 'task', 'tasks')} due`].filter((_, i) => [meetings, assignments, others][i]! > 0)
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]!
  if (kind === 'weekly') return { title: 'Your week ahead', body: `This week: ${list}.` }
  return { title: 'Good morning', body: `Today you have ${list}.${settings.preview === 'detailed' && first ? ` First class at ${first}.` : ''}` }
}

/** One job, start to finish. The result of finishing only counts for the claim that started it. */
/** A push that takes longer than this counts as a network failure, whatever the library does. */
const SEND_TIMEOUT_MS = 10_000
function withTimeout(send: Promise<SendResult>): Promise<SendResult> {
  return Promise.race([send, new Promise<SendResult>((resolve) => setTimeout(() => resolve({ outcome: 'retry', status: 0 }), SEND_TIMEOUT_MS).unref?.())])
}

async function process(db: Db, transport: PushTransport, job: Job, now: number, summary: DispatchSummary, plans: Map<string, Set<string> | null>, deadline: number, pilot: Set<string> | null, startedAt: number): Promise<void> {
  const finish = async (state: string, extra: { runAt?: number; attemptsBack?: boolean } = {}) => {
    await db.query(
      `UPDATE notification_jobs SET state = $3, claim_id = NULL, lease_until = NULL, updated_at = $4::timestamptz,
         run_at = COALESCE($5::timestamptz, run_at), attempts = attempts - $6
       WHERE id = $1 AND claim_id = $2 AND state = 'processing'`,
      [job.id, job.claim_id, state, ts(now), extra.runAt ? ts(extra.runAt) : null, extra.attemptsBack ? 1 : 0],
    )
  }
  const expires = job.expires_at.getTime()
  if (expires <= now) return (summary.expired++, finish('expired'))

  const { rows: users } = await db.query<{ is_active: boolean; email: string }>('SELECT is_active, email FROM users WHERE id = $1', [job.user_id])
  // A pilot is only for the people on its list.
  if (pilot && !pilot.has((users[0]?.email ?? '').toLowerCase())) return (summary.cancelled++, finish('cancelled'))
  const settings = await loadSettings(db, job.user_id)
  const category = job.category
  if (!users[0]?.is_active || !settings || !settings.categories[category]) return (summary.cancelled++, finish('cancelled'))

  // Is it still wanted? Worked out again from the saved data, so a finished, moved or deleted task or a removed class never sends.
  if (job.source_kind === 'class' || job.source_kind === 'task' || job.source_kind === 'day') {
    let wanted = plans.get(job.user_id)
    if (wanted === undefined) {
      wanted = new Set((await planFor(db, job.user_id, settings, now)).map((w) => w.dedupeKey))
      plans.set(job.user_id, wanted)
    }
    if (!wanted?.has(job.dedupe_key)) return (summary.cancelled++, finish('cancelled'))
  }

  // A timer that was paused, reset or started again after this job was made does not send.
  if (job.source_kind === 'pomodoro') {
    const { rows } = await db.query<{ v: string | null }>("SELECT max(source_version)::text AS v FROM notification_jobs WHERE user_id = $1 AND source_kind = 'pomodoro' AND source_id = $2", [job.user_id, job.source_id])
    if (rows[0]?.v != null && Number(rows[0].v) > Number(job.source_version)) return (summary.cancelled++, finish('cancelled'))
  }

  // Quiet hours hold a reminder until they end, unless that would be too late to matter. A timer the student started is not held.
  if (category !== 'pomodoro') {
    const l = localTime(now, zoneOf(settings))
    if (inQuietHours(settings.quiet, l.hour * 60 + l.minute)) {
      const later = quietEnds(settings, now)
      if (later >= expires) return (summary.expired++, finish('expired'))
      summary.deferred++
      return finish('pending', { runAt: later, attemptsBack: true })
    }
  }

  const text = await words(db, job, settings)
  // A briefing for an empty day says nothing.
  // Ended, not cancelled: a cancelled reminder that is still wanted would be brought back by the next plan and tried again.
  if (!text) return (summary.expired++, finish('expired'))
  const route = ROUTE_OF[category]
  if (category !== 'pomodoro') {
    await db.query(
      `INSERT INTO notifications (user_id, job_id, category, title, body, route, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz)
       ON CONFLICT (job_id) WHERE job_id IS NOT NULL DO NOTHING`,
      [job.user_id, job.id, category, text.title.slice(0, 120), text.body.slice(0, 300), route, ts(now)],
    )
  }

  const targets = await activeSubscriptions(db, job.user_id)
  const done = await db.query<{ subscription_id: string }>("SELECT subscription_id FROM notification_deliveries WHERE job_id = $1 AND state = 'accepted'", [job.id])
  const already = new Set(done.rows.map((r) => r.subscription_id))
  const pushText = job.batchCount ? { title: `${job.batchCount} deadlines coming up`, body: 'Open your tasks to see them.' } : text
  const payload = buildPayload({ userId: job.user_id, dedupeKey: job.dedupe_key, category, ...pushText, route, expiresAt: new Date(expires) })
  const results: SendResult[] = []
  let ranOut = false
  let tooLate = false
  for (const target of targets.filter((t) => !already.has(t.id) && !job.suppressPush)) {
    // Out of time for this run: the devices not reached yet are tried on the next one.
    if (Date.now() > deadline) {
      ranOut = true
      break
    }
    // The time now, not the time the run began: a reminder that ran out of time while an earlier device was being tried is not sent.
    const nowAt = now + (Date.now() - startedAt)
    if (expires <= nowAt) {
      tooLate = true
      break
    }
    // Still the same device of the same account? It may have been removed, or moved to someone else, since the list was read.
    if (!(await stillSubscribed(db, job.user_id, target))) continue
    const ttl = Math.max(1, Math.min(24 * 3600, Math.floor((expires - nowAt) / 1000)))
    const r = await withTimeout(transport.send(target, payload, { ttl, urgency: category === 'class' || category === 'pomodoro' ? 'high' : 'normal', topic: payload.tag }))
    results.push(r)
    await db.query(
      `INSERT INTO notification_deliveries (job_id, subscription_id, state, http_status, created_at, updated_at)
       SELECT $1, $2, $3, $4, $5::timestamptz, $5::timestamptz WHERE EXISTS (SELECT 1 FROM push_subscriptions WHERE id = $2 AND client_seq = $6 AND revoked_at IS NULL)
       ON CONFLICT (job_id, subscription_id) WHERE subscription_id IS NOT NULL DO UPDATE SET
         state = excluded.state, http_status = excluded.http_status, attempts = notification_deliveries.attempts + 1, updated_at = excluded.updated_at`,
      [job.id, target.id, r.outcome, r.status || null, ts(now), target.client_seq],
    )
    if (r.outcome === 'accepted') await markDelivered(db, target)
    if (r.outcome === 'gone') await markGone(db, target)
  }

  if (tooLate && results.length === 0) return (summary.expired++, finish('expired'))
  if (ranOut) {
    const next = now + 60_000
    if (next < expires) return (summary.retried++, finish('retry', { runAt: next, attemptsBack: true }))
  }
  const retries = results.filter((r): r is Extract<SendResult, { outcome: 'retry' }> => r.outcome === 'retry')
  if (retries.length > 0 && job.attempts < MAX_ATTEMPTS) {
    // One time for the job, so it must respect the longest wait any push service asked for.
    const next = now + retryDelayMs(job.attempts, Math.max(0, ...retries.map((r) => r.retryAfter ?? 0)))
    if (next < expires) return (summary.retried++, finish('retry', { runAt: next }))
  }
  // Every device that could be reached has been tried. No devices at all still counts: the inbox has it.
  const stuck = results.length > 0 && results.every((r) => r.outcome === 'failed' || r.outcome === 'retry')
  if (stuck) return (summary.failed++, finish('failed'))
  summary.sent++
  return finish('sent')
}

/**
 * The reminders that rode along in a combined push: finished (with their inbox entries) when the push that carried them was
 * sent, and handed back untouched when it was not, so none of them is lost to a retry.
 */
async function settleFollowers(db: Db, transport: PushTransport, lead: Job, now: number, summary: DispatchSummary, plans: Map<string, Set<string> | null>, deadline: number, pilot: Set<string> | null, startedAt: number): Promise<void> {
  const { rows } = await db.query<{ state: string; run_at: Date }>('SELECT state, run_at FROM notification_jobs WHERE id = $1', [lead.id])
  const sent = rows[0]?.state === 'sent'
  for (const f of lead.followers ?? []) {
    if (sent) await process(db, transport, f, now, summary, plans, deadline, pilot, startedAt)
    else
      // Handed back, and held until the carrier is tried again, so they are not sent one by one in between.
      await db.query(
        `UPDATE notification_jobs SET state = 'pending', claim_id = NULL, lease_until = NULL, attempts = attempts - 1,
           run_at = CASE WHEN $3::text = 'retry' THEN $4::timestamptz ELSE run_at END
         WHERE id = $1 AND claim_id = $2 AND state = 'processing'`,
        [f.id, f.claim_id, rows[0]?.state ?? '', (rows[0]?.run_at ?? new Date(now)).toISOString()],
      )
  }
}

/**
 * One run of the dispatcher: plan what is out of date, then send what is due. Safe to call from several places
 * at once (a job is claimed by one run only, and a run that dies is recovered when its lease ends), and safe to
 * call again straight away. Nothing is held open while a push is sent.
 */
export async function runDispatch(db: Db, transport: PushTransport | null, opts: DispatchOptions = {}): Promise<DispatchSummary> {
  const now = opts.now ?? Date.now()
  const started = Date.now()
  const deadline = started + (opts.budgetMs ?? 12_000)
  const summary: DispatchSummary = { planned: 0, claimed: 0, sent: 0, retried: 0, failed: 0, cancelled: 0, expired: 0, deferred: 0, errors: 0, sending: transport !== null }

  // Out of time before it started, abandoned too often, or already past its deadline.
  await db.query(`UPDATE notification_jobs SET state = 'expired', claim_id = NULL, lease_until = NULL, updated_at = $1::timestamptz
                  WHERE expires_at <= $1::timestamptz AND (state IN ('pending', 'retry') OR (state = 'processing' AND lease_until < $1::timestamptz))`, [ts(now)])
  await db.query(`UPDATE notification_jobs SET state = 'failed', claim_id = NULL, lease_until = NULL, updated_at = $1::timestamptz
                  WHERE state = 'processing' AND lease_until < $1::timestamptz AND attempts >= $2`, [ts(now), MAX_ATTEMPTS])

  // Nobody has turned notifications on: one cheap question and done.
  if ((await db.query('SELECT 1 FROM notification_settings LIMIT 1')).rows.length === 0 && (await db.query("SELECT 1 FROM notification_jobs WHERE state IN ('pending', 'retry', 'processing') LIMIT 1")).rows.length === 0) {
    summary.sending = transport !== null
    return summary
  }

  for (const userId of await studentsToPlan(db, now, opts.sweepBatch ?? 25, opts.pilot ?? null)) {
    if (Date.now() > deadline - 5000) break
    try {
      await materialize(db, userId, now, opts.pilot ?? null)
      summary.planned++
    } catch {
      /* One student's plan failing must not stop the others. It is tried again next run. */
      summary.errors++
    }
  }

  // If the controls cannot be read (a migration not applied yet), nothing is sent: the safe side.
  const controls = await loadControls(db).catch(() => null)
  if (controls === null) summary.errors++
  // Paused: reminders are still planned and wait; nothing is sent.
  if (!transport || controls === null || controls.paused) {
    summary.sending = false
    await recordRun(db, summary, now).catch(() => {})
    return summary
  }

  const claim = randomUUID()
  const { rows: jobs } = await db.query<Job>(
    `UPDATE notification_jobs SET state = 'processing', claim_id = $1, lease_until = $2::timestamptz, attempts = attempts + 1, updated_at = $3::timestamptz
     WHERE id IN (
       SELECT id FROM notification_jobs
       WHERE ((state IN ('pending', 'retry') AND run_at <= $3::timestamptz) OR (state = 'processing' AND lease_until < $3::timestamptz))
         AND category <> ALL($5::text[])
         AND user_id IN (SELECT id FROM users WHERE is_active AND ($6::text[] IS NULL OR lower(email) = ANY($6::text[])))
       ORDER BY run_at LIMIT $4 FOR UPDATE SKIP LOCKED)
     RETURNING id::text, user_id, category, source_kind, source_id, dedupe_key, due_at, expires_at, attempts, claim_id, source_version::text, batch_id::text, installation_id, payload`,
    [claim, ts(now + LEASE_MS), ts(now), opts.batch ?? 20, controls.disabledCategories, opts.pilot ? [...opts.pilot] : null],
  )
  // A combined push keeps its members together: when one of them is claimed, the rest of its group is claimed with it.
  const batchIds = [...new Set(jobs.map((j) => j.batch_id).filter((x): x is string => x !== null))]
  if (batchIds.length > 0) {
    const more = await db.query<Job>(
      `UPDATE notification_jobs SET state = 'processing', claim_id = $1, lease_until = $2::timestamptz, attempts = attempts + 1, updated_at = $3::timestamptz
       WHERE id IN (SELECT id FROM notification_jobs WHERE batch_id = ANY($4::uuid[]) AND state IN ('pending', 'retry') AND id <> ALL($5::bigint[]) FOR UPDATE SKIP LOCKED)
       RETURNING id::text, user_id, category, source_kind, source_id, dedupe_key, due_at, expires_at, attempts, claim_id, source_version::text, batch_id::text, installation_id, payload`,
      [claim, ts(now + LEASE_MS), ts(now), batchIds, jobs.map((j) => j.id)],
    )
    jobs.push(...more.rows)
  }
  summary.claimed = jobs.length

  // Fatigue: three or more deadline reminders for one student go out as a single push. Each still has its own inbox entry. The group is
  // written down, so a retry sends the same combined push to the devices that still need it, led by the same reminder.
  const LOW = new Set(['assignment', 'task', 'overdue'])
  const groups = new Map<string, Job[]>()
  const loose = new Map<string, Job[]>()
  for (const j of jobs) {
    if (j.batch_id) groups.set(j.batch_id, [...(groups.get(j.batch_id) ?? []), j])
    else if (LOW.has(j.category)) loose.set(j.user_id, [...(loose.get(j.user_id) ?? []), j])
  }
  for (const group of loose.values()) {
    if (group.length < 3) continue
    const id = randomUUID()
    await db.query('UPDATE notification_jobs SET batch_id = $1::uuid WHERE id = ANY($2::bigint[]) AND claim_id = $3', [id, group.map((j) => j.id), claim])
    for (const j of group) j.batch_id = id
    groups.set(id, group)
  }
  const followerIds = new Set<string>()
  for (const group of groups.values()) {
    if (group.length < 2) continue
    const [lead, ...rest] = [...group].sort((x, y) => Number(x.id) - Number(y.id))
    lead!.batchCount = group.length
    lead!.followers = rest
    for (const j of rest) {
      j.suppressPush = true
      followerIds.add(j.id)
    }
  }
  const plans = new Map<string, Set<string> | null>()
  const queue = jobs.filter((j) => !followerIds.has(j.id))
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      if (Date.now() > deadline) {
        // Not reached in time: hand it back untouched for the next run.
        await db.query(
          `UPDATE notification_jobs SET state = 'pending', claim_id = NULL, lease_until = NULL, attempts = attempts - 1
           WHERE id = $1 AND claim_id = $2 AND state = 'processing'`,
          [job.id, job.claim_id],
        )
        for (const f of job.followers ?? [])
          await db.query(
            `UPDATE notification_jobs SET state = 'pending', claim_id = NULL, lease_until = NULL, attempts = attempts - 1
             WHERE id = $1 AND claim_id = $2 AND state = 'processing'`,
            [f.id, f.claim_id],
          )
        continue
      }
      try {
        await process(db, transport, job, now, summary, plans, deadline, opts.pilot ?? null, started)
        if (job.followers) await settleFollowers(db, transport, job, now, summary, plans, deadline, opts.pilot ?? null, started)
      } catch {
        // Left as it is: the lease runs out and another run picks it up, up to the attempt limit.
        summary.errors++
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, worker))
  await recordRun(db, summary, now).catch(() => {})
  return summary
}

/** Deletes what nobody needs any more. The inbox keeps its own rows longer than the queue keeps jobs. */
export async function cleanUpNotifications(db: Db, now: number = Date.now()): Promise<void> {
  await db.query(`DELETE FROM notification_jobs WHERE state IN ('sent', 'failed', 'cancelled', 'expired') AND updated_at < $1::timestamptz`, [ts(now - 14 * 86400_000)])
  await db.query('DELETE FROM notifications WHERE created_at < $1::timestamptz', [ts(now - 90 * 86400_000)])
  await purgeSubscriptions(db)
}
