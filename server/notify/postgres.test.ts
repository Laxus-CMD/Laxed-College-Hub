// @vitest-environment node
/**
 * Runs against a REAL Postgres, because the embedded one used by the other tests has a single connection and so
 * cannot show locking or concurrency. Skipped unless TEST_DATABASE_URL is set (CI sets it).
 * It wipes the `public` schema of that database, so it refuses anything that is not clearly a throwaway one.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { connectDb, type Db } from '../db.ts'
import { migrate } from '../migrate.ts'
import { seedTestAccounts, TEST_ACCOUNTS } from '../seed.ts'
import { runDispatch } from './dispatch.ts'
import { materialize } from './materialize.ts'
import { applyPatch, DEFAULT_SETTINGS, saveSettings } from './settings.ts'
import { registerSubscription } from './subscriptions.ts'
import { setTimer } from './timers.ts'
import { FakeTransport } from './testkit.ts'

const URL = process.env.TEST_DATABASE_URL
const throwaway = (u: string) => /^postgres(ql)?:\/\/[^/]*@?(localhost|127\.0\.0\.1)[:/]/.test(u) || /\/[^/?]*test[^/?]*(\?|$)/i.test(u)

describe.skipIf(!URL)('real Postgres', () => {
  let db: Db
  let studentId: string
  let adminId: string

  beforeAll(async () => {
    if (!throwaway(URL!)) throw new Error('TEST_DATABASE_URL must point at a local or clearly named test database. It is wiped.')
    db = await connectDb(URL!, { poolMax: 10 })
    await db.exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public;')
    await migrate(db)
    await seedTestAccounts(db, { N: 2 ** 10, r: 8, p: 1 })
    const id = async (email: string) => (await db.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [email])).rows[0]!.id
    studentId = await id(TEST_ACCOUNTS[1]!.email)
    adminId = await id(TEST_ACCOUNTS[0]!.email)
    await saveSettings(db, studentId, applyPatch(DEFAULT_SETTINGS, { timeZone: 'Asia/Manila' }))
    await registerSubscription(db, studentId, { endpoint: 'https://fcm.googleapis.com/fcm/send/pg-1', p256dh: 'p'.repeat(20), auth: 'a'.repeat(20), installationId: 'install-pg01', platform: 'desktop', seq: 1, intent: 'enroll' })
  })
  afterAll(async () => {
    await db?.close()
  })

  const slowTransport = () => {
    const t = new FakeTransport()
    const send = t.send.bind(t)
    t.send = async (...args) => {
      await new Promise((r) => setTimeout(r, 5))
      return send(...args)
    }
    return t
  }

  it('applies every migration on a real server', async () => {
    const { rows } = await db.query<{ n: string }>('SELECT count(*) AS n FROM schema_migrations')
    expect(Number(rows[0]!.n)).toBeGreaterThanOrEqual(12)
  })

  it('several dispatchers at once send each reminder exactly once', async () => {
    const now = Date.now()
    for (let i = 0; i < 40; i++) {
      await db.query(
        `INSERT INTO notification_jobs (user_id, category, source_kind, source_id, occurrence, dedupe_key, due_at, run_at, expires_at, payload)
         VALUES ($1, 'system', 'announcement', $2, 'x', $3, $4::timestamptz, $4::timestamptz, $5::timestamptz, '{"k":"system","title":"Hello","body":"Hi"}')`,
        [studentId, `a${i}`, `announcement:a${i}`, new Date(now - 1000).toISOString(), new Date(now + 3600_000).toISOString()],
      )
    }
    const transport = slowTransport()
    await Promise.all(Array.from({ length: 5 }, () => runDispatch(db, transport, { now, batch: 10 })))
    await runDispatch(db, transport, { now, batch: 10 })
    const tags = transport.sent.map((s) => s.payload.tag)
    expect(new Set(tags).size).toBe(40)
    expect(tags).toHaveLength(40)
    const { rows } = await db.query<{ state: string; n: string }>("SELECT state, count(*) AS n FROM notification_jobs WHERE source_kind = 'announcement' GROUP BY state")
    expect(rows).toEqual([{ state: 'sent', n: '40' }])
  })

  it('planning the same student concurrently makes one set of reminders', async () => {
    await db.query("INSERT INTO student_profiles (user_id) VALUES ($1) ON CONFLICT DO NOTHING", [studentId])
    await db.query("INSERT INTO courses (user_id, id, code, name, units, color, bytes) VALUES ($1, 'c1', 'CS', 'CS', 3, '#fff', 1) ON CONFLICT DO NOTHING", [studentId])
    await db.query("INSERT INTO class_sessions (user_id, id, course_id, days, start_time, end_time, bytes) VALUES ($1, 's1', 'c1', '{0,1,2,3,4,5,6}', '23:00', '23:59', 1) ON CONFLICT DO NOTHING", [studentId])
    await Promise.all(Array.from({ length: 6 }, () => materialize(db, studentId)))
    const { rows } = await db.query<{ n: string; d: string }>("SELECT count(*) AS n, count(DISTINCT dedupe_key) AS d FROM notification_jobs WHERE source_kind = 'class'")
    expect(rows[0]!.n).toBe(rows[0]!.d)
    expect(Number(rows[0]!.n)).toBeGreaterThan(0)
  })

  it('two updates to one timer at once leave exactly one reminder', async () => {
    await Promise.all([setTimer(db, studentId, 'timer-pg-0001', 'focus', 600_000, 5, null), setTimer(db, studentId, 'timer-pg-0001', 'focus', 600_000, 6, null)])
    const { rows } = await db.query<{ n: string }>("SELECT count(*) AS n FROM notification_jobs WHERE source_id = 'timer-pg-0001' AND state = 'pending'")
    expect(rows[0]!.n).toBe('1')
  })

  it('one endpoint registered by two accounts at once ends up with one owner', async () => {
    const e = { endpoint: 'https://fcm.googleapis.com/fcm/send/pg-shared', p256dh: 'p'.repeat(20), auth: 'a'.repeat(20), installationId: 'install-pg02', platform: 'desktop' as const, intent: 'enroll' as const }
    // Different numbers, so there is a definite winner: the higher one.
    const results = await Promise.all([registerSubscription(db, studentId, { ...e, seq: 10 }), registerSubscription(db, adminId, { ...e, seq: 11 })])
    expect(results.every((r) => r.status === 'registered' || r.status === 'stale')).toBe(true)
    const { rows } = await db.query<{ n: string; user_id: string; client_seq: string }>("SELECT count(*) OVER () AS n, user_id, client_seq::text FROM push_subscriptions WHERE endpoint LIKE '%pg-shared'")
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ user_id: adminId, client_seq: '11' })
  })
})
