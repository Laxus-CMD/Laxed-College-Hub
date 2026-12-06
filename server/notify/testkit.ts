import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { generateVAPIDKeys } from 'web-push'
import { createApp } from '../app.ts'
import { loadConfig } from '../config.ts'
import { connectDb, type Db } from '../db.ts'
import { migrate } from '../migrate.ts'
import { seedTestAccounts, TEST_ACCOUNTS } from '../seed.ts'
import type { PushPayload } from './payload.ts'
import type { PushTarget, PushTransport, SendOptions, SendResult } from './transport.ts'

export const ORIGIN = 'http://localhost:5173'
export const [ADMIN, STUDENT] = TEST_ACCOUNTS as [(typeof TEST_ACCOUNTS)[0], (typeof TEST_ACCOUNTS)[0]]
export const vapidKeys = generateVAPIDKeys()

/** A push service that records what it was asked to send and answers as told. */
export class FakeTransport implements PushTransport {
  sent: Array<{ target: PushTarget; payload: PushPayload; options: SendOptions }> = []
  answer: (target: PushTarget, n: number) => SendResult = () => ({ outcome: 'accepted', status: 201 })
  async send(target: PushTarget, payload: PushPayload, options: SendOptions): Promise<SendResult> {
    this.sent.push({ target, payload, options })
    return this.answer(target, this.sent.length)
  }
}

export interface Rig {
  db: Db
  server: Server
  base: string
  transport: FakeTransport
  config: ReturnType<typeof loadConfig>
  close: () => Promise<void>
}

export async function startRig(env: Record<string, string | undefined> = {}): Promise<Rig> {
  const config = loadConfig({
    NODE_ENV: 'test',
    SCRYPT_N: String(2 ** 12),
    APP_ORIGIN: ORIGIN,
    NOTIFICATIONS_ENABLED: 'true',
    PUSH_DISPATCH_ENABLED: 'true',
    VAPID_PUBLIC_KEY: vapidKeys.publicKey,
    VAPID_PRIVATE_KEY: vapidKeys.privateKey,
    VAPID_SUBJECT: 'mailto:ops@example.test',
    CRON_SECRET: 'c'.repeat(40),
    ...env,
  })
  const db = await connectDb('memory://')
  await migrate(db)
  await seedTestAccounts(db, { N: config.SCRYPT_N, r: 8, p: 1 })
  const transport = new FakeTransport()
  const server = createApp(db, config, { info: () => {}, error: () => {} }, { loginPerIp: 1000, loginPerEmail: 50, signupPerIp: 1000 }, null, undefined, transport).listen(0)
  await new Promise((r) => server.once('listening', r))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`
  return {
    db,
    server,
    base,
    transport,
    config,
    close: async () => {
      await new Promise((r) => server.close(r))
      await db.close()
    },
  }
}

/** A tiny cookie-keeping client, like a browser tab. */
export function client(base: string) {
  let cookie = ''
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { origin: ORIGIN, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const set = res.headers.get('set-cookie')
    if (set) cookie = set.split(';')[0]!.endsWith('=') ? '' : set.split(';')[0]!
    const text = await res.text()
    return { status: res.status, headers: res.headers, json: text ? JSON.parse(text) : null }
  }
  return { call, userId: '' }
}

export async function signedIn(base: string, account: { email: string; password: string }) {
  const c = client(base)
  const res = await c.call('POST', '/auth/login', { email: account.email, password: account.password })
  if (res.status !== 200) throw new Error(`login failed: ${res.status}`)
  c.userId = res.json.user.id as string
  return c
}

let counter = 0
/** A valid-looking subscription for a push service address. */
export function subscription(host = 'fcm.googleapis.com') {
  counter++
  return {
    endpoint: `https://${host}/fcm/send/device-${counter}-${'x'.repeat(20)}`,
    expirationTime: null,
    keys: { p256dh: `BP${'a'.repeat(60)}${counter}`, auth: `${'b'.repeat(20)}${String(counter).padStart(2, '0')}` },
  }
}
