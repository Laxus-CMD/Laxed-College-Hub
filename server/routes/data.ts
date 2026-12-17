import express, { Router } from 'express'
import { FEATURES, loadQuery, MAX_SYNC_SEQUENCE, saveBody } from '../dataSchema.ts'
import type { Db } from '../db.ts'
import { HttpError, parse, requireAuth } from '../http.ts'
import { RateLimiter } from '../rateLimit.ts'
import { currentRevision, loadData, saveData } from '../studentData.ts'

export interface DataLimits {
  /** Saves per student per minute. The app waits between saves, so this is many open tabs. */
  savesPerMinute: number
  loadsPerMinute: number
}

export const DEFAULT_DATA_LIMITS: DataLimits = { savesPerMinute: 120, loadsPerMinute: 120 }

/** The signed-in student's own data. Nobody else's is reachable: whose data it is only ever comes from the session. */
export function dataRoutes(
  db: Db,
  limits: DataLimits = DEFAULT_DATA_LIMITS,
  /** Reminders after a save. Only given when notifications are on: who is eligible (a pilot), whether the tables exist yet, and how to plan again. */
  reminders?: { replan: (userId: string) => Promise<void>; eligible: (email: string) => boolean; ready: () => Promise<boolean> },
): Router {
  const router = Router()
  const saves = new RateLimiter(db, 'data-save', limits.savesPerMinute, 60)
  const loads = new RateLimiter(db, 'data-load', limits.loadsPerMinute, 60)

  const limit = async (limiter: RateLimiter, userId: string) => {
    const wait = await limiter.hit(userId)
    if (wait) throw new HttpError(429, 'Saving too often. Trying again shortly.', { retryAfter: wait })
  }

  router.use(requireAuth)

  /** Everything. With ?since=N, only when the account has changed since revision N. */
  router.get('/', async (req, res) => {
    const userId = req.user!.id
    await limit(loads, userId)
    const { since } = parse(loadQuery, req.query)
    if (since !== undefined && since === (await currentRevision(db, userId))) {
      res.json({ accountId: userId, revision: since, data: null, features: FEATURES })
      return
    }
    const data = await loadData(db, userId)
    res.json({ accountId: userId, revision: data.revision, data, features: FEATURES })
  })

  // The big body limit comes after the sign-in and rate checks, so strangers cannot use it.
  router.post(
    '/sync',
    async (req, _res, next) => {
      await limit(saves, req.user!.id)
      next()
    },
    express.json({ limit: '4mb' }),
    async (req, res) => {
      const body = parse(saveBody, req.body)
      if (body.accountId !== req.user!.id) throw new HttpError(409, 'You are signed in to another account in this browser.')
      // Reminders follow the active term, so activating one changes them even when no task or class does.
      // Other changes to a term (its calendar view, its grade scale) leave them alone.
      const activates = body.profile?.workspace !== undefined && body.profile.workspace.active !== body.workspaceBase?.active
      const changesSchedule = activates || [body.upsert.courses, body.upsert.sessions, body.upsert.tasks, body.remove.courses, body.remove.sessions, body.remove.tasks].some((l) => l.length > 0)
      // Only for students who may have notifications, and only once the tables exist: an ordinary save never depends on them.
      const plan = reminders !== undefined && changesSchedule && reminders.eligible(req.user!.email) && (await reminders.ready().catch(() => false))
      const header = req.get('X-Sync-Sequence')
      const sequence = header === undefined ? undefined : /^\d{1,15}$/.test(header) && Number(header) <= MAX_SYNC_SEQUENCE ? Number(header) : 0
      if (sequence !== undefined && sequence < 1) throw new HttpError(400, 'Invalid sync sequence.')
      const result = await saveData(db, req.user!.id, body, sequence, undefined, { markReminders: plan })
      // Awaited, because a serverless function can be frozen once it has answered. A failure here never fails the save:
      // the student is already marked as needing a re-plan, and the next dispatcher run does it.
      if (plan) await reminders!.replan(req.user!.id).catch(() => {})
      res.json(result)
    },
  )

  return router
}
