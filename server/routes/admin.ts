import { Router } from 'express'
import { z } from 'zod'
import { loadControls, setControl } from '../notify/controls.ts'
import { CATEGORIES } from '../notify/payload.ts'
import { notificationStats } from '../notify/stats.ts'
import type { Db } from '../db.ts'
import { HttpError, requireRole } from '../http.ts'
import { deleteUserSessions } from '../sessions.ts'
import { audit, findUserById, publicUser, ROLE_IDS, SIGN_IN_COLUMNS, type UserRow } from '../users.ts'
import { fieldErrors, listUsersQuery, updateUserBody, userId } from '../validation.ts'

/** Everything here is admin-only. */
export function adminRoutes(db: Db, notifications = false): Router {
  const router = Router()
  router.use(requireRole('admin'))

  /** Notification operations: numbers, and the switches. Only where notifications are switched on. */
  router.get('/notifications', async (_req, res) => {
    if (!notifications) throw new HttpError(404, 'Not found.')
    res.json(await notificationStats(db))
  })

  const controlsBody = z.strictObject({ paused: z.boolean().optional(), disabledCategories: z.array(z.enum(CATEGORIES)).max(CATEGORIES.length).optional() })
  router.put('/notifications/controls', async (req, res) => {
    if (!notifications) throw new HttpError(404, 'Not found.')
    const b = controlsBody.safeParse(req.body ?? {})
    if (!b.success) throw new HttpError(400, 'Check the highlighted fields.', { fields: fieldErrors(b.error) })
    if (b.data.paused !== undefined) await setControl(db, 'paused', b.data.paused)
    if (b.data.disabledCategories !== undefined) await setControl(db, 'disabled_categories', [...new Set(b.data.disabledCategories)])
    await audit(db, { action: 'notify.controls', actorId: req.user!.id, detail: { paused: b.data.paused, disabledCategories: b.data.disabledCategories }, ip: req.ip })
    res.json(await loadControls(db))
  })

  router.get('/users', async (req, res) => {
    const parsed = listUsersQuery.safeParse(req.query)
    if (!parsed.success) throw new HttpError(400, 'Bad query.', { fields: fieldErrors(parsed.error) })
    const { q, limit, offset } = parsed.data
    // Escape LIKE wildcards so a search for "_" or "%" matches literally.
    const pattern = q ? `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null
    const { rows } = await db.query<UserRow & { total: number }>(
      `SELECT u.id, u.email, u.name, r.name AS role, u.is_active, u.last_login_at, u.created_at, ${SIGN_IN_COLUMNS},
              count(*) OVER ()::int AS total
         FROM users u JOIN roles r ON r.id = u.role_id
        WHERE $1::text IS NULL OR u.email ILIKE $1 OR u.name ILIKE $1
        ORDER BY u.created_at DESC
        LIMIT $2 OFFSET $3`,
      [pattern, limit, offset],
    )
    res.json({ users: rows.map(publicUser), total: rows[0]?.total ?? 0 })
  })

  router.patch('/users/:id', async (req, res) => {
    const id = userId.safeParse(req.params.id)
    if (!id.success) throw new HttpError(404, 'Unknown user.')
    const body = updateUserBody.safeParse(req.body ?? {})
    if (!body.success) throw new HttpError(400, 'Check the highlighted fields.', { fields: fieldErrors(body.error) })

    const target = await findUserById(db, id.data)
    if (!target) throw new HttpError(404, 'Unknown user.')

    const demoting = body.data.role === 'user' || body.data.isActive === false
    if (demoting && target.id === req.user!.id) {
      throw new HttpError(400, 'You cannot remove your own admin access. Ask another admin.')
    }
    if (demoting && target.role === 'admin') {
      const { rows } = await db.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM users WHERE role_id = $1 AND is_active AND id <> $2',
        [ROLE_IDS.admin, target.id],
      )
      if ((rows[0]?.n ?? 0) === 0) throw new HttpError(400, 'There must be at least one active admin.')
    }

    await db.query(
      `UPDATE users SET role_id = COALESCE($2, role_id), is_active = COALESCE($3, is_active), updated_at = now()
        WHERE id = $1`,
      [target.id, body.data.role ? ROLE_IDS[body.data.role] : null, body.data.isActive ?? null],
    )
    // A role or status change takes effect at once: their open sessions end.
    await deleteUserSessions(db, target.id)
    await audit(db, { action: 'admin.user_updated', actorId: req.user!.id, targetId: target.id, detail: body.data, ip: req.ip })
    res.json({ user: publicUser((await findUserById(db, target.id))!) })
  })

  router.get('/audit', async (_req, res) => {
    const { rows } = await db.query(
      `SELECT a.id::text, a.action, a.detail, a.ip, a.created_at AS "createdAt",
              actor.email AS "actorEmail", target.email AS "targetEmail"
         FROM audit_log a
         LEFT JOIN users actor ON actor.id = a.actor_id
         LEFT JOIN users target ON target.id = a.target_id
        ORDER BY a.created_at DESC
        LIMIT 100`,
    )
    res.json({ events: rows })
  })

  return router
}
