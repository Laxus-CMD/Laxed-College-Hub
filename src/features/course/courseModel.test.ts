import { describe, expect, it } from 'vitest'
import { planOf, workOf, type PlanRow } from '@/features/course/courseModel'
import type { Task } from '@/types'

const NOW = new Date(2026, 10, 23, 9, 0)
const task = (id: string, more: Partial<Task> = {}): Task => ({ id, kind: 'assignment', title: id, courseId: 'a', done: false, source: 'manual', ...more })

describe('workOf', () => {
  it('keeps to the course, and finds what is due and the exam still ahead', () => {
    const w = workOf(
      [
        task('later', { due: '2026-12-01' }),
        task('late', { due: '2026-11-20' }),
        task('old exam', { due: '2026-11-19', category: 'exam' }),
        task('final', { due: '2026-12-10', category: 'exam' }),
        task('no date'),
        task('done', { done: true }),
        task('other', { courseId: 'b', due: '2026-11-23' }),
      ],
      'a',
      NOW,
    )
    expect(w.open.map((t) => t.id)).toEqual(['old exam', 'late', 'later', 'final', 'no date'])
    expect(w.done.map((t) => t.id)).toEqual(['done'])
    expect(w.due?.id).toBe('late')
    expect(w.exam?.id).toBe('final')
  })
})

describe('planOf', () => {
  const row = (week: string, date: string, kind: PlanRow['kind'] = 'Weekly Plan'): PlanRow => ({ key: week, kind, name: `Topic ${week}`, weight: '', week, date, coverage: '', page: 1, excerpt: '' })
  const plan = (...rows: PlanRow[]) => planOf({ code: '', name: '', section: '', term: '', rules: '', file: 'f', rows }, NOW)

  it('marks the last week to have started', () => {
    const p = plan(row('1', '2026-11-09'), row('q', '2026-11-18', 'Assessments'), row('2', '2026-11-16'), row('3', '2026-11-23'), row('4', '2026-11-30'))
    expect(p.rows.map((r) => r.week)).toEqual(['1', '2', '3', '4'])
    expect(p.rows[p.current]?.week).toBe('3')
  })

  it('marks none before the start, long after the end, or without dates', () => {
    expect(plan(row('1', '2026-12-01')).current).toBe(-1)
    expect(plan(row('1', '2026-09-01')).current).toBe(-1)
    expect(plan(row('1', ''), row('2', 'soon')).current).toBe(-1)
    expect(planOf(undefined, NOW)).toEqual({ rows: [], current: -1 })
  })
})
