import type { Queryable } from '../db.ts'
import { CATEGORIES, type Category } from './payload.ts'

export interface Controls {
  /** Holds every send. Reminders keep being planned and wait, or expire by their own deadline. */
  paused: boolean
  /** Categories that are held: their reminders stay queued and are not sent. */
  disabledCategories: Category[]
  lastRun: { at: string; [key: string]: unknown } | null
}

export async function loadControls(db: Queryable): Promise<Controls> {
  const { rows } = await db.query<{ key: string; value: unknown }>('SELECT key, value FROM notification_controls')
  const by = new Map(rows.map((r) => [r.key, r.value]))
  const disabled = by.get('disabled_categories')
  return {
    paused: by.get('paused') === true,
    disabledCategories: Array.isArray(disabled) ? disabled.filter((c): c is Category => (CATEGORIES as readonly string[]).includes(c as string)) : [],
    lastRun: (by.get('last_run') as Controls['lastRun'] | undefined) ?? null,
  }
}

export async function setControl(db: Queryable, key: 'paused' | 'disabled_categories' | 'last_run', value: unknown): Promise<void> {
  await db.query(
    `INSERT INTO notification_controls (key, value) VALUES ($1, $2::jsonb)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = now()`,
    [key, JSON.stringify(value)],
  )
}

export async function recordRun(db: Queryable, summary: object, now = Date.now()): Promise<void> {
  await setControl(db, 'last_run', { at: new Date(now).toISOString(), ...summary })
}
