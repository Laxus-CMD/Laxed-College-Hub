import { useShallow } from 'zustand/react/shallow'
import type { Course } from '@/types'
import { useTerm, patchTerm } from './terms'
import { useScheduleStore as schedule } from './useScheduleStore'
import { useTaskStore as tasks } from './useTaskStore'
import { useGradeStore as grades } from './useGradeStore'
import { useNoteStore as notes } from './useNoteStore'
import { DEFAULT_SCALE } from '@/features/grades/gradeMath'

// Keep persistence, actions and the pending journal on the complete stores.
type Term = ReturnType<typeof useTerm>
const membership = new WeakMap<Course[], Map<string, Set<string>>>()
function courseIds(courses: Course[], id: string) {
  let index = membership.get(courses)
  if (!index) {
    index = new Map()
    for (const course of courses) {
      const key = course.termId ?? 'first'
      if (!index.has(key)) index.set(key, new Set())
      index.get(key)!.add(course.id)
    }
    membership.set(courses, index)
  }
  if (!index.has(id)) index.set(id, new Set())
  return index.get(id)!
}

function scoped<S extends object>(
  store: (<T>(selector: (s: S) => T) => T) & { getState: () => S },
  project: (state: S, id: string, courses: Set<string>, term: Term) => S,
) {
  // One projection per immutable store snapshot and term, shared across subscribers.
  const cache = new WeakMap<S, WeakMap<Term, { ids: Set<string>; view: S }>>()
  function useScoped<T = S>(select?: (s: S) => T) {
    const term = useTerm()
    const ids = schedule((s) => courseIds(s.courses, term.id))
    return store(
      useShallow((state: S) => {
        let terms = cache.get(state)
        if (!terms) {
          terms = new WeakMap()
          cache.set(state, terms)
        }
        let item = terms.get(term)
        if (!item || item.ids !== ids) {
          item = { ids, view: project(state, term.id, ids, term) }
          terms.set(term, item)
        }
        return select ? select(item.view) : (item.view as unknown as T)
      }),
    )
  }
  return Object.assign(useScoped, store)
}
export const useScheduleStore = scoped<ReturnType<typeof schedule.getState>>(schedule, (s, _, ids) => ({
  ...s,
  courses: s.courses.filter((c) => ids.has(c.id)),
  sessions: s.sessions.filter((x) => ids.has(x.courseId)),
}))
export const useTaskStore = scoped<ReturnType<typeof tasks.getState>>(tasks, (s, id) => ({
  ...s,
  tasks: s.tasks.filter((t) => (t.termId ?? 'first') === id),
}))
export const useNoteStore = scoped<ReturnType<typeof notes.getState>>(notes, (s, _, ids) => ({
  ...s,
  // Trash is only ever seen in the Notebook's own Trash, which reads the complete store.
  notes: s.notes.filter((n) => !n.deletedAt && (!n.courseId || ids.has(n.courseId))),
}))
export const useGradeStore = scoped<ReturnType<typeof grades.getState>>(grades, (s, id, ids, t) => ({
  ...s,
  components: s.components.filter((g) => ids.has(g.courseId)),
  ...(t.scale
    ? {
        scale: t.scale,
        setScaleMin: (grade: number, min: number) =>
          patchTerm(id, { scale: t.scale!.map((r) => (r.grade === grade ? { grade, min } : r)) }),
        resetScale: () => patchTerm(id, { scale: [...DEFAULT_SCALE] }),
      }
    : {}),
}))
