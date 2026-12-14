// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { addDays, isTimeZone, localTime, parseDue, weekdayOf, zonedInstant } from './zoned.ts'

const iso = (ms: number) => new Date(ms).toISOString()

describe('time zones', () => {
  it('knows valid zone names', () => {
    expect(isTimeZone('Asia/Manila')).toBe(true)
    expect(isTimeZone('America/New_York')).toBe(true)
    expect(isTimeZone('Mars/Olympus')).toBe(false)
    expect(isTimeZone('')).toBe(false)
    expect(isTimeZone(5)).toBe(false)
  })

  it('Manila is UTC+8 all year', () => {
    expect(iso(zonedInstant({ year: 2026, month: 12, day: 7, hour: 8, minute: 30 }, 'Asia/Manila'))).toBe('2026-12-07T00:30:00.000Z')
    expect(iso(zonedInstant({ year: 2026, month: 7, day: 1, hour: 0, minute: 0 }, 'Asia/Manila'))).toBe('2026-06-30T16:00:00.000Z')
  })

  it('handles midnight and the date change', () => {
    const t = zonedInstant({ year: 2026, month: 12, day: 31, hour: 23, minute: 59 }, 'Asia/Manila')
    expect(localTime(t, 'Asia/Manila')).toMatchObject({ year: 2026, month: 12, day: 31, hour: 23, minute: 59 })
    expect(localTime(t + 60_000, 'Asia/Manila')).toMatchObject({ year: 2027, month: 1, day: 1, hour: 0, minute: 0 })
  })

  it('daylight saving: spring forward gap and fall back overlap in New York', () => {
    // 2026-03-08 02:30 does not exist. It is read as 03:30 EDT (07:30 UTC).
    expect(iso(zonedInstant({ year: 2026, month: 3, day: 8, hour: 2, minute: 30 }, 'America/New_York'))).toBe('2026-03-08T07:30:00.000Z')
    // 2026-11-01 01:30 happens twice. The first one is EDT (05:30 UTC).
    expect(iso(zonedInstant({ year: 2026, month: 11, day: 1, hour: 1, minute: 30 }, 'America/New_York'))).toBe('2026-11-01T05:30:00.000Z')
    // Ordinary times either side.
    expect(iso(zonedInstant({ year: 2026, month: 3, day: 8, hour: 9, minute: 0 }, 'America/New_York'))).toBe('2026-03-08T13:00:00.000Z')
    expect(iso(zonedInstant({ year: 2026, month: 11, day: 1, hour: 9, minute: 0 }, 'America/New_York'))).toBe('2026-11-01T14:00:00.000Z')
  })

  it('a weekly class keeps its wall-clock time across the change', () => {
    const before = zonedInstant({ year: 2026, month: 3, day: 2, hour: 9, minute: 0 }, 'America/New_York')
    const after = zonedInstant({ year: 2026, month: 3, day: 9, hour: 9, minute: 0 }, 'America/New_York')
    expect(after - before).toBe(7 * 24 * 3600_000 - 3600_000)
  })

  it('reads dates and due values', () => {
    expect(weekdayOf({ year: 2026, month: 12, day: 6 })).toBe(0)
    expect(addDays({ year: 2026, month: 12, day: 31 }, 1)).toEqual({ year: 2027, month: 1, day: 1 })
    expect(parseDue('2026-12-07')).toEqual({ day: { year: 2026, month: 12, day: 7 }, clock: null })
    expect(parseDue('2026-12-07T23:59')).toEqual({ day: { year: 2026, month: 12, day: 7 }, clock: { hour: 23, minute: 59 } })
    expect(parseDue('2026-02-30')).toBeNull()
    expect(parseDue('tomorrow')).toBeNull()
    expect(parseDue('2026-12-07T25:00')).toBeNull()
  })
})
