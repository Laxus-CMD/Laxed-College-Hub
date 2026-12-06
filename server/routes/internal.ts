import { createHash, timingSafeEqual } from 'node:crypto'
import { Router } from 'express'
import type { Config } from '../config.ts'
import type { Db } from '../db.ts'
import { HttpError } from '../http.ts'
import { cleanUpNotifications, runDispatch } from '../notify/dispatch.ts'
import { notifyEnv } from '../notify/env.ts'
import type { PushTransport } from '../notify/transport.ts'
import { RateLimiter } from '../rateLimit.ts'
import { cleanUp } from '../maintenance.ts'

const sha = (s: string) => createHash('sha256').update(s).digest()

/**
 * For the scheduler, not for people. It carries no cookie and no session: the only way in is the shared secret
 * in the Authorization header. With no secret configured the route does not exist.
 */
export function internalRoutes(db: Db, config: Config, transport: PushTransport | null): Router {
  const router = Router()
  const env = notifyEnv(config)
  const failures = new RateLimiter(db, 'internal-auth', 20, 60)

  router.post('/dispatch', async (req, res) => {
    const secret = config.CRON_SECRET
    if (!secret || !env.enabled) throw new HttpError(404, 'Not found.')
    const header = req.headers.authorization ?? ''
    const given = header.startsWith('Bearer ') ? header.slice(7) : ''
    // Both sides are hashed first, so the comparison has the same length whatever was sent.
    if (!timingSafeEqual(sha(given), sha(secret))) {
      const wait = await failures.hit(req.ip ?? '')
      throw new HttpError(wait ? 429 : 401, 'Not allowed.', wait ? { retryAfter: wait } : {})
    }
    const began = Date.now()
    const summary = await runDispatch(db, transport, { pilot: env.pilot })
    // Housekeeping rides along, since nothing else runs on a timer here. Only if there is time left in the function.
    if (Date.now() - began < 18_000) {
      await cleanUp(db, config.SESSION_IDLE_HOURS).catch(() => {})
      await cleanUpNotifications(db).catch(() => {})
    }
    res.json({ ok: true, ...summary })
  })

  return router
}
