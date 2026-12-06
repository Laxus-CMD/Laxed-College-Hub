import type { Queryable } from '../db.ts'
import { loadControls } from './controls.ts'

/**
 * Numbers for the operator. They say what the server knows: planned, claimed, accepted by a push service, read in the app.
 * They do not say a notification was shown or opened on a device: that is not observable here, so it is reported as null,
 * never as a number.
 */
export async function notificationStats(db: Queryable, now = Date.now()) {
  const at = new Date(now).toISOString()
  const count = async (sql: string, params: unknown[] = []) => Object.fromEntries((await db.query<{ k: string; n: string }>(sql, params)).rows.map((r) => [r.k, Number(r.n)]))
  const jobs = await count('SELECT state AS k, count(*) AS n FROM notification_jobs GROUP BY state')
  const deliveries = await count("SELECT state AS k, count(*) AS n FROM notification_deliveries WHERE created_at > $1::timestamptz - interval '24 hours' GROUP BY state", [at])
  const one = async (sql: string, params: unknown[] = []) => Number((await db.query<{ n: string }>(sql, params)).rows[0]!.n)
  const overdue = await one("SELECT count(*) AS n FROM notification_jobs WHERE state IN ('pending', 'retry') AND run_at < $1::timestamptz - interval '15 minutes' AND expires_at > $1::timestamptz", [at])
  const oldest = (await db.query<{ age: string | null }>("SELECT extract(epoch FROM $1::timestamptz - min(run_at))::text AS age FROM notification_jobs WHERE state IN ('pending', 'retry') AND run_at < $1::timestamptz", [at])).rows[0]!.age
  return {
    controls: await loadControls(db),
    jobsByState: jobs,
    /** Waiting and more than 15 minutes late, not yet past their deadline. */
    lateWaiting: overdue,
    oldestWaitingSeconds: oldest === null ? null : Math.round(Number(oldest)),
    deliveriesLast24h: deliveries,
    devices: {
      active: await one('SELECT count(*) AS n FROM push_subscriptions WHERE revoked_at IS NULL'),
      removedMarkers: await one('SELECT count(*) AS n FROM push_subscriptions WHERE revoked_at IS NOT NULL'),
    },
    students: await one('SELECT count(*) AS n FROM notification_settings'),
    inbox: {
      total: await one('SELECT count(*) AS n FROM notifications'),
      readInApp: await one('SELECT count(*) AS n FROM notifications WHERE read_at IS NOT NULL'),
    },
    displayed: null,
    opened: null,
  }
}
