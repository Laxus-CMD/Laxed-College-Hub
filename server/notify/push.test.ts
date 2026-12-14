// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ADMIN, client, STUDENT, signedIn, startRig, subscription, vapidKeys, type Rig } from './testkit.ts'

let rig: Rig
beforeAll(async () => {
  rig = await startRig()
})
afterAll(() => rig.close())

const put = (c: ReturnType<typeof client>, sub: ReturnType<typeof subscription>, seq: number, extra: object = {}) =>
  c.call('PUT', '/notifications/subscription', { subscription: sub, installationId: 'install-0001', platform: 'desktop', seq, forAccount: c.userId, intent: 'enroll', ...extra })
const del = (c: ReturnType<typeof client>, endpoint: string, seq: number) => c.call('DELETE', '/notifications/subscription', { endpoint, seq })
const devices = async (c: ReturnType<typeof client>) => (await c.call('GET', '/notifications/devices')).json.devices as Array<{ id: string; label: string | null }>

describe('availability', () => {
  it('needs a signed-in account', async () => {
    expect((await client(rig.base).call('GET', '/notifications/config')).status).toBe(401)
  })

  it('is invisible when notifications are off', async () => {
    const off = await startRig({ NOTIFICATIONS_ENABLED: 'false' })
    const c = await signedIn(off.base, STUDENT)
    expect((await put(c, subscription(), 1)).status).toBe(404)
    const cfg = await c.call('GET', '/notifications/config')
    expect(cfg.json).toMatchObject({ enabled: false, publicKey: null, optedIn: false })
    await off.close()
  })

  it('shows only the public key, never the private one', async () => {
    const c = await signedIn(rig.base, STUDENT)
    const cfg = await c.call('GET', '/notifications/config')
    expect(cfg.json.publicKey).toBe(vapidKeys.publicKey)
    expect(JSON.stringify(cfg.json)).not.toContain(vapidKeys.privateKey)
  })

  it('does not send from a preview that has not been set up for it', async () => {
    const preview = await startRig({ VERCEL_ENV: 'preview' })
    const c = await signedIn(preview.base, STUDENT)
    expect((await c.call('GET', '/notifications/config')).json).toMatchObject({ enabled: false, deliveryOn: false })
    await preview.close()
    const ok = await startRig({ VERCEL_ENV: 'preview', NOTIFY_ALLOW_NON_PRODUCTION: 'true' })
    expect((await (await signedIn(ok.base, STUDENT)).call('GET', '/notifications/config')).json.deliveryOn).toBe(true)
    await ok.close()
  }, 30_000)
})

describe('registering a device', () => {
  it('is idempotent and opts the account in', async () => {
    const c = await signedIn(rig.base, STUDENT)
    const sub = subscription()
    expect((await c.call('GET', '/notifications/config')).json.optedIn).toBe(false)
    const first = await put(c, sub, 100)
    const again = await put(c, sub, 101)
    expect(first.status).toBe(200)
    expect(again.json.id).toBe(first.json.id)
    expect(await devices(c)).toHaveLength(1)
    expect((await c.call('GET', '/notifications/config')).json.optedIn).toBe(true)
    await del(c, sub.endpoint, 200)
  })

  it('refuses addresses that are not push services, and bad bodies', async () => {
    const c = await signedIn(rig.base, STUDENT)
    for (const endpoint of ['https://evil.example/x', 'https://169.254.169.254/x', 'http://fcm.googleapis.com/x']) {
      expect((await put(c, { ...subscription(), endpoint }, 1)).status).toBe(400)
    }
    expect((await put(c, subscription(), 1, { extra: 1 })).status).toBe(400)
    expect((await put(c, { ...subscription(), keys: { p256dh: 'short', auth: 'x' } }, 1)).status).toBe(400)
    expect((await c.call('PUT', '/notifications/subscription', 'nope' as never)).status).toBeGreaterThanOrEqual(400)
  })

  it('keeps an account to ten devices', async () => {
    const c = await signedIn(rig.base, ADMIN)
    const subs = Array.from({ length: 10 }, () => subscription())
    for (const [i, s] of subs.entries()) expect((await put(c, s, 1000 + i)).status).toBe(200)
    expect((await put(c, subscription(), 2000)).status).toBe(409)
    // Registering one it already has is still fine.
    expect((await put(c, subs[0]!, 3000)).status).toBe(200)
    for (const [i, s] of subs.entries()) await del(c, s.endpoint, 4000 + i)
  })
})

describe('account isolation', () => {
  it("one account cannot see, rename or remove another's device", async () => {
    const a = await signedIn(rig.base, STUDENT)
    const b = await signedIn(rig.base, ADMIN)
    const sub = subscription()
    await put(a, sub, 10, { label: 'A phone' })
    const [mine] = await devices(a)
    expect(await devices(b)).toEqual([])
    expect((await b.call('PATCH', `/notifications/devices/${mine!.id}`, { label: 'stolen' })).status).toBe(404)
    await b.call('DELETE', `/notifications/devices/${mine!.id}`, {})
    await del(b, sub.endpoint, 99999)
    expect(await devices(a)).toEqual([expect.objectContaining({ id: mine!.id, label: 'A phone' })])
    await del(a, sub.endpoint, 100000)
  })

  it('a device handed to another account moves, and starts with no label or history', async () => {
    const a = await signedIn(rig.base, STUDENT)
    const b = await signedIn(rig.base, ADMIN)
    const sub = subscription()
    await put(a, sub, 10, { label: "A's phone" })
    await put(b, sub, 20)
    expect(await devices(a)).toEqual([])
    expect(await devices(b)).toEqual([expect.objectContaining({ label: null })])
    await del(b, sub.endpoint, 30)
  })

  it('a late registration cannot bring back a removed device', async () => {
    const c = await signedIn(rig.base, STUDENT)
    const sub = subscription()
    await put(c, sub, 100)
    await del(c, sub.endpoint, 200)
    expect((await put(c, sub, 150)).json.stale).toBe(true) // sent before the removal, arrived after
    expect(await devices(c)).toEqual([])
    expect((await put(c, sub, 300)).json.id).toBeTruthy() // a real new subscription
    expect(await devices(c)).toHaveLength(1)
    await del(c, sub.endpoint, 400)
  })

  it('a removal that arrives before its registration still wins', async () => {
    const c = await signedIn(rig.base, STUDENT)
    const sub = subscription()
    await del(c, sub.endpoint, 200)
    expect((await put(c, sub, 100)).json.stale).toBe(true)
    expect(await devices(c)).toEqual([])
  })

  it('removing keeps no keys', async () => {
    const c = await signedIn(rig.base, STUDENT)
    const sub = subscription()
    await put(c, sub, 1)
    await del(c, sub.endpoint, 2)
    const { rows } = await rig.db.query<{ p256dh: string; auth: string; endpoint: string }>("SELECT p256dh, auth, endpoint FROM push_subscriptions WHERE revoked_at IS NOT NULL")
    expect(rows.length).toBeGreaterThan(0)
    for (const r of rows) expect(r).toEqual({ p256dh: null, auth: null, endpoint: null })
  })

  it("deleting an account deletes its devices and settings", async () => {
    const c = await signedIn(rig.base, ADMIN)
    await put(c, subscription(), 5)
    const { rows } = await rig.db.query<{ id: string }>("SELECT id FROM users WHERE email = $1", [ADMIN.email])
    const before = await rig.db.query('SELECT 1 FROM push_subscriptions WHERE user_id = $1', [rows[0]!.id])
    expect(before.rows.length).toBeGreaterThan(0)
    // A copy of the account row would be needed to keep the seeded admin, so check the cascade on a throwaway user.
    const t = await rig.db.query<{ id: string }>("INSERT INTO users (email, name, password_hash) VALUES ('gone@collegehub.test', 'Gone', 'x') RETURNING id")
    await rig.db.query("INSERT INTO push_subscriptions (user_id, installation_id, endpoint, endpoint_hash, p256dh, auth) VALUES ($1, 'install-0002', 'https://fcm.googleapis.com/x', 'h-gone', 'p', 'a')", [t.rows[0]!.id])
    await rig.db.query("INSERT INTO notification_settings (user_id, settings) VALUES ($1, '{}')", [t.rows[0]!.id])
    await rig.db.query('DELETE FROM users WHERE id = $1', [t.rows[0]!.id])
    expect((await rig.db.query('SELECT 1 FROM push_subscriptions WHERE user_id = $1', [t.rows[0]!.id])).rows).toEqual([])
    expect((await rig.db.query('SELECT 1 FROM notification_settings WHERE user_id = $1', [t.rows[0]!.id])).rows).toEqual([])
    const all = await devices(c)
    for (const d of all) await c.call('DELETE', `/notifications/devices/${d.id}`, {})
  })
})

describe('test notification', () => {
  it('goes only to the caller, says "accepted" and marks gone devices', async () => {
    const a = await signedIn(rig.base, STUDENT)
    const b = await signedIn(rig.base, ADMIN)
    const mine = subscription()
    const gone = subscription()
    const theirs = subscription()
    await put(a, mine, 1)
    await put(a, gone, 2)
    await put(b, theirs, 3)
    rig.transport.sent = []
    rig.transport.answer = (t) => (t.endpoint === gone.endpoint ? { outcome: 'gone', status: 410 } : { outcome: 'accepted', status: 201 })
    const res = await a.call('POST', '/notifications/test')
    expect(res.json).toEqual({ devices: 2, accepted: 1 })
    expect(rig.transport.sent.map((s) => s.target.endpoint).sort()).toEqual([mine.endpoint, gone.endpoint].sort())
    expect(rig.transport.sent.every((s) => s.payload.t === rig.transport.sent[0]!.payload.t)).toBe(true)
    const left = await devices(a)
    expect(left, JSON.stringify(left)).toHaveLength(1)
    const bd = await devices(b)
    expect(bd, JSON.stringify(bd)).toHaveLength(1)
    rig.transport.answer = () => ({ outcome: 'accepted', status: 201 })
    await del(a, mine.endpoint, 10)
    await del(b, theirs.endpoint, 10)
  })

  it('is limited, and says so', async () => {
    const c = await signedIn(rig.base, ADMIN)
    const statuses: number[] = []
    for (let i = 0; i < 7; i++) statuses.push((await c.call('POST', '/notifications/test')).status)
    expect(statuses.slice(-1)[0]).toBe(429)
  })

  it('cannot send while delivery is off', async () => {
    const off = await startRig({ PUSH_DISPATCH_ENABLED: 'false' })
    const c = await signedIn(off.base, STUDENT)
    expect((await c.call('POST', '/notifications/test')).status).toBe(503)
    expect(off.transport.sent).toHaveLength(0)
    await off.close()
  })
})

describe('signing out', () => {
  const cookieOf = async (account: { email: string; password: string }) => signedIn(rig.base, account)

  it('removes the browser that says so, and only that one', async () => {
    const c = await cookieOf(STUDENT)
    const here = subscription()
    const other = subscription()
    await put(c, here, 1)
    await put(c, other, 2)
    expect((await c.call('POST', '/auth/logout', { endpoint: here.endpoint, seq: 50 })).status).toBe(204)
    const again = await cookieOf(STUDENT)
    const left = await devices(again)
    expect(left).toHaveLength(1)
    await del(again, other.endpoint, 100)
  })

  it('signing out everywhere removes every device of the account, and not other accounts', async () => {
    const a = await cookieOf(STUDENT)
    const b = await cookieOf(ADMIN)
    await put(a, subscription(), 1)
    await put(a, subscription(), 2)
    await put(b, subscription(), 3)
    expect((await a.call('POST', '/auth/logout-all', {})).status).toBe(204)
    expect(await devices(await cookieOf(STUDENT))).toEqual([])
    expect(await devices(b)).toHaveLength(1)
    for (const d of await devices(b)) await b.call('DELETE', `/notifications/devices/${d.id}`, {})
  })

  it('a password change removes devices too, because other sessions are ended', async () => {
    const a = await cookieOf(STUDENT)
    await put(a, subscription(), 1)
    const res = await a.call('POST', '/auth/password', { currentPassword: STUDENT.password, newPassword: `${STUDENT.password}-new` })
    expect(res.status).toBe(204)
    expect(await devices(a)).toEqual([])
    // Put the password back for any later test.
    expect((await a.call('POST', '/auth/password', { currentPassword: `${STUDENT.password}-new`, newPassword: STUDENT.password })).status).toBe(204)
  })

  it('a disabled account is never sent to, and a long-idle device is left alone', async () => {
    const c = await cookieOf(STUDENT)
    const sub = subscription()
    await put(c, sub, 1)
    const { activeSubscriptions } = await import('./subscriptions.ts')
    const id = (await rig.db.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [STUDENT.email])).rows[0]!.id
    expect(await activeSubscriptions(rig.db, id)).toHaveLength(1)
    await rig.db.query("UPDATE push_subscriptions SET last_reconciled_at = now() - interval '31 days' WHERE user_id = $1", [id])
    expect(await activeSubscriptions(rig.db, id)).toHaveLength(0)
    await rig.db.query("UPDATE push_subscriptions SET last_reconciled_at = now() WHERE user_id = $1", [id])
    await rig.db.query('UPDATE users SET is_active = false WHERE id = $1', [id])
    expect(await activeSubscriptions(rig.db, id)).toHaveLength(0)
    await rig.db.query('UPDATE users SET is_active = true WHERE id = $1', [id])
    await del(c, sub.endpoint, 10)
  })

  it('a move to another account is written to the log without the address', async () => {
    const a = await cookieOf(STUDENT)
    const b = await cookieOf(ADMIN)
    const sub = subscription()
    await put(a, sub, 1)
    await put(b, sub, 2)
    const { rows } = await rig.db.query<{ detail: unknown }>("SELECT detail FROM audit_log WHERE action = 'push.rebound'")
    expect(rows.length).toBeGreaterThan(0)
    expect(JSON.stringify(rows)).not.toContain('fcm.googleapis.com')
    await del(b, sub.endpoint, 3)
  })
})
