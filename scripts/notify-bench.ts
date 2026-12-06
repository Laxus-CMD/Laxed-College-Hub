/**
 * A rough load check for the notification engine, with made-up students. Not a claim about real usage.
 *
 *   node scripts/notify-bench.ts 100 1000        (embedded Postgres: one connection, so a floor, not a forecast)
 *   TEST_DATABASE_URL=postgres://… node scripts/notify-bench.ts 1000   (a real server; wipes its public schema)
 *
 * Each student gets 6 weekly classes, 25 open tasks and one device, with notifications on.
 */
import { connectDb } from '../server/db.ts'
import { migrate } from '../server/migrate.ts'
import { runDispatch } from '../server/notify/dispatch.ts'
import { materialize } from '../server/notify/materialize.ts'
import type { PushTransport } from '../server/notify/transport.ts'

const url = process.env.TEST_DATABASE_URL ?? 'memory://'
const sizes = process.argv.slice(2).map(Number).filter((n) => n > 0)
if (!sizes.length) sizes.push(100, 1000)
const ms = (t: number) => `${Math.round(t)} ms`

for (const n of sizes) {
  const db = await connectDb(url, { poolMax: 5 })
  if (url !== 'memory://') await db.exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public;')
  await migrate(db)
  await db.exec(`
    INSERT INTO users (email, name, password_hash) SELECT 'b' || g || '@bench.test', 'Bench', 'x' FROM generate_series(1, ${n}) g;
    INSERT INTO student_profiles (user_id) SELECT id FROM users;
    INSERT INTO courses (user_id, id, code, name, units, color, bytes) SELECT id, 'c1', 'CS', 'CS', 3, '#fff', 1 FROM users;
    INSERT INTO class_sessions (user_id, id, course_id, days, start_time, end_time, bytes)
      SELECT u.id, 's' || k, 'c1', '{0,1,2,3,4,5,6}', lpad((7 + k)::text, 2, '0') || ':00', lpad((8 + k)::text, 2, '0') || ':00', 1 FROM users u, generate_series(1, 6) k;
    INSERT INTO tasks (user_id, id, kind, title, due, done, source, bytes)
      SELECT u.id, 't' || k, 'assignment', 'Task', to_char(now() + make_interval(hours => k * 2), 'YYYY-MM-DD"T"HH24:MI'), false, 'manual', 1 FROM users u, generate_series(1, 25) k;
    INSERT INTO notification_settings (user_id, settings) SELECT id, '{"timeZone":"Asia/Manila"}' FROM users;
    INSERT INTO push_subscriptions (user_id, installation_id, endpoint, endpoint_hash, p256dh, auth)
      SELECT id, 'install-bench', 'https://fcm.googleapis.com/fcm/send/' || id, md5(id::text), 'p', 'a' FROM users;`)

  const ids = (await db.query<{ id: string }>('SELECT id FROM users')).rows.map((r) => r.id)
  let t = performance.now()
  for (const id of ids) await materialize(db, id)
  const plan = performance.now() - t
  const jobs = Number((await db.query<{ n: string }>('SELECT count(*) AS n FROM notification_jobs')).rows[0]!.n)

  // Everything that is due in the next 3 hours, in runs of the size the scheduler would make.
  const sent: unknown[] = []
  const transport: PushTransport = { send: async (...a) => (sent.push(a), { outcome: 'accepted', status: 201 }) }
  const horizon = Date.now() + 3 * 3600_000
  let runs = 0
  const times: number[] = []
  t = performance.now()
  for (;;) {
    const s = performance.now()
    const out = await runDispatch(db, transport, { now: horizon, batch: 20, sweepBatch: 0 })
    times.push(performance.now() - s)
    runs++
    if (out.claimed === 0 || runs > 20_000) break
  }
  const total = performance.now() - t
  const per = times.reduce((a, b) => a + b, 0) / Math.max(1, times.length)
  console.log(
    `${String(n).padStart(6)} students | jobs queued ${jobs} (${(jobs / n).toFixed(1)}/student) | planning ${ms(plan)} (${ms(plan / n)}/student) | ` +
      `${sent.length} pushes in ${runs} runs of up to 20 jobs, ${ms(total)} total, ${ms(per)} per run`,
  )
  await db.close()
}
