// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { planJobs, type ClassRow, type TaskRow } from './plan.ts'
import { DEFAULT_SETTINGS, type NotificationSettings } from './settings.ts'
import { zonedInstant } from './zoned.ts'

const MANILA = 'Asia/Manila'
const at = (y: number, m: number, d: number, h: number, min: number, zone = MANILA) => zonedInstant({ year: y, month: m, day: d, hour: h, minute: min }, zone)
const settings = (over: Partial<NotificationSettings> = {}): NotificationSettings => ({ ...DEFAULT_SETTINGS, timeZone: MANILA, ...over })
// Monday 7 December 2026, 08:00 in Manila.
const NOW = at(2026, 12, 7, 8, 0)
const cls = (over: Partial<ClassRow> = {}): ClassRow => ({ id: 'c1', days: [1], start_time: '09:00', starts_on: null, ends_on: null, ...over })
const task = (over: Partial<TaskRow> = {}): TaskRow => ({ id: 't1', kind: 'assignment', due: '2026-12-08T17:00', done: false, category: null, ...over })
const keys = (w: { dedupeKey: string }[]) => w.map((x) => x.dedupeKey).sort()

describe('class reminders', () => {
  it("one reminder before today's class, in the student's time zone, that expires when the class starts", () => {
    const [w, ...rest] = planJobs({ classes: [cls()], tasks: [], settings: settings({ classLeadMinutes: 15 }), now: NOW })
    expect(rest).toEqual([])
    expect(w).toMatchObject({ category: 'class', dueAt: at(2026, 12, 7, 8, 45), expiresAt: at(2026, 12, 7, 9, 0), occurrence: '2026-12-07T01:00:00.000Z' })
  })

  it('every lead time works, and a longer lead is still found by when the reminder goes out', () => {
    for (const lead of [5, 15, 30, 60] as const) {
      const [w] = planJobs({ classes: [cls()], tasks: [], settings: settings({ classLeadMinutes: lead }), now: NOW })
      expect(w!.dueAt).toBe(at(2026, 12, 7, 9, 0) - lead * 60_000)
    }
  })

  it('a class that has already started, or is not today, makes nothing', () => {
    expect(planJobs({ classes: [cls({ start_time: '07:00' })], tasks: [], settings: settings(), now: NOW }).filter((w) => w.occurrence.startsWith('2026-12-06') || w.occurrence.startsWith('2026-12-07T')).length).toBe(0)
    expect(planJobs({ classes: [cls({ days: [3] })], tasks: [], settings: settings(), now: NOW }).map((w) => w.occurrence)).toEqual([])
  })

  it('weekly classes repeat inside the horizon, and respect the first and last day of the term', () => {
    const daily = cls({ days: [0, 1, 2, 3, 4, 5, 6], start_time: '20:00' })
    const all = planJobs({ classes: [daily], tasks: [], settings: settings(), now: NOW })
    // Reminders go out within 48 hours: tonight, tomorrow night, and the night after (its reminder is 19:45 on day three, inside 48h of 08:00 day one? no).
    expect(all.length).toBe(2)
    const ended = planJobs({ classes: [{ ...daily, ends_on: '2026-12-07' }], tasks: [], settings: settings(), now: NOW })
    expect(ended).toHaveLength(1)
    const notStarted = planJobs({ classes: [{ ...daily, starts_on: '2026-12-09' }], tasks: [], settings: settings(), now: NOW })
    expect(notStarted).toHaveLength(0)
  })

  it('crosses midnight and the date change correctly', () => {
    const late = at(2026, 12, 31, 23, 50)
    const [w] = planJobs({ classes: [cls({ days: [5], start_time: '00:10' })], tasks: [], settings: settings(), now: late })
    expect(w).toMatchObject({ occurrence: new Date(at(2027, 1, 1, 0, 10)).toISOString() })
  })

  it('daylight saving: a 09:00 class stays 09:00 on the wall clock', () => {
    const ny = settings({ timeZone: 'America/New_York' })
    const before = at(2026, 3, 7, 12, 0, 'America/New_York') // Saturday before the change
    const [w] = planJobs({ classes: [cls({ days: [0] })], tasks: [], settings: ny, now: before })
    expect(w!.occurrence).toBe('2026-03-08T13:00:00.000Z') // 09:00 EDT, after clocks went forward
  })

  it('a time zone change moves the reminders', () => {
    const manila = planJobs({ classes: [cls()], tasks: [], settings: settings(), now: NOW })
    const other = planJobs({ classes: [cls()], tasks: [], settings: settings({ timeZone: 'America/New_York' }), now: NOW })
    expect(keys(manila)).not.toEqual(keys(other))
  })

  it('is off when the category is off, and skips rows it cannot read', () => {
    const off = settings({ categories: { ...DEFAULT_SETTINGS.categories, class: false } })
    expect(planJobs({ classes: [cls()], tasks: [], settings: off, now: NOW })).toEqual([])
    expect(planJobs({ classes: [cls({ start_time: 'soon' }), cls({ id: 'c2', starts_on: '2026-02-31' })], tasks: [], settings: settings(), now: NOW })).toEqual([])
  })
})

describe('task and assignment reminders', () => {
  it('a reminder per lead, with the right category, expiring at the deadline', () => {
    const s = settings({ assignmentLeadHours: [24, 3], taskLeadHours: [6] })
    const w = planJobs({ classes: [], tasks: [task(), task({ id: 't2', kind: 'todo', due: '2026-12-07T20:00' })], settings: s, now: NOW })
    expect(w.map((x) => [x.category, x.sourceId, x.payload.lead]).sort()).toEqual([
      ['assignment', 't1', 24],
      ['assignment', 't1', 3],
      ['task', 't2', 6],
    ].sort())
    expect(w.find((x) => x.payload.lead === 3)).toMatchObject({ dueAt: at(2026, 12, 8, 14, 0), expiresAt: at(2026, 12, 8, 17, 0) })
  })

  it('a due date with no time is the end of that day', () => {
    const [w] = planJobs({ classes: [], tasks: [task({ due: '2026-12-08' })], settings: settings({ assignmentLeadHours: [24] }), now: NOW })
    expect(w!.expiresAt).toBe(at(2026, 12, 8, 23, 59))
  })

  it('a finished task, or one with no or an impossible date, makes nothing', () => {
    const s = settings()
    expect(planJobs({ classes: [], tasks: [task({ done: true })], settings: s, now: NOW })).toEqual([])
    expect(planJobs({ classes: [], tasks: [task({ due: null }), task({ id: 'x', due: '2026-02-31' }), task({ id: 'y', due: 'friday' })], settings: s, now: NOW })).toEqual([])
  })

  it('an exam counts as an assignment', () => {
    const [w] = planJobs({ classes: [], tasks: [task({ kind: 'todo', category: 'exam' })], settings: settings(), now: NOW })
    expect(w!.category).toBe('assignment')
  })

  it('a reminder whose time has passed still goes out until the deadline, and nothing after it', () => {
    const s = settings({ assignmentLeadHours: [24] })
    expect(planJobs({ classes: [], tasks: [task({ due: '2026-12-07T20:00' })], settings: s, now: NOW })).toHaveLength(1)
    expect(planJobs({ classes: [], tasks: [task({ due: '2026-12-07T07:00' })], settings: s, now: NOW })).toHaveLength(0)
  })

  it('overdue reminders are optional, and an hour after the deadline', () => {
    const on = settings({ assignmentLeadHours: [], categories: { ...DEFAULT_SETTINGS.categories, overdue: true } })
    const [w] = planJobs({ classes: [], tasks: [task({ due: '2026-12-07T07:00' })], settings: on, now: NOW })
    expect(w).toMatchObject({ category: 'overdue', dueAt: at(2026, 12, 7, 8, 0) })
    expect(planJobs({ classes: [], tasks: [task({ due: '2026-12-07T07:00' })], settings: settings({ assignmentLeadHours: [] }), now: NOW })).toEqual([])
  })

  it('the same rows always give the same keys, and a new due date gives new ones', () => {
    const a = planJobs({ classes: [], tasks: [task()], settings: settings(), now: NOW })
    expect(keys(planJobs({ classes: [], tasks: [task()], settings: settings(), now: NOW }))).toEqual(keys(a))
    expect(keys(planJobs({ classes: [], tasks: [task({ due: '2026-12-08T18:00' })], settings: settings(), now: NOW }))).not.toEqual(keys(a))
  })
})
