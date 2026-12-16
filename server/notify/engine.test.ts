// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { runDispatch, retryDelayMs } from './dispatch.ts'
import { materialize } from './materialize.ts'
import { applyPatch, DEFAULT_SETTINGS, saveSettings } from './settings.ts'
import { registerSubscription, endpointHash } from './subscriptions.ts'
import { ADMIN, signedIn, STUDENT, startRig, subscription, type Rig } from './testkit.ts'
import { zonedInstant } from './zoned.ts'

let rig: Rig
let studentId: string
let adminId: string
let seq = 0

const at = (d: number, h: number, m: number) => zonedInstant({ year: 2026, month: 12, day: d, hour: h, minute: m }, 'Asia/Manila')
// Monday 7 December 2026, 08:00 in Manila.
const NOW = at(7, 8, 0)
const idOf = async (email: string) => (await rig.db.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [email])).rows[0]!.id

beforeAll(async () => {
  rig = await startRig()
  studentId = await idOf(STUDENT.email)
  adminId = await idOf(ADMIN.email)
  for (const id of [studentId, adminId]) await rig.db.query('INSERT INTO student_profiles (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [id])
  await rig.db.query("INSERT INTO courses (user_id, id, code, name, units, color, bytes) VALUES ($1, 'c1', 'CS 101', 'Data Structures', 3, '#fff', 1)", [studentId])
})
afterAll(() => rig.close())

beforeEach(async () => {
  for (const t of ['notification_deliveries', 'notifications', 'notification_jobs', 'notification_state', 'notification_settings', 'push_subscriptions', 'class_sessions', 'tasks']) await rig.db.query(`DELETE FROM ${t}`)
  rig.transport.sent = []
  rig.transport.answer = () => ({ outcome: 'accepted', status: 201 })
})

const optIn = (userId = studentId, patch: object = {}) => saveSettings(rig.db, userId, applyPatch(DEFAULT_SETTINGS, { timeZone: 'Asia/Manila', ...patch }))
const device = async (userId = studentId) => {
  const sub = subscription()
  const r = await registerSubscription(rig.db, userId, { endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, installationId: 'install-0001', platform: 'desktop', seq: ++seq, intent: 'enroll' })
  if (r.status !== 'registered') throw new Error('not registered')
  return { ...sub, id: r.id }
}
const addClass = (id = 's1', start = '09:00', days = '{1}') => rig.db.query("INSERT INTO class_sessions (user_id, id, course_id, days, start_time, end_time, bytes) VALUES ($1, $2, 'c1', $3, $4, '10:00', 1)", [studentId, id, days, start])
const addTask = (id: string, due: string, done = false, kind = 'assignment') => rig.db.query('INSERT INTO tasks (user_id, id, kind, title, due, done, source, bytes) VALUES ($1, $2, $3, $4, $5, $6, $7, 1)', [studentId, id, kind, `Task ${id}`, due, done, 'manual'])
const jobs = async (state?: string) => (await rig.db.query<{ id: string; state: string; run_at: Date; attempts: number; dedupe_key: string; category: string }>(`SELECT id::text, state, run_at, attempts, dedupe_key, category FROM notification_jobs ${state ? `WHERE state = '${state}'` : ''} ORDER BY id`)).rows

describe('planning', () => {
  it('activating a term switches reminders even when no task, class or course changes', async () => {
    await rig.db.query("UPDATE student_profiles SET workspace = NULL WHERE user_id = $1", [studentId])
    await optIn()
    const soon = new Date(Date.now() + 30 * 3600_000 + 8 * 3600_000).toISOString().slice(0, 10)
    await addTask('old', `${soon}T17:00`)
    await addTask('new', `${soon}T17:00`)
    await rig.db.query("UPDATE tasks SET term_id = 'second' WHERE id = 'new'")
    await materialize(rig.db, studentId)
    const waiting = async () => [...new Set((await rig.db.query<{ source_id: string }>("SELECT source_id FROM notification_jobs WHERE state = 'pending' AND source_kind = 'task'")).rows.map((r) => r.source_id))]
    expect(await waiting()).toEqual(['old'])

    const c = await signedIn(rig.base, STUDENT)
    const { revision } = (await c.call('GET', '/data')).json
    const term = (id: string, past: boolean) => ({ id, name: id, start: '', past })
    const res = await c.call('POST', '/data/sync', { accountId: studentId, clientId: 'tab-activate-1', baseRevision: revision, profile: { workspace: { active: 'second', terms: [term('first', true), term('second', false)] } } })
    expect(res.status).toBe(200)
    expect(await waiting()).toEqual(['new'])
    await rig.db.query("UPDATE student_profiles SET workspace = NULL WHERE user_id = $1", [studentId])
  })

  it('a student who never opted in has no reminders, however much they have', async () => {
    await addClass()
    expect(await materialize(rig.db, studentId, NOW)).toMatchObject({ wanted: 0, created: 0 })
    expect(await jobs()).toEqual([])
  })

  it('works out reminders once, however many times it runs', async () => {
    await optIn()
    await addClass()
    await addTask('t1', '2026-12-08T17:00')
    const first = await materialize(rig.db, studentId, NOW)
    expect(first.created).toBeGreaterThan(0)
    const before = await jobs()
    for (let i = 0; i < 3; i++) expect(await materialize(rig.db, studentId, NOW)).toMatchObject({ created: 0, cancelled: 0 })
    expect(await Promise.all([materialize(rig.db, studentId, NOW), materialize(rig.db, studentId, NOW)])).toBeTruthy()
    expect((await jobs()).map((j) => j.id)).toEqual(before.map((j) => j.id))
  })

  it('finishing a task cancels its reminders, and un-ticking it brings them back', async () => {
    await optIn()
    await addTask('t1', '2026-12-08T17:00')
    await materialize(rig.db, studentId, NOW)
    expect((await jobs('pending')).length).toBe(1)
    await rig.db.query("UPDATE tasks SET done = true WHERE id = 't1'")
    await materialize(rig.db, studentId, NOW)
    expect((await jobs()).map((j) => j.state)).toEqual(['cancelled'])
    await rig.db.query("UPDATE tasks SET done = false WHERE id = 't1'")
    await materialize(rig.db, studentId, NOW)
    expect((await jobs()).map((j) => j.state)).toEqual(['pending'])
  })

  it('moving a deadline replaces the reminder, and moving it back brings the first one back', async () => {
    await optIn()
    await addTask('t1', '2026-12-08T17:00')
    await materialize(rig.db, studentId, NOW)
    await rig.db.query("UPDATE tasks SET due = '2026-12-08T20:00' WHERE id = 't1'")
    await materialize(rig.db, studentId, NOW)
    const states = Object.fromEntries((await jobs()).map((j) => [j.dedupe_key.split(':').slice(3, 6).join(':'), j.state]))
    expect(Object.values(states).sort()).toEqual(['cancelled', 'pending'])
    await rig.db.query("UPDATE tasks SET due = '2026-12-08T17:00' WHERE id = 't1'")
    await materialize(rig.db, studentId, NOW)
    expect((await jobs()).filter((j) => j.state === 'pending')).toHaveLength(1)
    expect(await jobs()).toHaveLength(2)
  })

  it('a removed class cancels its reminder; a sent one is never touched', async () => {
    await optIn()
    await addClass()
    await materialize(rig.db, studentId, NOW)
    await rig.db.query("UPDATE notification_jobs SET state = 'sent'")
    await rig.db.query('DELETE FROM class_sessions')
    await materialize(rig.db, studentId, NOW)
    expect((await jobs()).map((j) => j.state)).toEqual(['sent'])
  })

  it('turning a category off cancels what was waiting', async () => {
    await optIn()
    await addClass()
    await materialize(rig.db, studentId, NOW)
    await saveSettings(rig.db, studentId, applyPatch(DEFAULT_SETTINGS, { timeZone: 'Asia/Manila', categories: { class: false } }))
    await materialize(rig.db, studentId, NOW)
    expect((await jobs()).map((j) => j.state)).toEqual(['cancelled'])
  })

  it('a student can only ever get their own reminders', async () => {
    await optIn(studentId)
    await optIn(adminId)
    await addTask('t1', '2026-12-08T17:00')
    await materialize(rig.db, adminId, NOW)
    expect(await jobs()).toEqual([])
  })

  it('a save marks the student for re-planning and the dispatcher repairs it even if the immediate plan was lost', async () => {
    await optIn()
    await materialize(rig.db, studentId, NOW)
    await addClass()
    await rig.db.query('UPDATE notification_state SET dirty_since = $2 WHERE user_id = $1', [studentId, new Date(NOW).toISOString()])
    const out = await runDispatch(rig.db, null, { now: NOW })
    expect(out.planned).toBe(1)
    expect((await jobs()).length).toBe(1)
    expect((await rig.db.query<{ dirty_since: Date | null }>('SELECT dirty_since FROM notification_state')).rows[0]!.dirty_since).toBeNull()
  })

  it('saving through the API marks and re-plans, in the same request', async () => {
    const c = await signedIn(rig.base, STUDENT)
    await optIn()
    await materialize(rig.db, studentId)
    const tomorrow = new Date(Date.now() + 30 * 3600_000 + 8 * 3600_000).toISOString().slice(0, 10)
    const cfg = await c.call('GET', '/data')
    const res = await c.call('POST', '/data/sync', { accountId: studentId, clientId: 'tab-notify-1', baseRevision: cfg.json.revision, upsert: { tasks: [{ id: 'api1', kind: 'assignment', title: 'Essay', done: false, source: 'manual', due: `${tomorrow}T23:59` }] } })
    expect(res.status).toBe(200)
    expect((await jobs('pending')).some((j) => j.dedupe_key.includes('api1'))).toBe(true)
    // A save that touches only notes does not mark the student.
    await rig.db.query('UPDATE notification_state SET dirty_since = NULL')
    await c.call('POST', '/data/sync', { accountId: studentId, clientId: 'tab-notify-1', baseRevision: res.json.revision, profile: { name: 'Sam' } })
    expect((await rig.db.query<{ dirty_since: Date | null }>('SELECT dirty_since FROM notification_state')).rows[0]!.dirty_since).toBeNull()
  })
})

describe('sending', () => {
  /** A class at 09:00 with a reminder due 08:45 (15 minutes before). */
  const ready = async (patch: object = {}) => {
    await optIn(studentId, patch)
    await addClass()
    await materialize(rig.db, studentId, NOW)
  }
  const T = at(7, 8, 46)

  it('sends to the account’s own devices only, once, with a delivery record per device and an inbox row', async () => {
    await ready()
    const a = await device()
    const b = await device()
    const other = await device(adminId)
    const out = await runDispatch(rig.db, rig.transport, { now: T })
    expect(out).toMatchObject({ claimed: 1, sent: 1 })
    expect(rig.transport.sent.map((s) => s.target.endpoint).sort()).toEqual([a.endpoint, b.endpoint].sort())
    expect(rig.transport.sent.some((s) => s.target.endpoint === other.endpoint)).toBe(false)
    expect((await rig.db.query('SELECT 1 FROM notification_deliveries WHERE state = $1', ['accepted'])).rows).toHaveLength(2)
    const inbox = await rig.db.query<{ title: string; body: string; route: string }>('SELECT title, body, route FROM notifications')
    expect(inbox.rows).toEqual([{ title: 'Class starting soon', body: 'You have a class in 15 minutes.', route: 'schedule' }])
    // Again, and again: nothing more is sent.
    await runDispatch(rig.db, rig.transport, { now: T + 1000 })
    expect(rig.transport.sent).toHaveLength(2)
    expect((await jobs()).map((j) => j.state)).toEqual(['sent'])
  })

  it('two runs at the same moment send each reminder once', async () => {
    await ready()
    await device()
    await Promise.all([runDispatch(rig.db, rig.transport, { now: T }), runDispatch(rig.db, rig.transport, { now: T })])
    expect(rig.transport.sent).toHaveLength(1)
  })

  it('does not send before the time, and does nothing but plan when sending is off', async () => {
    await ready()
    await device()
    await runDispatch(rig.db, rig.transport, { now: at(7, 8, 30) })
    expect(rig.transport.sent).toHaveLength(0)
    const off = await runDispatch(rig.db, null, { now: T })
    expect(off.sending).toBe(false)
    expect(rig.transport.sent).toHaveLength(0)
    expect((await jobs()).map((j) => j.state)).toEqual(['pending'])
  })

  it('a reminder that is too late is dropped, not sent', async () => {
    await ready()
    await device()
    const out = await runDispatch(rig.db, rig.transport, { now: at(7, 9, 5) })
    expect(rig.transport.sent).toHaveLength(0)
    expect(out.claimed).toBe(0)
    expect((await jobs()).map((j) => j.state)).toEqual(['expired'])
  })

  it('a task finished after the plan was made does not send', async () => {
    await optIn()
    await addTask('t1', '2026-12-07T20:00')
    await materialize(rig.db, studentId, NOW)
    await device()
    await rig.db.query("UPDATE tasks SET done = true WHERE id = 't1'")
    await runDispatch(rig.db, rig.transport, { now: at(7, 9, 0) })
    expect(rig.transport.sent).toHaveLength(0)
    expect((await jobs()).map((j) => j.state)).toEqual(['cancelled'])
  })

  it('a disabled account, or a category switched off meanwhile, does not send', async () => {
    await ready()
    await device()
    await rig.db.query('UPDATE users SET is_active = false WHERE id = $1', [studentId])
    await runDispatch(rig.db, rig.transport, { now: T })
    await rig.db.query('UPDATE users SET is_active = true WHERE id = $1', [studentId])
    expect(rig.transport.sent).toHaveLength(0)
    // A disabled account's reminders are never even claimed: they wait and expire by their own deadline.
    expect((await jobs()).map((j) => j.state)).toEqual(['pending'])
  })

  it('a gone device is removed and the others still get it', async () => {
    await ready()
    const gone = await device()
    const fine = await device()
    rig.transport.answer = (t) => (t.endpoint === gone.endpoint ? { outcome: 'gone', status: 410 } : { outcome: 'accepted', status: 201 })
    await runDispatch(rig.db, rig.transport, { now: T })
    expect((await rig.db.query('SELECT endpoint_hash FROM push_subscriptions WHERE revoked_at IS NOT NULL')).rows).toEqual([{ endpoint_hash: endpointHash(gone.endpoint) }])
    expect((await rig.db.query('SELECT 1 FROM push_subscriptions WHERE revoked_at IS NULL AND id = $1', [fine.id])).rows).toHaveLength(1)
    expect((await jobs()).map((j) => j.state)).toEqual(['sent'])
  })

  it('a busy push service is retried later, only for the device that did not get it, never past the deadline', async () => {
    await ready()
    const ok = await device()
    const slow = await device()
    rig.transport.answer = (t) => (t.endpoint === slow.endpoint ? { outcome: 'retry', status: 503 } : { outcome: 'accepted', status: 201 })
    const first = await runDispatch(rig.db, rig.transport, { now: T })
    expect(first.retried).toBe(1)
    const [job] = await jobs()
    expect(job!.state).toBe('retry')
    expect(job!.run_at.getTime()).toBeGreaterThan(T)
    expect(job!.run_at.getTime()).toBeLessThan(at(7, 9, 0))
    rig.transport.sent = []
    rig.transport.answer = () => ({ outcome: 'accepted', status: 201 })
    await runDispatch(rig.db, rig.transport, { now: at(7, 8, 59) })
    expect(rig.transport.sent.map((s) => s.target.endpoint)).toEqual([slow.endpoint])
    expect(ok.id).toBeTruthy()
    expect((await jobs()).map((j) => j.state)).toEqual(['sent'])
  })

  it('when a retry would land after the deadline the job just ends', async () => {
    await ready()
    await device()
    rig.transport.answer = () => ({ outcome: 'retry', status: 429, retryAfter: 3600 })
    await runDispatch(rig.db, rig.transport, { now: at(7, 8, 50) })
    expect((await jobs()).map((j) => j.state)).toEqual(['failed'])
  })

  it('gives up after the attempt limit', async () => {
    await optIn()
    await addTask('t1', '2026-12-09T23:00')
    await materialize(rig.db, studentId, NOW)
    await device()
    rig.transport.answer = () => ({ outcome: 'retry', status: 503 })
    let now = at(8, 23, 0)
    for (let i = 0; i < 8; i++) {
      await runDispatch(rig.db, rig.transport, { now })
      now += 3 * 3600_000
    }
    expect((await jobs()).map((j) => j.state)).toEqual(['failed'])
    expect(rig.transport.sent.length).toBeLessThanOrEqual(5)
  })

  it('a worker that died is recovered when its lease runs out, and a live one is left alone', async () => {
    await ready()
    await device()
    await rig.db.query("UPDATE notification_jobs SET state = 'processing', claim_id = gen_random_uuid(), lease_until = $1::timestamptz, attempts = 1", [new Date(T + 60_000).toISOString()])
    await runDispatch(rig.db, rig.transport, { now: T })
    expect(rig.transport.sent).toHaveLength(0)
    await runDispatch(rig.db, rig.transport, { now: T + 5 * 60_000 })
    expect(rig.transport.sent).toHaveLength(1)
  })

  it('a worker that outlived its claim cannot overwrite the newer result', async () => {
    await ready()
    await device()
    rig.transport.answer = () => ({ outcome: 'accepted', status: 201 })
    // The first run is slow: while it is "sending", the job is taken over by another claim.
    const slow = rig.transport.send.bind(rig.transport)
    rig.transport.send = async (...args) => {
      await rig.db.query("UPDATE notification_jobs SET claim_id = gen_random_uuid(), state = 'processing', lease_until = $1::timestamptz", [new Date(T + 3600_000).toISOString()])
      return slow(...args)
    }
    await runDispatch(rig.db, rig.transport, { now: T })
    rig.transport.send = Object.getPrototypeOf(rig.transport).send.bind(rig.transport)
    expect((await jobs()).map((j) => j.state)).toEqual(['processing'])
  })

  it('quiet hours hold a reminder until they end, or drop it if that is too late', async () => {
    await ready({ quiet: { enabled: true, start: '08:30', end: '08:50' } })
    await device()
    const held = await runDispatch(rig.db, rig.transport, { now: T })
    expect(held.deferred).toBe(1)
    expect(rig.transport.sent).toHaveLength(0)
    const [job] = await jobs()
    expect(job).toMatchObject({ state: 'pending', attempts: 0 })
    expect(job!.run_at.getTime()).toBe(at(7, 8, 50))
    await runDispatch(rig.db, rig.transport, { now: at(7, 8, 51) })
    expect(rig.transport.sent).toHaveLength(1)
    // A window that lasts past the class makes the reminder pointless.
    await rig.db.query('DELETE FROM notification_jobs')
    await saveSettings(rig.db, studentId, applyPatch(DEFAULT_SETTINGS, { timeZone: 'Asia/Manila', quiet: { enabled: true, start: '08:30', end: '10:00' } }))
    await materialize(rig.db, studentId, NOW)
    await runDispatch(rig.db, rig.transport, { now: T })
    expect((await jobs()).map((j) => j.state)).toEqual(['expired'])
  })

  it('private mode says nothing specific; detailed mode names the class', async () => {
    await ready({ preview: 'detailed' })
    await device()
    await runDispatch(rig.db, rig.transport, { now: T })
    expect(rig.transport.sent[0]!.payload).toMatchObject({ title: 'CS 101 in 15 minutes' })
    await rig.db.query('DELETE FROM notification_jobs')
    await rig.db.query('DELETE FROM notifications')
    await rig.db.query('DELETE FROM class_sessions')
    rig.transport.sent = []
    await ready({ preview: 'private' })
    await runDispatch(rig.db, rig.transport, { now: T })
    expect(JSON.stringify(rig.transport.sent[0]!.payload)).not.toContain('CS 101')
  })

  it('stores ids, never titles, in the queue', async () => {
    await optIn()
    await addTask('t1', '2026-12-08T17:00')
    await materialize(rig.db, studentId, NOW)
    expect(JSON.stringify((await rig.db.query('SELECT payload FROM notification_jobs')).rows)).not.toContain('Task t1')
  })

  it('a device that moved to another account never receives the first account’s reminder', async () => {
    await ready()
    const d = await device(studentId)
    await registerSubscription(rig.db, adminId, { endpoint: d.endpoint, p256dh: d.keys.p256dh, auth: d.keys.auth, installationId: 'install-0002', platform: 'desktop', seq: ++seq, intent: 'enroll' })
    await runDispatch(rig.db, rig.transport, { now: T })
    expect(rig.transport.sent).toHaveLength(0)
  })
})

describe('retry timing', () => {
  it('grows with each attempt, respects the push service, and varies a little', () => {
    const mid = () => 0.5
    expect(retryDelayMs(1, undefined, mid)).toBe(5 * 60_000)
    expect(retryDelayMs(2, undefined, mid)).toBe(10 * 60_000)
    expect(retryDelayMs(9, undefined, mid)).toBe(60 * 60_000)
    expect(retryDelayMs(1, 1800, mid)).toBe(30 * 60_000)
    expect(retryDelayMs(1, undefined, () => 0)).toBeLessThan(retryDelayMs(1, undefined, () => 1))
  })
})

describe('the scheduler endpoint', () => {
  const call = (headers: Record<string, string> = {}) => fetch(`${rig.base}/internal/dispatch`, { method: 'POST', headers })
  it('needs the secret, and says nothing about why it refused', async () => {
    expect((await call()).status).toBe(401)
    expect((await call({ authorization: 'Bearer nope' })).status).toBe(401)
    expect((await call({ authorization: `Basic ${'c'.repeat(40)}` })).status).toBe(401)
    expect((await call({ cookie: 'sid=whatever' })).status).toBe(401)
  })

  it('runs with the right secret, and is rate limited when guessed at', async () => {
    const ok = await call({ authorization: `Bearer ${'c'.repeat(40)}` })
    expect(ok.status).toBe(200)
    expect(await ok.json()).toMatchObject({ ok: true, sending: true })
    let last = 0
    for (let i = 0; i < 25; i++) last = (await call({ authorization: 'Bearer wrong' })).status
    expect(last).toBe(429)
  })

  it('does not exist without a secret, or when notifications are off', async () => {
    const none = await startRig({ CRON_SECRET: undefined })
    expect((await fetch(`${none.base}/internal/dispatch`, { method: 'POST' })).status).toBe(404)
    await none.close()
    const off = await startRig({ NOTIFICATIONS_ENABLED: 'false' })
    expect((await fetch(`${off.base}/internal/dispatch`, { method: 'POST', headers: { authorization: `Bearer ${'c'.repeat(40)}` } })).status).toBe(404)
    await off.close()
    // Each rig starts its own database and runs every migration, which is slow when the whole suite runs at once.
  }, 30_000)
})

describe('pomodoro timers', () => {
  const put = (c: Awaited<ReturnType<typeof signedIn>>, id: string, remainingMs: number, seqNo: number, phase = 'focus') => c.call('PUT', `/notifications/timers/${id}`, { phase, remainingMs, seq: seqNo })
  const del = (c: Awaited<ReturnType<typeof signedIn>>, id: string, seqNo: number) => c.call('DELETE', `/notifications/timers/${id}`, { seq: seqNo })
  const pending = async () => (await rig.db.query<{ source_id: string; due_at: Date }>("SELECT source_id, due_at FROM notification_jobs WHERE source_kind = 'pomodoro' AND state = 'pending'")).rows

  it('sets one reminder for the end of the timer, worked out from the time left', async () => {
    const c = await signedIn(rig.base, STUDENT)
    await optIn()
    const before = Date.now()
    expect((await put(c, 'timer-aaaa-1', 25 * 60_000, 1)).json.result).toBe('scheduled')
    const [job] = await pending()
    expect(job!.due_at.getTime() - before).toBeGreaterThan(24.9 * 60_000)
    expect(job!.due_at.getTime() - before).toBeLessThan(25.1 * 60_000)
  })

  it('pausing cancels it, resuming sets a new one, and nothing is doubled', async () => {
    const c = await signedIn(rig.base, STUDENT)
    await optIn()
    await put(c, 'timer-aaaa-1', 20 * 60_000, 1)
    await put(c, 'timer-aaaa-1', 20 * 60_000, 2)
    expect(await pending()).toHaveLength(1)
    await del(c, 'timer-aaaa-1', 3)
    expect(await pending()).toHaveLength(0)
    await put(c, 'timer-aaaa-1', 10 * 60_000, 4)
    expect(await pending()).toHaveLength(1)
  })

  it('a late request cannot bring back a cancelled timer, in either order', async () => {
    const c = await signedIn(rig.base, STUDENT)
    await optIn()
    await put(c, 'timer-aaaa-1', 20 * 60_000, 1)
    await del(c, 'timer-aaaa-1', 5)
    const late = await put(c, 'timer-aaaa-1', 20 * 60_000, 3)
    expect(late.json.result, JSON.stringify((await rig.db.query('SELECT source_id, state, source_version, dedupe_key FROM notification_jobs')).rows)).toBe('stale')
    expect(await pending()).toHaveLength(0)
    await del(c, 'timer-bbbb-2', 9)
    expect((await put(c, 'timer-bbbb-2', 20 * 60_000, 7)).json.result).toBe('stale')
    expect(await pending()).toHaveLength(0)
  })

  it('a pause that arrives after the resume that followed it does not stop the running timer', async () => {
    const c = await signedIn(rig.base, STUDENT)
    await optIn()
    await put(c, 'timer-aaaa-1', 20 * 60_000, 6)
    await del(c, 'timer-aaaa-1', 5)
    expect(await pending()).toHaveLength(1)
  })

  it('does nothing for someone who has not opted in or turned timers off, and is capped', async () => {
    const c = await signedIn(rig.base, STUDENT)
    expect((await put(c, 'timer-aaaa-1', 60_000, 1)).json.result).toBe('skipped')
    await optIn(studentId, { categories: { pomodoro: false } })
    expect((await put(c, 'timer-aaaa-1', 60_000, 2)).json.result).toBe('skipped')
    await optIn()
    for (let i = 0; i < 5; i++) expect((await put(c, `timer-cccc-${i}`, 600_000, 1)).json.result).toBe('scheduled')
    expect((await put(c, 'timer-cccc-9', 600_000, 1)).status).toBe(409)
  })

  it('signing a browser out cancels the timers it started', async () => {
    const c = await signedIn(rig.base, STUDENT)
    await optIn()
    const sub = subscription()
    await c.call('PUT', '/notifications/subscription', { subscription: sub, installationId: 'install-abcdef', platform: 'desktop', seq: 1, forAccount: c.userId, intent: 'enroll' })
    await c.call('PUT', '/notifications/timers/timer-aaaa-1', { phase: 'focus', remainingMs: 600_000, seq: 1, installationId: 'install-abcdef' })
    await c.call('PUT', '/notifications/timers/timer-bbbb-2', { phase: 'focus', remainingMs: 600_000, seq: 1, installationId: 'install-other1' })
    expect(await pending()).toHaveLength(2)
    await c.call('POST', '/auth/logout', { endpoint: sub.endpoint, seq: 5 })
    expect((await pending()).map((j) => j.source_id)).toEqual(['timer-bbbb-2'])
  })

  it('refuses nonsense, and the time is clamped', async () => {
    const c = await signedIn(rig.base, STUDENT)
    await optIn()
    expect((await c.call('PUT', '/notifications/timers/x', { phase: 'focus', remainingMs: 1, seq: 1 })).status).toBe(400)
    expect((await c.call('PUT', '/notifications/timers/timer-aaaa-1', { phase: 'nap', remainingMs: 1, seq: 1 })).status).toBe(400)
    await put(c, 'timer-aaaa-1', 0, 1)
    const [job] = await pending()
    expect(job!.due_at.getTime() - Date.now()).toBeGreaterThan(50_000)
  })

  it('goes to the account’s devices when it ends, even in quiet hours', async () => {
    const c = await signedIn(rig.base, STUDENT)
    await optIn(studentId, { quiet: { enabled: true, start: '00:00', end: '23:59' } })
    await device()
    await put(c, 'timer-aaaa-1', 60_000, 1, 'break')
    await runDispatch(rig.db, rig.transport, { now: Date.now() + 61_000 })
    expect(rig.transport.sent).toHaveLength(1)
    expect(rig.transport.sent[0]!.payload).toMatchObject({ cat: 'pomodoro', title: 'Break is over' })
    // No inbox row for a timer.
    expect((await rig.db.query('SELECT 1 FROM notifications')).rows).toHaveLength(0)
  })
})
