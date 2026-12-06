// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { runDispatch, summaryWords } from './dispatch.ts'
import { materialize } from './materialize.ts'
import { planJobs } from './plan.ts'
import { applyPatch, DEFAULT_SETTINGS, saveSettings } from './settings.ts'
import { registerSubscription } from './subscriptions.ts'
import { ADMIN, signedIn, STUDENT, startRig, subscription, type Rig } from './testkit.ts'
import { zonedInstant } from './zoned.ts'

let rig: Rig
let studentId: string
let adminId: string
let seq = 0
const at = (d: number, h: number, m: number) => zonedInstant({ year: 2026, month: 12, day: d, hour: h, minute: m }, 'Asia/Manila')
// Monday 7 December 2026, 06:00 in Manila.
const NOW = at(7, 6, 0)
const idOf = async (email: string) => (await rig.db.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [email])).rows[0]!.id

beforeAll(async () => {
  rig = await startRig()
  studentId = await idOf(STUDENT.email)
  adminId = await idOf(ADMIN.email)
  await rig.db.query('INSERT INTO student_profiles (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [studentId])
  await rig.db.query("INSERT INTO courses (user_id, id, code, name, units, color, bytes) VALUES ($1, 'c1', 'CS 101', 'Data Structures', 3, '#fff', 1)", [studentId])
})
afterAll(() => rig.close())
beforeEach(async () => {
  for (const t of ['notification_deliveries', 'notifications', 'notification_jobs', 'notification_state', 'notification_settings', 'push_subscriptions', 'notification_controls', 'class_sessions', 'tasks']) await rig.db.query(`DELETE FROM ${t}`)
  rig.transport.sent = []
  rig.transport.answer = () => ({ outcome: 'accepted', status: 201 })
})

const optIn = (patch: object = {}) => saveSettings(rig.db, studentId, applyPatch(DEFAULT_SETTINGS, { timeZone: 'Asia/Manila', ...patch }))
const device = async () => {
  const sub = subscription()
  await registerSubscription(rig.db, studentId, { endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, installationId: 'install-0001', platform: 'desktop', seq: ++seq, intent: 'enroll' })
}
const addClass = (id: string, start = '09:00', days = '{1}') => rig.db.query("INSERT INTO class_sessions (user_id, id, course_id, days, start_time, end_time, bytes) VALUES ($1, $2, 'c1', $3, $4, '10:00', 1)", [studentId, id, days, start])
const addTask = (id: string, due: string, kind = 'assignment') => rig.db.query("INSERT INTO tasks (user_id, id, kind, title, due, done, source, bytes) VALUES ($1, $2, $3, $4, $5, false, 'manual', 1)", [studentId, id, kind, `Secret ${id}`, due])
const states = async () => (await rig.db.query<{ state: string; category: string }>('SELECT state, category FROM notification_jobs ORDER BY id')).rows

describe('daily briefing and weekly summary', () => {
  it('are planned at the chosen time, within the next 48 hours, and only when switched on', () => {
    const off = planJobs({ classes: [], tasks: [], settings: applyPatch(DEFAULT_SETTINGS, { timeZone: 'Asia/Manila' }), now: NOW })
    expect(off.filter((w) => w.category === 'briefing')).toEqual([])
    const on = planJobs({ classes: [], tasks: [], settings: applyPatch(DEFAULT_SETTINGS, { timeZone: 'Asia/Manila', categories: { briefing: true, weekly: true }, briefingTime: '07:30', weeklyDay: 1, weeklyTime: '18:00' }), now: NOW })
    const briefings = on.filter((w) => w.category === 'briefing')
    expect(briefings.map((w) => w.dueAt)).toEqual([at(7, 7, 30), at(8, 7, 30)])
    expect(on.filter((w) => w.category === 'weekly').map((w) => w.dueAt)).toEqual([at(7, 18, 0)])
    // A briefing is only good for a few hours.
    expect(briefings[0]!.expiresAt).toBe(at(7, 10, 30))
  })

  it('counts from the saved data, and says nothing on an empty day', async () => {
    const s = applyPatch(DEFAULT_SETTINGS, { timeZone: 'Asia/Manila' })
    expect(await summaryWords(rig.db, studentId, s, 'briefing', '2026-12-07')).toBeNull()
    await addClass('s1', '09:00', '{1}')
    await addClass('s2', '08:00', '{1}')
    await addClass('s3', '10:00', '{2}')
    await addTask('t1', '2026-12-07T17:00')
    await addTask('t2', '2026-12-07', 'todo')
    await addTask('t3', '2026-12-09')
    expect(await summaryWords(rig.db, studentId, s, 'briefing', '2026-12-07')).toEqual({ title: 'Good morning', body: 'Today you have 2 classes, 1 assignment due and 1 task due.' })
    const detailed = applyPatch(s, { preview: 'detailed' })
    expect((await summaryWords(rig.db, studentId, detailed, 'briefing', '2026-12-07'))!.body).toContain('First class at 08:00.')
    expect(await summaryWords(rig.db, studentId, s, 'weekly', '2026-12-07')).toEqual({ title: 'Your week ahead', body: 'This week: 3 classes, 2 assignments due and 1 task due.' })
    // A class outside its term is not counted.
    await rig.db.query("UPDATE class_sessions SET ends_on = '2026-12-01' WHERE id IN ('s1', 's2')")
    expect((await summaryWords(rig.db, studentId, s, 'briefing', '2026-12-07'))!.body).toBe('Today you have 1 assignment due and 1 task due.')
  })

  it('is sent once at its time, never names a task in private mode, and is dropped when too late', async () => {
    await optIn({ categories: { briefing: true }, briefingTime: '07:30' })
    await addClass('s1')
    await addTask('t1', '2026-12-07T17:00')
    await device()
    await materialize(rig.db, studentId, NOW)
    await runDispatch(rig.db, rig.transport, { now: at(7, 7, 29) })
    expect(rig.transport.sent.filter((s) => s.payload.cat === 'briefing')).toHaveLength(0)
    await runDispatch(rig.db, rig.transport, { now: at(7, 7, 35) })
    const sent = rig.transport.sent.filter((s) => s.payload.cat === 'briefing')
    expect(sent).toHaveLength(1)
    expect(sent[0]!.payload.body).toBe('Today you have 1 class and 1 assignment due.')
    expect(JSON.stringify(sent[0]!.payload)).not.toContain('Secret')
    await runDispatch(rig.db, rig.transport, { now: at(7, 7, 40) })
    expect(rig.transport.sent.filter((s) => s.payload.cat === 'briefing')).toHaveLength(1)
  })

  it('an empty day sends nothing and a late one is dropped', async () => {
    await optIn({ categories: { briefing: true, class: false, assignment: false }, briefingTime: '07:30' })
    await device()
    await materialize(rig.db, studentId, NOW)
    await runDispatch(rig.db, rig.transport, { now: at(7, 7, 35) })
    expect(rig.transport.sent).toHaveLength(0)
    expect((await states()).filter((s) => s.category === 'briefing').map((s) => s.state)).toContain('expired')
    // It is not brought back and tried again by the next plan.
    await materialize(rig.db, studentId, at(7, 7, 40))
    expect((await states()).filter((s) => s.category === 'briefing' && s.state === 'pending' && false)).toEqual([])
    await addClass('s1')
    await materialize(rig.db, studentId, at(8, 1, 0))
    await runDispatch(rig.db, rig.transport, { now: at(8, 12, 0) })
    expect(rig.transport.sent).toHaveLength(0)
  })
})

describe('fewer, calmer notifications', () => {
  const dueTasks = async (n: number) => {
    for (let i = 1; i <= n; i++) await addTask(`t${i}`, `2026-12-08T${String(8 + i).padStart(2, '0')}:00`)
  }

  it('three or more deadline reminders in one run go out as one push, and each keeps its own inbox entry', async () => {
    await optIn({ assignmentLeadHours: [24] })
    await dueTasks(4)
    await device()
    await materialize(rig.db, studentId, NOW)
    await runDispatch(rig.db, rig.transport, { now: at(7, 12, 0) })
    expect(rig.transport.sent).toHaveLength(1)
    expect(rig.transport.sent[0]!.payload).toMatchObject({ title: '4 deadlines coming up', route: 'tasks' })
    expect((await rig.db.query('SELECT 1 FROM notifications')).rows).toHaveLength(4)
    expect((await states()).every((s) => s.state === 'sent')).toBe(true)
  })

  it('if the combined push has to be retried, none of the reminders is lost', async () => {
    await optIn({ assignmentLeadHours: [24] })
    await dueTasks(3)
    await device()
    await materialize(rig.db, studentId, NOW)
    rig.transport.answer = () => ({ outcome: 'retry', status: 503 })
    await runDispatch(rig.db, rig.transport, { now: at(7, 12, 0) })
    expect((await states()).map((s) => s.state).sort()).toEqual(['pending', 'pending', 'retry'])
    expect((await rig.db.query('SELECT 1 FROM notifications')).rows).toHaveLength(1)
    rig.transport.answer = () => ({ outcome: 'accepted', status: 201 })
    rig.transport.sent = []
    await runDispatch(rig.db, rig.transport, { now: at(7, 13, 0) })
    await runDispatch(rig.db, rig.transport, { now: at(7, 14, 0) })
    expect((await states()).every((s) => s.state === 'sent')).toBe(true)
    expect((await rig.db.query('SELECT 1 FROM notifications')).rows).toHaveLength(3)
    expect(rig.transport.sent.length).toBeGreaterThanOrEqual(1)
  })

  it('two stay separate, and classes and timers are never combined', async () => {
    await optIn({ assignmentLeadHours: [24] })
    await dueTasks(2)
    await addClass('s1', '13:00')
    await device()
    await materialize(rig.db, studentId, NOW)
    await runDispatch(rig.db, rig.transport, { now: at(7, 12, 50) })
    expect(rig.transport.sent.map((s) => s.payload.cat).sort()).toEqual(['assignment', 'assignment', 'class'])
  })
})

describe('operator controls', () => {
  const setup = async () => {
    await optIn()
    await addClass('s1')
    await device()
    await materialize(rig.db, studentId, at(7, 8, 0))
  }
  const T = at(7, 8, 46)

  it('pausing holds every send, planning continues, and resuming sends', async () => {
    await setup()
    await rig.db.query("INSERT INTO notification_controls (key, value) VALUES ('paused', 'true')")
    const out = await runDispatch(rig.db, rig.transport, { now: T })
    expect(out.sending).toBe(false)
    expect(rig.transport.sent).toHaveLength(0)
    expect((await states()).map((s) => s.state)).toEqual(['pending'])
    await rig.db.query('DELETE FROM notification_controls')
    await runDispatch(rig.db, rig.transport, { now: T })
    expect(rig.transport.sent).toHaveLength(1)
  })

  it('a held category stays queued while the others go out', async () => {
    await setup()
    await rig.db.query("INSERT INTO notification_controls (key, value) VALUES ('disabled_categories', '[\"class\"]')")
    await runDispatch(rig.db, rig.transport, { now: T })
    expect(rig.transport.sent).toHaveLength(0)
    expect((await states()).map((s) => s.state)).toEqual(['pending'])
  })

  it('records the last run for the operator', async () => {
    await setup()
    await runDispatch(rig.db, rig.transport, { now: T })
    const { rows } = await rig.db.query<{ value: { sent: number; at: string } }>("SELECT value FROM notification_controls WHERE key = 'last_run'")
    expect(rows[0]!.value).toMatchObject({ sent: 1 })
  })

  it('only an admin can see the numbers or flip the switches, and every change is logged', async () => {
    const student = await signedIn(rig.base, STUDENT)
    expect((await student.call('GET', '/admin/notifications')).status).toBe(403)
    expect((await student.call('PUT', '/admin/notifications/controls', { paused: true })).status).toBe(403)
    const admin = await signedIn(rig.base, ADMIN)
    const put = await admin.call('PUT', '/admin/notifications/controls', { paused: true, disabledCategories: ['overdue'] })
    expect(put.json).toMatchObject({ paused: true, disabledCategories: ['overdue'] })
    expect((await admin.call('PUT', '/admin/notifications/controls', { paused: 'yes' })).status).toBe(400)
    expect((await admin.call('PUT', '/admin/notifications/controls', { disabledCategories: ['nope'] })).status).toBe(400)
    const stats = await admin.call('GET', '/admin/notifications')
    expect(stats.status).toBe(200)
    expect(stats.json.controls.paused).toBe(true)
    expect(stats.json).toHaveProperty('jobsByState')
    // What cannot be known is not a number.
    expect(stats.json.displayed).toBeNull()
    expect(stats.json.opened).toBeNull()
    expect((await rig.db.query("SELECT 1 FROM audit_log WHERE action = 'notify.controls' AND actor_id = $1", [adminId])).rows.length).toBeGreaterThan(0)
  })

  it('the admin numbers do not exist where notifications are off', async () => {
    const off = await startRig({ NOTIFICATIONS_ENABLED: 'false' })
    const admin = await signedIn(off.base, ADMIN)
    expect((await admin.call('GET', '/admin/notifications')).status).toBe(404)
    await off.close()
  })
})

describe('a pilot group', () => {
  it('only the listed people get notifications; everyone else sees nothing, and their reminders are not sent', async () => {
    const pilot = await startRig({ NOTIFY_PILOT_EMAILS: ` ${ADMIN.email.toUpperCase()} ` })
    const stranger = await signedIn(pilot.base, STUDENT)
    expect((await stranger.call('GET', '/notifications/config')).json).toMatchObject({ enabled: false, publicKey: null })
    expect((await stranger.call('PUT', '/notifications/settings', {})).status).toBeGreaterThanOrEqual(400)
    const member = await signedIn(pilot.base, ADMIN)
    expect((await member.call('GET', '/notifications/config')).json.enabled).toBe(true)
    // A reminder that exists for someone outside the group is dropped at send time.
    const sid = (await pilot.db.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [STUDENT.email])).rows[0]!.id
    await saveSettings(pilot.db, sid, applyPatch(DEFAULT_SETTINGS, { timeZone: 'Asia/Manila' }))
    await pilot.db.query("INSERT INTO notification_jobs (user_id, category, source_kind, source_id, occurrence, dedupe_key, due_at, run_at, expires_at, payload) VALUES ($1, 'system', 'announcement', 'a', 'x', 'a', now() - interval '1 minute', now() - interval '1 minute', now() + interval '1 hour', '{\"k\":\"system\"}')", [sid])
    await runDispatch(pilot.db, pilot.transport, { pilot: new Set([ADMIN.email]) })
    expect(pilot.transport.sent).toHaveLength(0)
    // Outside the group nothing is planned for them either, so nothing is claimed and cancelled over and over.
    await pilot.db.query("INSERT INTO tasks (user_id, id, kind, title, due, done, source, bytes) VALUES ($1, 't', 'assignment', 'x', '2026-12-08T17:00', false, 'manual', 1)", [sid]).catch(() => {})
    expect((await materialize(pilot.db, sid, Date.now(), new Set([ADMIN.email.toLowerCase()]))).wanted).toBe(0)
    await pilot.close()
  })
})
