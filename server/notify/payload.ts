import { createHash } from 'node:crypto'

/** The only places a notification may take the student to. The service worker maps these to the app's own address. */
export const ROUTES = ['overview', 'schedule', 'tasks', 'notifications'] as const
export type Route = (typeof ROUTES)[number]

export const CATEGORIES = ['class', 'assignment', 'task', 'overdue', 'pomodoro', 'briefing', 'weekly', 'system'] as const
export type Category = (typeof CATEGORIES)[number]

/** What the browser's push service carries, encrypted. Short, generic, and no ids a stranger could use. */
export interface PushPayload {
  v: 1
  /** Which account this was written for (see accountTag). */
  t: string
  /** Replaces an earlier notification with the same tag instead of stacking. */
  tag: string
  cat: Category
  title: string
  body: string
  route: Route
  /** Epoch seconds after which the notification is no longer useful. */
  exp: number
}

/** A short fingerprint of the account. The page keeps the signed-in one, so the worker can tell a message meant for someone else. */
export function accountTag(userId: string): string {
  return createHash('sha256').update(`college-hub:account:${userId}`).digest('base64url').slice(0, 16)
}

/** A stable, short, URL-safe name for a job. Used as the Web Push topic and the notification tag. */
export function shortTag(key: string): string {
  return createHash('sha256').update(key).digest('base64url').slice(0, 24)
}

const MAX_TITLE = 80
const MAX_BODY = 160
const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1)}…`)

export function buildPayload(p: { userId: string; dedupeKey: string; category: Category; title: string; body: string; route: Route; expiresAt: Date }): PushPayload {
  return {
    v: 1,
    t: accountTag(p.userId),
    tag: shortTag(p.dedupeKey),
    cat: p.category,
    title: clip(p.title, MAX_TITLE),
    body: clip(p.body, MAX_BODY),
    route: p.route,
    exp: Math.floor(p.expiresAt.getTime() / 1000),
  }
}
