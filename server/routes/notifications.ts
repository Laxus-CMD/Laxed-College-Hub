import { Router, type Request } from 'express'
import { z } from 'zod'
import type { Config } from '../config.ts'
import type { Db } from '../db.ts'
import { HttpError, parse, requireAuth } from '../http.ts'
import { notifyEnv } from '../notify/env.ts'
import { checkEndpoint } from '../notify/endpoint.ts'
import { accountTag, buildPayload } from '../notify/payload.ts'
import { loadControls } from '../notify/controls.ts'
import { applyPatch, DEFAULT_SETTINGS, ensureSettings, loadSettings, saveSettings, settingsPatch } from '../notify/settings.ts'
import {
  activeSubscriptions,
  listDevices,
  markDelivered,
  markGone,
  registerSubscription,
  renameDevice,
  revokeById,
  revokeByEndpoint,
} from '../notify/subscriptions.ts'
import type { PushTransport } from '../notify/transport.ts'
import { dismiss, listInbox, markRead } from '../notify/inbox.ts'
import { cancelTimer, setTimer } from '../notify/timers.ts'
import { RateLimiter } from '../rateLimit.ts'
import { audit } from '../users.ts'

export interface NotificationLimits {
  /** Subscription and settings changes per account per minute. */
  changesPerMinute: number
  /** Test notifications per account per hour. */
  testsPerHour: number
}
export const DEFAULT_NOTIFICATION_LIMITS: NotificationLimits = { changesPerMinute: 30, testsPerHour: 3 }

const base64url = z.string().regex(/^[A-Za-z0-9_-]{16,128}$/, 'Not a valid key.')
const seq = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)

const subscribeBody = z.strictObject({
  subscription: z.strictObject({
    endpoint: z.string().refine((e) => checkEndpoint(e) !== null, 'Not a push service address.'),
    expirationTime: z.number().int().nullable().optional(),
    keys: z.strictObject({ p256dh: base64url, auth: base64url }),
  }),
  installationId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  label: z.string().trim().min(1).max(60).optional(),
  platform: z.enum(['ios', 'android', 'desktop', 'other']),
  seq,
  /** Who the browser believes is signed in. The cookie decides who is, and a request for someone else is refused. */
  forAccount: z.uuid(),
  intent: z.enum(['enroll', 'refresh', 'rotate']),
  replaces: z.string().min(1).max(2048).optional(),
})
const unsubscribeBody = z.strictObject({ endpoint: z.string().min(1).max(2048), seq })
const deviceParams = z.strictObject({ id: z.uuid() })
const timerParams = z.strictObject({ timerId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/) })
const timerBody = z.strictObject({ phase: z.enum(['focus', 'break']), remainingMs: z.number().int().min(0).max(24 * 3600_000), seq, installationId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).optional() })
const timerCancelBody = z.strictObject({ seq })
const inboxQuery = z.object({ before: z.iso.datetime().optional(), beforeId: z.uuid().optional() }).refine((q) => (q.before === undefined) === (q.beforeId === undefined), 'Send before and beforeId together.')
const inboxIds = z.strictObject({ ids: z.array(z.uuid()).min(1).max(100).optional(), all: z.literal(true).optional() }).refine((b) => (b.ids === undefined) !== (b.all === undefined), 'Send ids or all.')
const renameBody = z.strictObject({ label: z.string().trim().min(1).max(60).nullable() })

/** Everything about notifications for the signed-in account. Whose account it is only ever comes from the session. */
export function notificationRoutes(
  db: Db,
  config: Config,
  transport: PushTransport | null,
  limits: NotificationLimits = DEFAULT_NOTIFICATION_LIMITS,
  /** Called after an account's settings or devices change, to re-plan its reminders. Never allowed to fail a request. */
  replan: (userId: string) => Promise<void> = async () => {},
): Router {
  const router = Router()
  const env = notifyEnv(config)
  const changes = new RateLimiter(db, 'notify-change', limits.changesPerMinute, 60)
  const tests = new RateLimiter(db, 'notify-test', limits.testsPerHour, 3600)
  const reads = new RateLimiter(db, 'notify-read', 120, 60)
  const timersLimit = new RateLimiter(db, 'notify-timer', 60, 60)

  const hit = async (limiter: RateLimiter, userId: string) => {
    const wait = await limiter.hit(userId)
    if (wait) throw new HttpError(429, 'Too many requests. Try again shortly.', { retryAfter: wait })
  }
  /** Off for everyone, or for anyone outside a pilot group, looks the same: there is nothing here. */
  const available = (req: Request) => {
    if (!env.enabled || (env.pilot && !env.pilot.has(req.user!.email.toLowerCase()))) throw new HttpError(404, 'Notifications are not available.')
  }
  const safeReplan = (userId: string) => replan(userId).catch(() => {})

  router.use(requireAuth)

  router.get('/config', async (req, res) => {
    const allowed = env.enabled && (!env.pilot || env.pilot.has(req.user!.email.toLowerCase()))
    const settings = allowed ? await loadSettings(db, req.user!.id) : null
    res.json({
      enabled: allowed,
      // Only whether sending is on. Why it is off stays with the operator.
      deliveryOn: allowed && env.canSend,
      publicKey: allowed ? (env.vapid?.publicKey ?? null) : null,
      optedIn: settings !== null,
      settings: settings ?? DEFAULT_SETTINGS,
    })
  })

  router.put('/subscription', async (req, res) => {
    available(req)
    const userId = req.user!.id
    await hit(changes, userId)
    const b = parse(subscribeBody, req.body)
    // A request started for one account that arrives under another one's cookie (a sign-out or switch in between) is dropped.
    if (b.forAccount !== userId) throw new HttpError(409, 'You are signed in to another account in this browser.')
    const result = await registerSubscription(db, userId, {
      endpoint: b.subscription.endpoint,
      p256dh: b.subscription.keys.p256dh,
      auth: b.subscription.keys.auth,
      installationId: b.installationId,
      label: b.label,
      platform: b.platform,
      expiresAt: b.subscription.expirationTime ? new Date(b.subscription.expirationTime) : null,
      seq: b.seq,
      intent: b.intent,
      replaces: b.replaces,
    })
    // Not brought back by a refresh: the browser drops its side of it.
    if (result.status === 'removed') return void res.json({ ok: true, removed: true })
    if (result.status === 'too-many') throw new HttpError(409, 'This account has too many devices. Remove one first.')
    // The same answer whether or not the address was known before. Only the log records a move, and never the address.
    if (result.status === 'registered' && result.reboundFrom) await audit(db, { action: 'push.rebound', actorId: userId, targetId: result.reboundFrom, ip: req.ip })
    // A late request that a newer one already replaced: nothing to do, and the browser should not retry.
    if (result.status === 'stale') return void res.json({ ok: true, stale: true })
    // Turning notifications on for the first time is the opt-in: it creates the settings (defaults) that planning needs.
    await ensureSettings(db, userId)
    await safeReplan(userId)
    // The tag is how the browser's service worker tells a message for this account from one for someone else.
    res.json({ ok: true, id: result.id, tag: accountTag(userId) })
  })

  router.delete('/subscription', async (req, res) => {
    available(req)
    const userId = req.user!.id
    await hit(changes, userId)
    const b = parse(unsubscribeBody, req.body)
    await revokeByEndpoint(db, userId, b.endpoint, b.seq)
    res.json({ ok: true })
  })

  router.get('/devices', async (req, res) => {
    available(req)
    res.json({ devices: await listDevices(db, req.user!.id) })
  })

  router.patch('/devices/:id', async (req, res) => {
    available(req)
    await hit(changes, req.user!.id)
    const { id } = parse(deviceParams, req.params)
    const { label } = parse(renameBody, req.body)
    if (!(await renameDevice(db, req.user!.id, id, label))) throw new HttpError(404, 'That device was not found.')
    res.json({ ok: true })
  })

  router.delete('/devices/:id', async (req, res) => {
    available(req)
    await hit(changes, req.user!.id)
    const { id } = parse(deviceParams, req.params)
    // Removing a device that is already gone is fine.
    await revokeById(db, req.user!.id, id)
    res.json({ ok: true })
  })

  /** The in-app list. Works whether or not any device is subscribed. */
  router.get('/inbox', async (req, res) => {
    available(req)
    await hit(reads, req.user!.id)
    const q = parse(inboxQuery, req.query)
    res.json(await listInbox(db, req.user!.id, q.before && q.beforeId ? { createdAt: q.before, id: q.beforeId } : undefined))
  })

  router.post('/inbox/read', async (req, res) => {
    available(req)
    await hit(changes, req.user!.id)
    const b = parse(inboxIds, req.body)
    await markRead(db, req.user!.id, b.all ? 'all' : b.ids!)
    res.json({ ok: true })
  })

  router.post('/inbox/dismiss', async (req, res) => {
    available(req)
    await hit(changes, req.user!.id)
    const b = parse(inboxIds, req.body)
    await dismiss(db, req.user!.id, b.all ? 'all' : b.ids!)
    res.json({ ok: true })
  })

  router.get('/settings', async (req, res) => {
    available(req)
    res.json({ settings: (await loadSettings(db, req.user!.id)) ?? DEFAULT_SETTINGS })
  })

  router.patch('/settings', async (req, res) => {
    available(req)
    const userId = req.user!.id
    await hit(changes, userId)
    const patch = parse(settingsPatch, req.body)
    // Two tabs changing different things at once both stick: the read, the change and the write happen under one lock.
    const settings = await db.tx(async (t) => {
      await t.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`settings:${userId}`])
      const next = applyPatch((await loadSettings(t, userId)) ?? DEFAULT_SETTINGS, patch)
      await saveSettings(t, userId, next)
      return next
    })
    await safeReplan(userId)
    res.json({ settings })
  })

  /**
   * Pomodoro: one reminder for the end of a running timer, so it can arrive with the app closed. The app sends how much time
   * is left, and the server works out when. Pausing or resetting cancels it.
   */
  router.put('/timers/:timerId', async (req, res) => {
    available(req)
    const userId = req.user!.id
    await hit(timersLimit, userId)
    const { timerId } = parse(timerParams, req.params)
    const b = parse(timerBody, req.body)
    const result = await setTimer(db, userId, timerId, b.phase, b.remainingMs, b.seq, b.installationId ?? null)
    if (result === 'too-many') throw new HttpError(409, 'Too many timers are running.')
    res.json({ ok: true, result })
  })

  router.delete('/timers/:timerId', async (req, res) => {
    available(req)
    const userId = req.user!.id
    await hit(timersLimit, userId)
    const { timerId } = parse(timerParams, req.params)
    const b = parse(timerCancelBody, req.body)
    await cancelTimer(db, userId, timerId, b.seq)
    res.json({ ok: true })
  })

  /** Sends one test notification to the account's own devices, right now. */
  router.post('/test', async (req, res) => {
    available(req)
    const userId = req.user!.id
    await hit(tests, userId)
    if (!env.canSend || !transport) throw new HttpError(503, 'Notifications cannot be sent from this server yet.')
    // The operator's pause and holds apply here too. If they cannot be read, nothing is sent.
    const controls = await loadControls(db).catch(() => null)
    if (!controls || controls.paused || controls.disabledCategories.includes('system')) throw new HttpError(503, 'Notifications are paused right now.')
    const targets = await activeSubscriptions(db, userId)
    const payload = buildPayload({
      userId,
      dedupeKey: `test:${userId}:${Date.now()}`,
      category: 'system',
      title: 'College Hub',
      body: 'Notifications are working on this device.',
      route: 'notifications',
      expiresAt: new Date(Date.now() + 10 * 60_000),
    })
    // All devices at once, and never longer than the function can afford to wait.
    const results = await Promise.all(
      targets.map((t) =>
        Promise.race([
          transport.send(t, payload, { ttl: 600, urgency: 'normal', topic: payload.tag }),
          new Promise<{ outcome: 'retry'; status: number }>((resolve) => setTimeout(() => resolve({ outcome: 'retry', status: 0 }), 10_000).unref?.()),
        ]),
      ),
    )
    let accepted = 0
    for (const [k, r] of results.entries()) {
      if (r.outcome === 'accepted') {
        accepted++
        await markDelivered(db, targets[k]!)
      } else if (r.outcome === 'gone') await markGone(db, targets[k]!)
    }
    // "Accepted" means the browser's push service took it, not that a screen showed it.
    res.json({ devices: targets.length, accepted })
  })

  return router
}
