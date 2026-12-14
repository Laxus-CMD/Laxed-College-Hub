import type { Queryable } from '../db.ts'

export interface InboxItem {
  id: string
  category: string
  title: string
  body: string
  route: string
  createdAt: string
  read: boolean
}

export const INBOX_PAGE = 30

/** The newest first, a page at a time. `before` is the last item the app already has: its time and id, because several can share a time. Dismissed items are not listed. */
export async function listInbox(db: Queryable, userId: string, before?: { createdAt: string; id: string }, limit = INBOX_PAGE): Promise<{ items: InboxItem[]; unread: number; more: boolean }> {
  const { rows } = await db.query<{ id: string; category: string; title: string; body: string; route: string; created_at: Date; read_at: Date | null }>(
    `SELECT id, category, title, body, route, created_at, read_at FROM notifications
     WHERE user_id = $1 AND dismissed_at IS NULL AND ($2::timestamptz IS NULL OR (created_at, id) < ($2::timestamptz, $4::uuid))
     ORDER BY created_at DESC, id DESC LIMIT $3`,
    [userId, before?.createdAt ?? null, limit + 1, before?.id ?? '00000000-0000-0000-0000-000000000000'],
  )
  const unread = await unreadCount(db, userId)
  return {
    items: rows.slice(0, limit).map((r) => ({ id: r.id, category: r.category, title: r.title, body: r.body, route: r.route, createdAt: r.created_at.toISOString(), read: r.read_at !== null })),
    unread,
    more: rows.length > limit,
  }
}

export async function unreadCount(db: Queryable, userId: string): Promise<number> {
  const { rows } = await db.query<{ n: string }>('SELECT count(*) AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL AND dismissed_at IS NULL', [userId])
  return Number(rows[0]!.n)
}

/** Marks some of the account's own items as read, or all of them. Items that belong to someone else are simply not found. */
export async function markRead(db: Queryable, userId: string, ids: string[] | 'all'): Promise<number> {
  const { rows } = await db.query(
    `UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL AND dismissed_at IS NULL AND ($2::boolean OR id = ANY($3::uuid[])) RETURNING id`,
    [userId, ids === 'all', ids === 'all' ? [] : ids],
  )
  return rows.length
}

export async function dismiss(db: Queryable, userId: string, ids: string[] | 'all'): Promise<number> {
  const { rows } = await db.query(
    `UPDATE notifications SET dismissed_at = now(), read_at = COALESCE(read_at, now()) WHERE user_id = $1 AND dismissed_at IS NULL AND ($2::boolean OR id = ANY($3::uuid[])) RETURNING id`,
    [userId, ids === 'all', ids === 'all' ? [] : ids],
  )
  return rows.length
}
