import { z } from 'zod'
import type { Queryable } from '../db.ts'
import { CATEGORIES } from './payload.ts'
import { isTimeZone } from './zoned.ts'

/** Used when an account has not picked a zone. Only a default: it is never assumed once the student chooses. */
export const DEFAULT_TIME_ZONE = 'Asia/Manila'

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 08:30.')
const hours = z.array(z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12), z.literal(24), z.literal(48)])).max(3)

const categories = z.strictObject(Object.fromEntries(CATEGORIES.map((c) => [c, z.boolean()])) as Record<(typeof CATEGORIES)[number], z.ZodBoolean>)

export const settingsSchema = z.strictObject({
  /** An IANA zone name, or null for the default. */
  timeZone: z.string().refine(isTimeZone, 'Pick a time zone from the list.').nullable(),
  categories,
  classLeadMinutes: z.union([z.literal(5), z.literal(15), z.literal(30), z.literal(60)]),
  assignmentLeadHours: hours,
  taskLeadHours: hours,
  briefingTime: clock,
  weeklyDay: z.number().int().min(0).max(6),
  weeklyTime: clock,
  quiet: z.strictObject({ enabled: z.boolean(), start: clock, end: clock }),
  /** "private" keeps the text generic (no course names, titles or rooms). */
  preview: z.enum(['private', 'detailed']),
})
export type NotificationSettings = z.infer<typeof settingsSchema>

export const DEFAULT_SETTINGS: NotificationSettings = {
  timeZone: null,
  categories: { class: true, assignment: true, task: true, overdue: false, pomodoro: true, briefing: false, weekly: false, system: true },
  classLeadMinutes: 15,
  assignmentLeadHours: [24],
  taskLeadHours: [24],
  briefingTime: '07:30',
  weeklyDay: 0,
  weeklyTime: '18:00',
  quiet: { enabled: false, start: '22:00', end: '07:00' },
  preview: 'private',
}

/** A saved value read back safely: anything missing or no longer valid falls back to the default. */
export function readSettings(stored: unknown): NotificationSettings {
  const merged = { ...DEFAULT_SETTINGS, ...(typeof stored === 'object' && stored ? stored : {}) }
  const parsed = settingsSchema.safeParse(merged)
  return parsed.success ? parsed.data : DEFAULT_SETTINGS
}

export const zoneOf = (s: NotificationSettings) => s.timeZone ?? DEFAULT_TIME_ZONE

/** The saved settings, or null when the student has never opted in (no row). */
export async function loadSettings(db: Queryable, userId: string): Promise<NotificationSettings | null> {
  const { rows } = await db.query<{ settings: unknown }>('SELECT settings FROM notification_settings WHERE user_id = $1', [userId])
  return rows[0] ? readSettings(rows[0].settings) : null
}

/** Creates the default settings if there are none. Never touches settings that exist. */
export async function ensureSettings(db: Queryable, userId: string): Promise<void> {
  await db.query('INSERT INTO notification_settings (user_id, settings) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING', [userId, JSON.stringify(DEFAULT_SETTINGS)])
}

export async function saveSettings(db: Queryable, userId: string, settings: NotificationSettings): Promise<void> {
  await db.query(
    `INSERT INTO notification_settings (user_id, settings) VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET settings = excluded.settings, updated_at = now()`,
    [userId, JSON.stringify(settings)],
  )
}

/** Minutes after midnight. */
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))

/** True when this local time of day (minutes after midnight) falls inside quiet hours. Handles a window that crosses midnight. */
export function inQuietHours(q: NotificationSettings['quiet'], minuteOfDay: number): boolean {
  if (!q.enabled) return false
  const start = minutes(q.start)
  const end = minutes(q.end)
  if (start === end) return false
  return start < end ? minuteOfDay >= start && minuteOfDay < end : minuteOfDay >= start || minuteOfDay < end
}

export const quietEndMinute = (q: NotificationSettings['quiet']) => minutes(q.end)

/**
 * A change to the settings. A field that is left out stays as it is, and `null` puts it back to the default,
 * so an older app or another device that does not know a field can never erase it.
 */
export const settingsPatch = z.strictObject({
  timeZone: settingsSchema.shape.timeZone.optional(),
  categories: categories.partial().optional(),
  classLeadMinutes: settingsSchema.shape.classLeadMinutes.nullable().optional(),
  assignmentLeadHours: hours.nullable().optional(),
  taskLeadHours: hours.nullable().optional(),
  briefingTime: clock.nullable().optional(),
  weeklyDay: settingsSchema.shape.weeklyDay.nullable().optional(),
  weeklyTime: clock.nullable().optional(),
  quiet: settingsSchema.shape.quiet.partial().nullable().optional(),
  preview: settingsSchema.shape.preview.nullable().optional(),
})
export type SettingsPatch = z.infer<typeof settingsPatch>

export function applyPatch(current: NotificationSettings, patch: SettingsPatch): NotificationSettings {
  const next: Record<string, unknown> = { ...current }
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue
    const def = (DEFAULT_SETTINGS as unknown as Record<string, unknown>)[key]
    if (value === null) next[key] = def
    else if (key === 'categories' || key === 'quiet') next[key] = { ...(current as unknown as Record<string, object>)[key], ...(value as object) }
    else next[key] = value
  }
  return settingsSchema.parse(next)
}
