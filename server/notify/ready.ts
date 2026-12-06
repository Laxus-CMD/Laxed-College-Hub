import type { Queryable } from '../db.ts'

let ready = false

/** For tests only. */
export function resetNotificationTablesReady(): void {
  ready = false
}

/**
 * Are the notification tables there yet? A preview can run new code before its database is migrated, and the optional
 * notification work must never make an ordinary save fail. Once true it stays true.
 */
export async function notificationTablesReady(db: Queryable): Promise<boolean> {
  if (ready) return true
  try {
    const { rows } = await db.query<{ t: string | null }>("SELECT to_regclass('public.notification_state')::text AS t")
    ready = rows[0]?.t != null
  } catch {
    /* not ready */
  }
  return ready
}
