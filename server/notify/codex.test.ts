// @vitest-environment node
/** Regression tests for the findings of the independent (Codex) review. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { runDispatch } from './dispatch.ts'
import { resetNotificationTablesReady } from './ready.ts'
import { materialize } from './materialize.ts'
import { applyPatch, DEFAULT_SETTINGS, saveSettings } from './settings.ts'
import { registerSubscription } from './subscriptions.ts'
import { cancelTimer, setTimer } from './timers.ts'
import { ADMIN, signedIn, STUDENT, startRig, subscription, type Rig } from './testkit.ts'
import { zonedInstant } from './zoned.ts'

let rig: Rig
let studentId: string
let adminId: string
let seq = 1000
const at = (d: number, h: number, m: number) => zonedInstant({ year: 2026, month: 12, day: d, hour: h, minute: m }, 'Asia/Manila')
const idOf = async (email: string) => (await rig.db.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [email])).rows[0]!.id

beforeAll(async () => {
  rig = await startRig()
  studentId = await idOf(STUDENT.email)
  adminId = await idOf(ADMIN.email)
  await rig.db.query('INSERT INTO student_profiles (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [studentId])
  await rig.db.query("INSERT INTO courses (user_id, id, code, name, units, color, bytes) VALUES ($1, 'c1', 'CS', 'CS', 3, '#fff', 1)", [studentId])
})
afterAll(() => rig.close())
beforeEach(async () => {
  for (const t of ['notification_deliveries', 'notifications', 'notification_jobs', 'notification_state', 'notification_settings', 'push_subscriptions', 'notification_controls', 'class_sessions', 'tasks']) await rig.db.query(`DELETE FROM ${t}`)
  rig.transport.sent = []
  rig.transport.answer = () => ({ outcome: 'accepted', status: 201 })
})

const optIn = (patch: object = {}, id = studentId) => saveSettings(rig.db, id, applyPatch(DEFAULT_SETTINGS, { timeZone: 'Asia/Manila', ...patch }))
const enroll = async (userId = studentId, sub = subscription()) => {
  const r = await registerSubscription(rig.db, userId, { endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, installationId: 'install-0001', platform: 'desktop', seq: ++seq, intent: 'enroll' })
  if (r.status !== 'registered') throw new Error(r.status)
  return { ...sub, id: r.id }
}
const jobs = async () => (await rig.db.query<{ id: string; state: string; run_at: Date; due_at: Date; attempts: number; source_id: string }>('SELECT id::text, state, run_at, due_at, attempts, source_id FROM notification_jobs ORDER BY id')).rows
const body = (c: { userId: string }, sub: ReturnType<typeof subscription>, over: object = {}) => ({ subscription: sub, installationId: 'install-0001', platform: 'desktop', seq: ++seq, forAccount: c.userId, intent: 'enroll', ...over })

describe('N10: the operator pause applies to the test button too', () => {
  it('refuses while paused or while the system category is held, before any request goes out', async () => {
    const c = await signedIn(rig.base, STUDENT)
    await enroll()
    await rig.db.query("INSERT INTO notification_controls (key, value) VALUES ('paused', 'true')")
    expect((await c.call('POST', '/notifications/test')).status).toBe(503)
    await rig.db.query('DELETE FROM notification_controls')
    await rig.db.query("INSERT INTO notification_controls (key, value) VALUES ('disabled_categories', '[\"system\"]')")
    expect((await c.call('POST', '/notifications/test')).status).toBe(503)
    expect(rig.transport.sent).toHaveLength(0)
    await rig.db.query('DELETE FROM notification_controls')
    expect((await c.call('POST', '/notifications/test')).json).toMatchObject({ devices: 1, accepted: 1 })
  })
})

describe('N02: a removed device is not brought back by the app refreshing itself', () => {
  it('only an explicit enrol brings a device back', async () => {
    const c = await signedIn(rig.base, STUDENT)
    await optIn()
    const sub = subscription()
    expect((await c.call('PUT', '/notifications/subscription', body(c, sub))).json.id).toBeTruthy()
    const [{ id }] = (await c.call('GET', '/notifications/devices')).json.devices
    await c.call('DELETE', `/notifications/devices/${id}`, {})
    // The still-subscribed browser opens the app: a refresh with a higher number.
    expect((await c.call('PUT', '/notifications/subscription', body(c, sub, { intent: 'refresh' }))).json).toMatchObject({ removed: true })
    expect((await c.call('GET', '/notifications/devices')).json.devices).toEqual([])
    // The person turning it on again is a different thing.
    expect((await c.call('PUT', '/notifications/subscription', body(c, sub))).json.id).toBeTruthy()
    expect((await c.call('GET', '/notifications/devices')).json.devices).toHaveLength(1)
  })

  it('a refresh never creates a device, or takes one that belongs to someone else', async () => {
    const a = await signedIn(rig.base, STUDENT)
    const b = await signedIn(rig.base, ADMIN)
    const unknown = subscription()
    expect((await a.call('PUT', '/notifications/subscription', body(a, unknown, { intent: 'refresh' }))).json.removed).toBe(true)
    expect((await a.call('GET', '/notifications/devices')).json.devices).toEqual([])
    const mine = subscription()
    await a.call('PUT', '/notifications/subscription', body(a, mine))
    expect((await b.call('PUT', '/notifications/subscription', body(b, mine, { intent: 'refresh' }))).json.removed).toBe(true)
    expect((await a.call('GET', '/notifications/devices')).json.devices).toHaveLength(1)
    expect((await b.call('GET', '/notifications/devices')).json.devices).toEqual([])
    // A refresh of its own live device is fine.
    expect((await a.call('PUT', '/notifications/subscription', body(a, mine, { intent: 'refresh' }))).json.id).toBeTruthy()
  })
})

describe('N01: a registration is only for the account it was started for', () => {
  it('is refused when the cookie now belongs to someone else', async () => {
    const b = await signedIn(rig.base, ADMIN)
    const res = await b.call('PUT', '/notifications/subscription', body({ userId: studentId }, subscription()))
    expect(res.status).toBe(409)
    expect((await b.call('GET', '/notifications/devices')).json.devices).toEqual([])
    expect((await b.call('PUT', '/notifications/subscription', { ...body(b, subscription()), forAccount: undefined })).status).toBe(400)
  })
})

describe('N03: a send result cannot touch a device that moved meanwhile', () => {
  it('a 410 for the old registration leaves the new owner’s device alone, and a moved device is not sent to', async () => {
    await optIn()
    const dev = await enroll(studentId)
    await rig.db.query("INSERT INTO class_sessions (user_id, id, course_id, days, start_time, end_time, bytes) VALUES ($1, 's1', 'c1', '{1}', '09:00', '10:00', 1)", [studentId])
    await materialize(rig.db, studentId, at(7, 8, 0))
    // While the push is on the wire, the browser is handed to the other account.
    rig.transport.answer = () => ({ outcome: 'gone', status: 410 })
    const send = rig.transport.send.bind(rig.transport)
    rig.transport.send = async (...args) => {
      await registerSubscription(rig.db, adminId, { endpoint: dev.endpoint, p256dh: dev.keys.p256dh, auth: dev.keys.auth, installationId: 'install-0002', platform: 'desktop', seq: ++seq, intent: 'enroll' })
      return send(...args)
    }
    await runDispatch(rig.db, rig.transport, { now: at(7, 8, 46) })
    const live = await rig.db.query('SELECT user_id FROM push_subscriptions WHERE revoked_at IS NULL')
    expect(live.rows).toEqual([{ user_id: adminId }])
  })

  it('a device removed before its turn is skipped', async () => {
    await optIn()
    const first = await enroll(studentId)
    await enroll(studentId)
    await rig.db.query("INSERT INTO class_sessions (user_id, id, course_id, days, start_time, end_time, bytes) VALUES ($1, 's1', 'c1', '{1}', '09:00', '10:00', 1)", [studentId])
    await materialize(rig.db, studentId, at(7, 8, 0))
    const send = rig.transport.send.bind(rig.transport)
    let n = 0
    rig.transport.send = async (...args) => {
      // After the first request, the other device is removed.
      if (n++ === 0) await rig.db.query("UPDATE push_subscriptions SET endpoint = NULL, p256dh = NULL, auth = NULL, revoked_at = now() WHERE id <> $1", [first.id])
      return send(...args)
    }
    await runDispatch(rig.db, rig.transport, { now: at(7, 8, 46) })
    expect(rig.transport.sent).toHaveLength(1)
  })
})

describe('N05 and N06: combined pushes', () => {
  const deadlines = async () => {
    for (let i = 1; i <= 3; i++) await rig.db.query("INSERT INTO tasks (user_id, id, kind, title, due, done, source, bytes) VALUES ($1, $2, 'assignment', 'x', $3, false, 'manual', 1)", [studentId, `t${i}`, `2026-12-08T${String(8 + i).padStart(2, '0')}:00`])
  }

  it('when the run is out of time before it starts, every claimed reminder is handed back untouched', async () => {
    await optIn({ assignmentLeadHours: [24] })
    await deadlines()
    await enroll()
    await materialize(rig.db, studentId, at(7, 8, 0))
    await runDispatch(rig.db, rig.transport, { now: at(7, 12, 0), budgetMs: -1000 })
    expect((await jobs()).map((j) => [j.state, j.attempts])).toEqual([['pending', 0], ['pending', 0], ['pending', 0]])
    expect(rig.transport.sent).toHaveLength(0)
  })

  it('when the combined push has to be retried, the others wait for it instead of going out one by one', async () => {
    await optIn({ assignmentLeadHours: [24] })
    await deadlines()
    await enroll()
    await materialize(rig.db, studentId, at(7, 8, 0))
    rig.transport.answer = () => ({ outcome: 'retry', status: 503 })
    await runDispatch(rig.db, rig.transport, { now: at(7, 12, 0) })
    const all = await jobs()
    const lead = all.find((j) => j.state === 'retry')!
    for (const j of all) expect(j.run_at.getTime()).toBe(lead.run_at.getTime())
  })
})

describe('N07: timers', () => {
  it('a pause that arrives while the alert is already claimed still stops it', async () => {
    await optIn()
    await setTimer(rig.db, studentId, 'timer-aaaa-1', 'focus', 60_000, 1, null)
    await rig.db.query("UPDATE notification_jobs SET state = 'processing', claim_id = gen_random_uuid(), lease_until = now() + interval '1 minute'")
    await cancelTimer(rig.db, studentId, 'timer-aaaa-1', 2)
    expect((await jobs()).map((j) => j.state)).toEqual(['cancelled'])
  })

  it('an alert is dropped at send time if the timer was restarted after it was made', async () => {
    await optIn()
    await enroll()
    await setTimer(rig.db, studentId, 'timer-aaaa-1', 'focus', 60_000, 1, null)
    await rig.db.query("INSERT INTO notification_jobs (user_id, category, source_kind, source_id, occurrence, dedupe_key, due_at, run_at, expires_at, payload, source_version) SELECT user_id, category, source_kind, source_id, occurrence, 'later', due_at + interval '1 hour', due_at + interval '1 hour', expires_at + interval '1 hour', payload, 2 FROM notification_jobs")
    await runDispatch(rig.db, rig.transport, { now: Date.now() + 90_000 })
    expect(rig.transport.sent).toHaveLength(0)
    expect((await jobs()).find((j) => j.state === 'cancelled')).toBeTruthy()
  })

  it('different timers started at the same moment cannot pass the cap', async () => {
    await optIn()
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => setTimer(rig.db, studentId, `timer-capp-${i}`, 'focus', 600_000, 1, null)))
    expect(results.filter((r) => r === 'scheduled')).toHaveLength(5)
  })
})

describe('N08: a time zone change moves what is waiting', () => {
  it('the same daily briefing moves to the new zone instead of staying at the old UTC time', async () => {
    await optIn({ categories: { briefing: true }, briefingTime: '08:00' })
    await rig.db.query("INSERT INTO tasks (user_id, id, kind, title, due, done, source, bytes) VALUES ($1, 't1', 'todo', 'x', '2026-12-08', false, 'manual', 1)", [studentId])
    await materialize(rig.db, studentId, at(7, 6, 0))
    const before = (await jobs()).find((j) => j.due_at.getTime() === at(7, 8, 0))
    expect(before).toBeTruthy()
    await optIn({ categories: { briefing: true }, briefingTime: '08:00', timeZone: 'America/New_York' })
    await materialize(rig.db, studentId, at(7, 6, 0))
    const after = (await jobs()).filter((j) => j.state === 'pending')
    expect(after.some((j) => j.due_at.getTime() === at(7, 8, 0))).toBe(false)
    expect(after.some((j) => j.due_at.getTime() === zonedInstant({ year: 2026, month: 12, day: 7, hour: 8, minute: 0 }, 'America/New_York'))).toBe(true)
  })
})

describe('N09: settings changed from two places at once', () => {
  it('both changes stick', async () => {
    const c = await signedIn(rig.base, STUDENT)
    await optIn({ preview: 'detailed' })
    await Promise.all([c.call('PATCH', '/notifications/settings', { preview: 'private' }), c.call('PATCH', '/notifications/settings', { classLeadMinutes: 30 })])
    const s = (await c.call('GET', '/notifications/settings')).json.settings
    expect(s).toMatchObject({ preview: 'private', classLeadMinutes: 30 })
  })

  it('turning notifications on never resets settings that exist', async () => {
    const c = await signedIn(rig.base, STUDENT)
    await optIn({ preview: 'detailed', classLeadMinutes: 60 })
    await c.call('PUT', '/notifications/subscription', body(c, subscription()))
    expect((await c.call('GET', '/notifications/settings')).json.settings).toMatchObject({ preview: 'detailed', classLeadMinutes: 60 })
  })
})

describe('N11: late sends', () => {
  it('a reminder that runs out of time while an earlier device is being tried is not sent to the next one', async () => {
    await optIn()
    await enroll()
    await enroll()
    await rig.db.query("INSERT INTO class_sessions (user_id, id, course_id, days, start_time, end_time, bytes) VALUES ($1, 's1', 'c1', '{1}', '09:00', '10:00', 1)", [studentId])
    await materialize(rig.db, studentId, at(7, 8, 0))
    const send = rig.transport.send.bind(rig.transport)
    rig.transport.send = async (...args) => {
      await new Promise((r) => setTimeout(r, 800))
      return send(...args)
    }
    // 0.3 s before the class starts: the first device is tried, then time is up.
    await runDispatch(rig.db, rig.transport, { now: at(7, 9, 0) - 300 })
    expect(rig.transport.sent).toHaveLength(1)
  })
})

describe('N13: ordinary saves never depend on notifications', () => {
  it('a save works when the notification tables are not there yet', async () => {
    resetNotificationTablesReady()
    const early = await startRig()
    await early.db.exec('DROP TABLE notification_state CASCADE')
    const c = await signedIn(early.base, STUDENT)
    const id = (await early.db.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [STUDENT.email])).rows[0]!.id
    const cfg = await c.call('GET', '/data')
    const res = await c.call('POST', '/data/sync', { accountId: id, clientId: 'tab-early-1', baseRevision: cfg.json.revision, upsert: { tasks: [{ id: 'e1', kind: 'assignment', title: 'x', done: false, source: 'manual', due: '2026-12-08' }] } })
    expect(res.status).toBe(200)
    await early.close()
  })

  it('a student outside the pilot is not marked for planning by a save', async () => {
    const pilot = await startRig({ NOTIFY_PILOT_EMAILS: ADMIN.email })
    const id = (await pilot.db.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [STUDENT.email])).rows[0]!.id
    await pilot.db.query('INSERT INTO notification_state (user_id, dirty_since) VALUES ($1, NULL)', [id])
    const c = await signedIn(pilot.base, STUDENT)
    const cfg = await c.call('GET', '/data')
    await c.call('POST', '/data/sync', { accountId: id, clientId: 'tab-pilot-1', baseRevision: cfg.json.revision, upsert: { tasks: [{ id: 'p1', kind: 'assignment', title: 'x', done: false, source: 'manual', due: '2026-12-08' }] } })
    expect((await pilot.db.query<{ dirty_since: Date | null }>('SELECT dirty_since FROM notification_state WHERE user_id = $1', [id])).rows[0]!.dirty_since).toBeNull()
    await pilot.close()
  })
})
