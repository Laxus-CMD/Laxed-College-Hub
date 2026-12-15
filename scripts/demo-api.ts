/**
 * Starts the API for the local notification demo, pinned to the demo's own embedded database.
 * It ignores any DATABASE_URL already in the shell or in an env file, so it can never run migrations against a real database.
 */
import { readFileSync } from 'node:fs'

const DEMO_DB = 'server/.data/demo-pglite'
const env = process.env as Record<string, string | undefined>

// The demo's settings, from the file the seed script writes.
for (const line of readFileSync('.env.demo.local', 'utf8').split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim())
  if (m && m[1] !== 'DATABASE_URL') env[m[1]!] = m[2]
}
// Pinned, whatever was there before.
env.DATABASE_URL = DEMO_DB
delete env.DATABASE_URL_UNPOOLED
delete env.VERCEL_ENV
env.NODE_ENV = 'development'
if (/^postgres/.test(env.DATABASE_URL)) throw new Error('The demo only runs on its own local database.')

await import('../server/index.ts')
