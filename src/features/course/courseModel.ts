import { parseDateKey } from '@/lib/time'
import type { Task } from '@/types'
import { compareTasks, getUrgency } from '@/features/assignments/urgency'
import type { Syllabus } from '../../../shared/workspace'

export interface CourseWork {
  /** Not done, soonest first. */
  open: Task[]
  /** Done, latest due first. */
  done: Task[]
  /** The next thing to hand in, overdue ones included. */
  due: Task | undefined
  /** The next exam still ahead. */
  exam: Task | undefined
}

export function workOf(tasks: Task[], courseId: string, now: Date): CourseWork {
  const mine = tasks.filter((t) => t.courseId === courseId).sort(compareTasks)
  const open = mine.filter((t) => !t.done)
  return {
    open,
    done: mine.filter((t) => t.done).reverse(),
    due: open.find((t) => t.due && t.category !== 'exam'),
    exam: open.find((t) => t.due && t.category === 'exam' && getUrgency(t, now) !== 'overdue'),
  }
}

export type PlanRow = Syllabus['rows'][number]

const DATE = /^\d{4}-\d{2}-\d{2}$/
/** The day a week of the plan starts, or null when the syllabus gave none. */
export function planDate(row: PlanRow): Date | null {
  if (!DATE.test(row.date)) return null
  const d = parseDateKey(row.date)
  return Number.isNaN(d.getTime()) ? null : d
}

/** The weekly plan in the syllabus, and which of its weeks this is: the last to have started, or -1. */
export function planOf(syllabus: Syllabus | undefined, now: Date): { rows: PlanRow[]; current: number } {
  const rows = (syllabus?.rows ?? []).filter((r) => r.kind === 'Weekly Plan')
  let current = -1
  let latest = -Infinity
  rows.forEach((r, i) => {
    const at = planDate(r)?.getTime()
    if (at === undefined || at > now.getTime() || at < latest) return
    current = i
    latest = at
  })
  // A plan that finished weeks ago has no current week.
  return { rows, current: now.getTime() - latest < 14 * 86_400_000 ? current : -1 }
}
