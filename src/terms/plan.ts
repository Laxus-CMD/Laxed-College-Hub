import { dayItems, tasksByDate } from '@/features/calendar/calendarModel'
import { toMinutes, fromMinutes, parseDateKey, parseLocalIso } from '@/lib/time'
import type { Task, ClassSession } from '@/types'

export function gaps(day: string, sessions: ClassSession[], tasks: Task[], now: Date) {
  const items = dayItems(parseDateKey(day), sessions, tasksByDate(tasks))
  const busy = [
    ...items.classes.map((c) => [toMinutes(c.start), toMinutes(c.end)]),
    ...items.timed.filter((i) => !i.task.done).map((i) => [i.minutes, i.minutes + (i.task.estimate ?? 30)]),
  ]
  let cursor = Math.max(420, Math.ceil((now.getTime() - parseDateKey(day).getTime()) / 300000) * 5)
  const free: { start: string; minutes: number }[] = []
  for (const [a, b] of [...busy, [1380, 1440]].sort((a, b) => a[0] - b[0])) {
    if (a - cursor >= 5) free.push({ start: day + 'T' + fromMinutes(cursor), minutes: a - cursor })
    cursor = Math.max(cursor, b)
    if (cursor >= 1380) break
  }
  return free
}
export function split(tasks: Task[], budget: number, start: string) {
  const weights = tasks.map((t) => {
    const topics = t.study?.topics ?? []
    const need = topics.length ? topics.reduce((n, x) => n + (x.status === 'Ready' ? 0 : x.status === 'Needs practice' ? 2 : 1), 0) : 1
    const days = t.due ? Math.max(1, (+parseLocalIso(t.due) - +parseLocalIso(start)) / 86400000) : 7
    return (need * (t.estimate ?? 45)) / Math.sqrt(days)
  })
  const sum = weights.reduce((a, b) => a + b, 0)
  let used = 0,
    acc = 0
  return weights.map((w) => {
    acc += w
    const next = sum ? Math.round((budget * acc) / sum / 5) * 5 : 0
    const minutes = next - used
    used = next
    return minutes
  })
}

export function planWindow(start: string, sessions: ClassSession[], tasks: Task[], replaced: (string | undefined)[], now = new Date()) {
  const reserved = new Set(replaced)
  const available = start
    ? gaps(
        start.slice(0, 10),
        sessions,
        tasks.filter((t) => !reserved.has(t.id)),
        now,
      )
    : []
  const gap = available.find((g) => g.start <= start && +parseLocalIso(g.start) + g.minutes * 60000 > +parseLocalIso(start))
  return { available, limit: gap ? gap.minutes - (+parseLocalIso(start) - +parseLocalIso(gap.start)) / 60000 : 0 }
}
