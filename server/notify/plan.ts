import type { NotificationSettings } from './settings.ts'
import { zoneOf } from './settings.ts'
import { addDays, dayKey, localTime, parseClock, parseDue, parseDay, weekdayOf, zonedInstant, type Day } from './zoned.ts'

/** The rows reminders are worked out from. Always read back from the saved data, never taken from a request. */
export interface ClassRow {
  id: string
  days: number[]
  start_time: string
  starts_on: string | null
  ends_on: string | null
}
export interface TaskRow {
  id: string
  kind: 'assignment' | 'todo'
  due: string | null
  done: boolean
  category: string | null
}

/** A reminder that should exist. */
export interface Wanted {
  category: 'class' | 'assignment' | 'task' | 'overdue' | 'briefing' | 'weekly'
  sourceKind: 'class' | 'task' | 'day'
  sourceId: string
  occurrence: string
  dedupeKey: string
  dueAt: number
  expiresAt: number
  payload: { k: 'class' | 'task' | 'overdue' | 'briefing' | 'weekly'; id: string; lead: number }
}

/** Reminders are only worked out this far ahead. A longer lead time just means the window is measured by when the reminder goes out. */
export const HORIZON_MS = 48 * 3600_000
const MIN = 60_000
const HOUR = 3600_000
/** A date with no time is due at the end of that day, which is how the app shows it. */
const END_OF_DAY = { hour: 23, minute: 59 }

const iso = (ms: number) => new Date(ms).toISOString()

/**
 * What reminders should exist for this student right now. A pure function of the saved rows, the settings and the
 * clock, so the same input always gives the same reminders: importing twice, saving twice or two tabs cannot
 * make a different set. A row that cannot be read (a date that does not exist) is skipped, never an error.
 */
export function planJobs(input: { classes: ClassRow[]; tasks: TaskRow[]; settings: NotificationSettings; now: number }): Wanted[] {
  const { classes, tasks, settings, now } = input
  const zone = zoneOf(settings)
  const horizon = now + HORIZON_MS
  const out: Wanted[] = []
  const add = (w: Wanted) => {
    if (w.expiresAt > now && w.dueAt <= horizon) out.push(w)
  }

  if (settings.categories.class) {
    const lead = settings.classLeadMinutes
    const t = localTime(now, zone)
    const today: Day = { year: t.year, month: t.month, day: t.day }
    for (const c of classes) {
      const clock = parseClock(c.start_time)
      const from = c.starts_on ? parseDay(c.starts_on) : null
      const to = c.ends_on ? parseDay(c.ends_on) : null
      if (!clock || (c.starts_on && !from) || (c.ends_on && !to)) continue
      // Yesterday covers a class that has not finished its reminder window across midnight; three days ahead covers the horizon.
      for (let i = -1; i <= 3; i++) {
        const d = addDays(today, i)
        if (!c.days.includes(weekdayOf(d))) continue
        if (from && dayKey(d) < dayKey(from)) continue
        if (to && dayKey(d) > dayKey(to)) continue
        const start = zonedInstant({ ...d, ...clock }, zone)
        add({
          category: 'class',
          sourceKind: 'class',
          sourceId: c.id,
          occurrence: iso(start),
          dedupeKey: `class:class:${c.id}:${iso(start)}:${lead}m`,
          dueAt: start - lead * MIN,
          // A class reminder after the class has started is worse than none.
          expiresAt: start,
          payload: { k: 'class', id: c.id, lead },
        })
      }
    }
  }

  for (const task of tasks) {
    if (task.done || !task.due) continue
    const due = parseDue(task.due)
    if (!due) continue
    const dueAt = zonedInstant({ ...due.day, ...(due.clock ?? END_OF_DAY) }, zone)
    const category = task.kind === 'assignment' || task.category === 'exam' ? 'assignment' : 'task'
    if (settings.categories[category]) {
      for (const hours of category === 'assignment' ? settings.assignmentLeadHours : settings.taskLeadHours) {
        add({
          category,
          sourceKind: 'task',
          sourceId: task.id,
          occurrence: iso(dueAt),
          dedupeKey: `${category}:task:${task.id}:${iso(dueAt)}:${hours}h`,
          dueAt: dueAt - hours * HOUR,
          expiresAt: dueAt,
          payload: { k: 'task', id: task.id, lead: hours },
        })
      }
    }
    if (settings.categories.overdue) {
      add({
        category: 'overdue',
        sourceKind: 'task',
        sourceId: task.id,
        occurrence: iso(dueAt),
        dedupeKey: `overdue:task:${task.id}:${iso(dueAt)}`,
        dueAt: dueAt + HOUR,
        expiresAt: dueAt + 24 * HOUR,
        payload: { k: 'overdue', id: task.id, lead: 0 },
      })
    }
  }

  // The daily briefing and the weekly summary. Their words are written when they go out, from the saved data.
  const today = (() => {
    const t = localTime(now, zone)
    return { year: t.year, month: t.month, day: t.day } as Day
  })()
  const dayReminder = (category: 'briefing' | 'weekly', time: string, hoursToLive: number, d: Day) => {
    const clock = parseClock(time)
    if (!clock) return
    const at = zonedInstant({ ...d, ...clock }, zone)
    add({ category, sourceKind: 'day', sourceId: dayKey(d), occurrence: iso(at), dedupeKey: `${category}:day:${dayKey(d)}:${time}`, dueAt: at, expiresAt: at + hoursToLive * HOUR, payload: { k: category, id: dayKey(d), lead: 0 } })
  }
  if (settings.categories.briefing) for (let i = 0; i <= 2; i++) dayReminder('briefing', settings.briefingTime, 3, addDays(today, i))
  if (settings.categories.weekly) {
    for (let i = 0; i <= 8; i++) {
      const d = addDays(today, i)
      if (weekdayOf(d) === settings.weeklyDay) dayReminder('weekly', settings.weeklyTime, 6, d)
    }
  }
  return out
}
