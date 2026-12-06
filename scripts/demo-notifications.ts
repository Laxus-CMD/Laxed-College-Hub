/**
 * Fills a LOCAL development database so the notification screens have something to show, and writes the settings the
 * API needs to switch notifications on (own throwaway push keys). For demos only: it never touches a real database.
 *
 *   npm run demo:notify          (stop the API first: the local database has one user at a time)
 *   npm run dev:api:demo         (terminal 1)
 *   npm run dev                  (terminal 2) then open http://localhost:5173
 *   sign in as student@collegehub.test / Student-Test-2026!
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { generateVAPIDKeys } from 'web-push'
import { loadConfig } from '../server/config.ts'
import { connectDb } from '../server/db.ts'
import { migrate } from '../server/migrate.ts'
import { applyPatch, DEFAULT_SETTINGS, saveSettings } from '../server/notify/settings.ts'
import { seedTestAccounts } from '../server/seed.ts'

// Its own local database folder, so a demo never mixes with (or damages) anything else.
const DEMO_DB = 'server/.data/demo-pglite'
const config = loadConfig({ NODE_ENV: 'development', DATABASE_URL: DEMO_DB })

const ENV = '.env.demo.local'
// Rewritten when it lacks the demo database line (an older copy from before it had one).
if (!existsSync(ENV) || !readFileSync(ENV, 'utf8').includes('DATABASE_URL=')) {
  const keys = generateVAPIDKeys()
  writeFileSync(
    ENV,
    [`DATABASE_URL=${DEMO_DB}`, 'NOTIFICATIONS_ENABLED=true', 'PUSH_DISPATCH_ENABLED=true', 'NOTIFY_ALLOW_NON_PRODUCTION=true', `VAPID_PUBLIC_KEY=${keys.publicKey}`, `VAPID_PRIVATE_KEY=${keys.privateKey}`, 'VAPID_SUBJECT=mailto:demo@example.test', ''].join('\n'),
  )
  console.log(`Wrote ${ENV} (throwaway push keys, not committed).`)
}

const db = await connectDb(DEMO_DB)
await migrate(db)
await seedTestAccounts(db, { N: config.SCRYPT_N, r: 8, p: 1 })
const id = (await db.query<{ id: string }>('SELECT id FROM users WHERE email = $1', ['student@collegehub.test'])).rows[0]!.id

await db.query('INSERT INTO student_profiles (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [id])
await db.query("INSERT INTO courses (user_id, id, code, name, units, color, bytes) VALUES ($1, 'demo-c1', 'CS 101', 'Data Structures', 3, '#3f7d4c', 1) ON CONFLICT DO NOTHING", [id])
await db.query("INSERT INTO class_sessions (user_id, id, course_id, days, start_time, end_time, room, bytes) VALUES ($1, 'demo-s1', 'demo-c1', '{1,3}', '09:15', '10:45', 'UH 310', 1) ON CONFLICT DO NOTHING", [id])
await saveSettings(db, id, applyPatch(DEFAULT_SETTINGS, { categories: { briefing: true, weekly: true, overdue: true } }))

// A believable inbox: some unread, some read, over three days, every kind.
await db.query('DELETE FROM notifications WHERE user_id = $1', [id])
const rows: Array<[string, string, string, string, number, boolean]> = [
  ['class', 'Class starting soon', 'You have a class in 15 minutes.', 'schedule', 4, false],
  ['assignment', 'Due soon', 'A task or assignment is due soon.', 'tasks', 35, false],
  ['briefing', 'Good morning', 'Today you have 2 classes and 1 assignment due.', 'overview', 130, false],
  ['assignment', '3 deadlines coming up', 'Open your tasks to see them.', 'tasks', 300, true],
  ['overdue', 'Something is overdue', 'A task has passed its due date.', 'tasks', 60 * 26, true],
  ['class', 'Class starting soon', 'You have a class in 15 minutes.', 'schedule', 60 * 27, true],
  ['weekly', 'Your week ahead', 'This week: 4 classes, 2 assignments due and 1 task due.', 'overview', 60 * 50, true],
  ['system', 'College Hub', 'Notifications are working on this device.', 'notifications', 60 * 80, true],
]
for (const [category, title, body, route, minutesAgo, read] of rows) {
  await db.query(
    `INSERT INTO notifications (user_id, category, title, body, route, created_at, read_at)
     VALUES ($1, $2, $3, $4, $5, now() - make_interval(mins => $6), CASE WHEN $7::boolean THEN now() ELSE NULL END)`,
    [id, category, title, body, route, minutesAgo, read],
  )
}
await db.close()
console.log(`Demo data ready: ${rows.length} notifications for student@collegehub.test (3 unread).`)
