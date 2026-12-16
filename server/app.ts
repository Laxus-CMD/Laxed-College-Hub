import {notebookRoutes} from './routes/notebooks.ts'
import express from 'express'
import helmet from 'helmet'
import type { Config } from './config.ts'
import type { Db } from './db.ts'
import { googleVerifier, type GoogleVerifier } from './google.ts'
import { csrfGuard, errorHandler, HttpError, httpsOnly, loadSession } from './http.ts'
import { adminRoutes } from './routes/admin.ts'
import { authRoutes, DEFAULT_LIMITS, type AuthLimits } from './routes/auth.ts'
import { dataRoutes, type DataLimits } from './routes/data.ts'
import { internalRoutes } from './routes/internal.ts'
import { notificationRoutes } from './routes/notifications.ts'
import { materialize } from './notify/materialize.ts'
import { notificationTablesReady } from './notify/ready.ts'
import { notifyEnv } from './notify/env.ts'
import { webPushTransport, type PushTransport } from './notify/transport.ts'

export interface Logger {
  info(msg: string): void
  error(msg: string, err?: unknown): void
}

export const consoleLogger: Logger = {
  info: (msg) => console.log(`[api] ${msg}`),
  error: (msg, err) => console.error(`[api] ${msg}`, err),
}

/** The real push sender, but only where everything needed is set (see notify/env.ts). */
function defaultTransport(config: Config): PushTransport | null {
  const env = notifyEnv(config)
  return env.canSend && env.vapid ? webPushTransport(env.vapid) : null
}

export function createApp(
  db: Db,
  config: Config,
  log: Logger = consoleLogger,
  limits: AuthLimits = DEFAULT_LIMITS,
  google: GoogleVerifier | null = config.GOOGLE_CLIENT_ID ? googleVerifier(config.GOOGLE_CLIENT_ID) : null,
  dataLimits?: DataLimits,
  /** How pushes are sent. By default the real one, and only when sending is switched on. Tests pass a fake. */
  transport: PushTransport | null = defaultTransport(config),
) {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', config.TRUST_PROXY)

  // The API only returns JSON, so the strictest CSP applies. HSTS only over HTTPS.
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      strictTransportSecurity: config.isProduction ? { maxAge: 63_072_000, includeSubDomains: true, preload: false } : false,
    }),
  )
  app.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store')
    next()
  })
  app.use(httpsOnly(config))

  if (config.NODE_ENV !== 'test') {
    app.use((req, res, next) => {
      const start = performance.now()
      // Method, path and status only. Never bodies, cookies or query strings.
      res.on('finish', () => log.info(`${req.method} ${req.originalUrl.split('?')[0]} ${res.statusCode} ${Math.round(performance.now() - start)}ms`))
      next()
    })
  }

  app.get('/api/health', async (_req, res) => {
    try {
      await db.query('SELECT 1')
      res.json({ ok: true })
    } catch {
      res.status(503).json({ ok: false })
    }
  })

  // The scheduler's door: a shared secret and nothing else. No cookie, no session, so no CSRF to guard against.
  app.use('/api/internal', express.json({ limit: '1kb' }), internalRoutes(db, config, transport))
  app.use('/api', csrfGuard(config), loadSession(db, config))
  app.use('/api/notebooks',notebookRoutes(db))
  // Reads its own, bigger bodies.
  const notify = notifyEnv(config)
  app.use(
    '/api/data',
    dataRoutes(
      db,
      dataLimits,
      notify.enabled
        ? {
            replan: (userId) => materialize(db, userId, Date.now(), notify.pilot).then(() => {}),
            eligible: (email) => !notify.pilot || notify.pilot.has(email.toLowerCase()),
            ready: () => notificationTablesReady(db),
          }
        : undefined,
    ),
  )
  app.use('/api', express.json({ limit: '10kb' }))
  app.use('/api/auth', authRoutes(db, config, limits, google))
  app.use('/api/admin', adminRoutes(db, notifyEnv(config).enabled))
  app.use('/api/notifications', notificationRoutes(db, config, transport, undefined, (userId) => materialize(db, userId, Date.now(), notifyEnv(config).pilot).then(() => {})))
  app.use('/api', () => {
    throw new HttpError(404, 'Not found.')
  })

  app.use(errorHandler(log.error))
  return app
}
