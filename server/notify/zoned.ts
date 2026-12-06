/** Wall-clock times in a named time zone, without a date library. All results are exact UTC instants. */

/** True for a valid IANA zone name such as Asia/Manila. */
export function isTimeZone(zone: unknown): zone is string {
  if (typeof zone !== 'string' || zone.length === 0 || zone.length > 64) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

export interface LocalTime {
  year: number
  month: number // 1-12
  day: number
  hour: number
  minute: number
}

const formatters = new Map<string, Intl.DateTimeFormat>()
function formatter(zone: string): Intl.DateTimeFormat {
  let f = formatters.get(zone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    })
    formatters.set(zone, f)
  }
  return f
}

/** What the clocks on the wall say in `zone` at this instant. */
export function localTime(instant: number, zone: string): LocalTime & { second: number; weekday: number } {
  const parts = Object.fromEntries(formatter(zone).formatToParts(instant).map((p) => [p.type, Number(p.value)])) as Record<string, number>
  const weekday = new Date(Date.UTC(parts.year!, parts.month! - 1, parts.day!)).getUTCDay()
  return { year: parts.year!, month: parts.month!, day: parts.day!, hour: parts.hour!, minute: parts.minute!, second: parts.second!, weekday }
}

/** Milliseconds the zone is ahead of UTC at this instant. */
function offsetAt(instant: number, zone: string): number {
  const l = localTime(instant, zone)
  return Date.UTC(l.year, l.month - 1, l.day, l.hour, l.minute, l.second) - Math.floor(instant / 1000) * 1000
}

/**
 * The instant at which the wall clock in `zone` reads this date and time.
 * A time that never happens (clocks jump forward) is read as the same moment after the jump.
 * A time that happens twice (clocks fall back) is read as its first occurrence.
 */
export function zonedInstant(t: LocalTime, zone: string): number {
  const wall = Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute)
  // Offsets on either side of the wall time cover a change of offset around it.
  const before = offsetAt(wall - 36 * 3600_000, zone)
  const after = offsetAt(wall + 36 * 3600_000, zone)
  const first = wall - before
  const second = wall - after
  if (before === after) return first
  const candidates = [first, second].filter((c) => offsetAt(c, zone) === (c === first ? before : after))
  if (candidates.length) return Math.min(...candidates)
  // In a gap: neither reading is consistent. Use the offset from before the jump, which lands just after it.
  return wall - before
}

export interface Day {
  year: number
  month: number
  day: number
}

export const dayKey = (d: Day) => `${String(d.year).padStart(4, '0')}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`

export function addDays(d: Day, n: number): Day {
  const t = new Date(Date.UTC(d.year, d.month - 1, d.day + n))
  return { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate() }
}

export const weekdayOf = (d: Day) => new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay()

const DATE = /^(\d{4,6})-(\d{2})-(\d{2})$/
export function parseDay(text: string): Day | null {
  const m = DATE.exec(text)
  if (!m) return null
  const d = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) }
  const back = new Date(Date.UTC(d.year, d.month - 1, d.day))
  return back.getUTCFullYear() === d.year && back.getUTCMonth() + 1 === d.month && back.getUTCDate() === d.day ? d : null
}

/** "HH:mm" (or "H:mm") as hour and minute, or null. */
export function parseClock(text: string): { hour: number; minute: number } | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(text)
  if (!m) return null
  const hour = Number(m[1])
  const minute = Number(m[2])
  return hour < 24 && minute < 60 ? { hour, minute } : null
}

/** "YYYY-MM-DD" or "YYYY-MM-DDTHH:mm" as a day and, when given, a time of day. */
export function parseDue(text: string): { day: Day; clock: { hour: number; minute: number } | null } | null {
  const [datePart, timePart] = text.split('T')
  const day = parseDay(datePart ?? '')
  if (!day) return null
  if (timePart === undefined) return { day, clock: null }
  const clock = parseClock(timePart)
  return clock ? { day, clock } : null
}
