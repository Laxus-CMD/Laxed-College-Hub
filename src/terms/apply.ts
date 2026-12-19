import { nextCourseColor } from '@/lib/courseColors'
import { useStorageHealth } from '@/lib/storage'
import type { Draft, Syllabus } from '../../shared/workspace'
import { useScheduleStore } from '@/store/useScheduleStore'
import { useTaskStore } from '@/store/useTaskStore'
import { useGradeStore } from '@/store/useGradeStore'
import { useUiStore } from '@/store/useUiStore'
import { uid } from '@/lib/cn'
import { owner } from '@/store/terms'

const day = /^\d{4}-\d\d-\d\d$/
export function teachingDate(start: string, week: string, breaks: string) {
  if (!day.test(start) || !Number.isInteger(+week) || +week < 1 || +week > 100) return ''
  const d = new Date(start + 'T00:00Z')
  // term.start is synced and only checked as a string. Reject days the engine normalizes (2027-02-30) or cannot represent.
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== start) return ''
  const skipped = new Set(breaks.split(',').map(Number))
  let left = +week
  for (let i = 1; left; i++) {
    if (!skipped.has(i)) left--
    if (left) d.setUTCDate(d.getUTCDate() + 7)
  }
  if (Number.isNaN(d.getTime())) return ''
  const out = d.toISOString().slice(0, 10)
  return day.test(out) ? out : '' // years past 9999 use the extended '+010000-' form
}
export function prepare(d: Draft, file: string, old?: Syllabus): Syllabus {
  const used = new Set<string>()
  const same = old?.file === file
  return {
    ...(same ? old : d),
    file,
    rows: (same ? old : d).rows.map((r) => {
      const match = old?.rows.find(
        (o) => !used.has(o.key) && r.kind === o.kind && r.name.trim().toLowerCase() === o.name.trim().toLowerCase(),
      )
      const key = match?.key ?? uid('r')
      used.add(key)
      return { ...r, key, gradeId: match?.gradeId, taskId: match?.taskId }
    }),
  }
}
type Row = Syllabus['rows'][number]
export function commitSetup(id: string, d: Syllabus) {
  const sc = useScheduleStore.getState()
  const course = sc.courses.find((c) => c.id === id)
  const current = course?.syllabus
  const old = current?.pendingFrom === undefined ? current : current.pendingFrom
  const { pendingFrom: _previous, ...confirmed } = d
  const termId = owner()
  if (course && (course.termId ?? 'first') !== termId) throw Error()
  const updates = {
    code: course && old?.code === d.code ? course.code : d.code,
    name: course && old?.name === d.name ? course.name : d.name,
    syllabus: { ...confirmed, pendingFrom: old ?? null },
  }
  // An Undo from before would take back the new tasks and grades, but not the syllabus they came from.
  useUiStore.getState().hideToast()
  // Stable row keys are saved first. A retry fills missing children even after a partial device write.
  if (course) sc.updateCourse(id, updates)
  else useScheduleStore.setState({ courses: [...sc.courses, { id, ...updates, termId, units: 0, color: nextCourseColor(sc.courses.filter((c) => (c.termId ?? 'first') === termId).map((c) => c.color)) }] })
  // Keep the original comparison baseline until both child stores have persisted.
  if (!useStorageHealth.getState().ok) return false
  const prior = (r: Row) => old?.rows.find((o) => o.key === r.key)
  useGradeStore.setState((s) => {
    const components = [...s.components]
    for (const r of d.rows) {
      if (r.kind === 'Weekly Plan') continue
      const gradeId = r.gradeId ?? 'g' + r.key
      const i = components.findIndex((g) => g.id === gradeId && g.courseId === id)
      const g = components[i],
        p = prior(r)
      if (!g) components.push({ id: gradeId, courseId: id, name: r.name, weight: +r.weight, score: null })
      else components[i] = { ...g, name: p?.name === r.name ? g.name : r.name, weight: p?.weight === r.weight ? g.weight : +r.weight }
    }
    return { components }
  })
  useTaskStore.setState((s) => {
    const tasks = [...s.tasks]
    for (const r of d.rows) {
      if (r.kind !== 'Assessments') continue
      const taskId = r.taskId ?? 't' + r.key
      const i = tasks.findIndex((t) => t.id === taskId)
      // An assessment explicitly carried into a later term belongs there.
      if (i >= 0 && tasks[i].courseId !== id) continue
      const t = tasks[i],
        p = prior(r)
      const topics = r.coverage
        .split(/[,;\n]/)
        .map((x) => x.trim())
        .filter(Boolean)
        .map((name) => ({ name, status: 'Unreviewed' as const, note: '' }))
      if (!t)
        tasks.push({
          id: taskId,
          termId,
          courseId: id,
          kind: 'assignment',
          title: r.name,
          category: /quiz|exam|midterm|test/i.test(r.name) ? 'exam' : null,
          source: 'manual',
          done: false,
          due: r.date || undefined,
          study: { grade: r.gradeId ?? 'g' + r.key, topics },
        })
      else if (!t.done)
        tasks[i] = {
          ...t,
          title: p?.name === r.name ? t.title : r.name,
          due: p?.date === r.date || !r.date ? t.due : r.date,
          study: {
            ...t.study,
            topics:
              p?.coverage === r.coverage && t.study?.topics
                ? t.study.topics
                : [...(t.study?.topics ?? []), ...topics.filter((x) => !t.study?.topics?.some((y) => y.name === x.name))],
          },
        }
    }
    return { tasks }
  })
  if (!useStorageHealth.getState().ok) return false
  sc.updateCourse(id, { syllabus: confirmed })
  return useStorageHealth.getState().ok
}
