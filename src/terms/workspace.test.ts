import { z } from 'zod'
import { draft } from '../../shared/workspace'
import { act, renderHook } from '@testing-library/react'
import { vi } from 'vitest'
import { useTaskStore as scopedTasks } from '@/store/scoped'
import { useNoteStore } from '@/store/useNoteStore'
import { useUiStore } from '@/store/useUiStore'
import { clearAllData } from '@/store/actions'
import { moveWork, unfinishedGroups } from './rollover'
import { planWindow } from './plan'
import { files } from './sources'
import { beforeEach, it, expect } from 'vitest'
import { resetStores } from '@/test/seed'
import { useSettingsStore } from '@/store/useSettingsStore'
import { useGradeStore } from '@/store/useGradeStore'
import { useTaskStore } from '@/store/useTaskStore'
import { useScheduleStore } from '@/store/useScheduleStore'
import { initial, browse } from '@/store/terms'
import { readStores, apply, diff, writeStores } from '@/sync/doc'
import { backupText, parseBackup, mergeImport } from '@/sync/deviceData'
import { prepare, commitSetup, teachingDate } from './apply'
import { lines } from './extract'
import { gaps, split } from './plan'
const page = 'MATH101 Linear Algebra\nWeek 1 Vectors\nQuiz 1 30% 2027-03-05 covers Vectors\nFinal 70% 2027-04-01'
beforeEach(() => {
  resetStores(new Date(2026, 10, 1))
  useSettingsStore.setState({
    workspace: { active: 'first', terms: [...initial.terms, { id: 'second', name: 'Term 2', past: false, start: '' }] },
  })
  browse('second')
})
it('recovers a pending edit in the original term after switching, with a v1 backup round trip', () => {
  const base = readStores()
  const id = useTaskStore.getState().addTask({ title: 'Quiz', kind: 'assignment' })
  const pending = diff(base, readStores())
  browse('first')
  const grade = base.components[0]
  useGradeStore.getState().updateComponent(grade.id, { score: 81 })
  const local = readStores()
  expect(diff(base, local).remove.tasks).toEqual([])
  writeStores(apply(local, pending))
  const restored = parseBackup(backupText(readStores()))!
  expect(restored.tasks.find((t) => t.id === id)?.termId).toBe('second')
  expect(restored.components[0].score).toBe(81)
  expect(restored.sessions).toEqual(base.sessions)
  expect(restored.profile.workspace?.active).toBe('first')
})
it('drops an earlier Undo when a syllabus is applied, and describes the draft to the browser model', () => {
  useUiStore.getState().showToast({ message: 'Task deleted.', undo: () => {} })
  commitSetup('math', prepare(lines([page]), 'file'))
  expect(useUiStore.getState().toast?.undo).toBeUndefined()
  expect(() => z.toJSONSchema(draft, { io: 'input' })).not.toThrow()
})
it('retries a partial setup, accepts revised fields and keeps scores, manual titles and completed tasks', () => {
  const original = prepare(lines([page]), 'file')
  const prior = readStores()
  commitSetup('math', original)
  const course = useScheduleStore.getState().courses.at(-1)!
  useTaskStore.setState({ tasks: prior.tasks })
  const repeat = prepare(lines([page]), 'file', course.syllabus)
  commitSetup('math', repeat)
  const quiz = useTaskStore.getState().tasks.find((t) => t.courseId === 'math')!
  useTaskStore.getState().updateTask(quiz.id, { title: 'Edited', done: true })
  useGradeStore.getState().updateComponent(quiz.study!.grade!, { score: 92 })
  const revision = prepare(lines([page.replace('30%', '35%').replace('03-05', '03-09')]), 'revised', repeat)
  commitSetup('math', revision)
  const doc = readStores()
  expect(doc.components.filter((g) => g.courseId === 'math')).toHaveLength(2)
  expect(doc.components.find((g) => g.id === quiz.study!.grade)).toMatchObject({ score: 92, weight: 35 })
  expect(doc.tasks.filter((t) => t.courseId === 'math')).toHaveLength(2)
  expect(doc.tasks.find((t) => t.id === quiz.id)).toMatchObject({ title: 'Edited', done: true, due: '2027-03-05' })
  expect(mergeImport(doc, parseBackup(backupText(doc))!).doc.tasks).toHaveLength(doc.tasks.length)
})
it('keeps a long syllabus within the draft limits instead of discarding it', () => {
  const long = 'x'.repeat(2500)
  const text = [
    'MATH101 ' + long,
    'Section ' + long,
    'Term ' + long,
    'Passing grade is 60',
    'Requirement ' + 'y'.repeat(2100),
    'Drop the lowest quiz',
    ...Array.from({ length: 40 }, (_, i) => 'Scale ' + i + ' ' + 'z'.repeat(60)),
    'Quiz ' + long + ' 10% covers ' + long,
    'Assignment ' + 'a'.repeat(1988) + '\u{1F600}tail',
    ...Array.from({ length: 350 }, (_, i) => 'Lab ' + i + ' 1%'),
  ].join('\n')
  const d = lines([text])
  expect(d.code).toBe('MATH101')
  expect([d.name.length, d.section.length, d.term.length]).toEqual([2000, 2000, 2000])
  expect(d.rules.length).toBeLessThanOrEqual(2000)
  // Each kept rule is whole and still carries its page; the oversized one is skipped, later ones that fit are kept.
  for (const rule of d.rules.split('\n').filter(Boolean)) expect(rule).toMatch(/\(p\. 1\)$/)
  expect(d.rules).toContain('Drop the lowest quiz (p. 1)')
  expect(d.rules).not.toContain('yyy')
  expect(d.rows).toHaveLength(300)
  expect(d.rows[0]).toMatchObject({ kind: 'Assessments', weight: '10' })
  expect([d.rows[0].name.length, d.rows[0].coverage.length, d.rows[0].excerpt.length]).toEqual([2000, 2000, 2000])
  // The cut falls inside the emoji's surrogate pair, so the whole character goes rather than half of it.
  expect(d.rows[1].excerpt).toBe('Assignment ' + 'a'.repeat(1988))
  expect(d.rows[1].name).toBe('Assignment ' + 'a'.repeat(1988))
  expect(d.rows.at(-1)!.name).toBe('Lab 297')
  // Lines after the row cap still fill in the term and rules.
  const capped = lines([Array(301).fill('Lab 1%').join('\n') + '\nTerm Spring\nDrop one lab'])
  expect(capped).toMatchObject({ term: 'Term Spring', rules: 'Drop one lab (p. 1)\n' })
  expect(capped.rows).toHaveLength(300)
  // A rule that lands exactly on the limit is kept; one character more and it is skipped.
  expect(lines(['Drop ' + 'w'.repeat(1987)]).rules).toHaveLength(2000)
  expect(lines(['Drop ' + 'w'.repeat(1988)]).rules).toBe('')
  // A skipped rule never becomes a row, even when it looks like one.
  expect(lines(['Drop the lowest quiz ' + 'y'.repeat(2100) + ' 10%'])).toMatchObject({ rules: '', rows: [] })
  // Digit runs are unbounded and the schema in shared/workspace.ts caps weight and week at 2000 too; a cut number would be wrong, so it is left out.
  const digits = lines(['Quiz ' + '9'.repeat(2500) + '% week ' + '8'.repeat(2500)]).rows[0]
  expect(digits).toMatchObject({ kind: 'Assessments', weight: '', week: '' })
  expect(lines(['Quiz ' + '9'.repeat(2000) + '%']).rows[0].weight).toBe('9'.repeat(2000))
})
it('gives no estimated date for a start that is not a real, representable day', () => {
  for (const start of ['not-a-date', '+275760-09-01', '2027-02-30', '2027-13-01']) expect(teachingDate(start, '1', '')).toBe('')
  expect(teachingDate('9999-12-31', '2', '')).toBe('')
  expect(teachingDate('9999-12-24', '2', '')).toBe('9999-12-31')
  // Breaks can push week 1 past 9999 as well.
  expect(teachingDate('9999-06-01', '1', Array.from({ length: 40 }, (_, i) => i + 1).join(','))).toBe('')
  expect(teachingDate('2027-01-04', '1', '')).toBe('2027-01-04')
})
it('skips breaks, accounts for study time, and shares the budget by deadline and readiness', () => {
  expect(teachingDate('2027-01-04', '5', '3')).toBe('2027-02-08')
  const t = {
    id: 'q',
    kind: 'assignment' as const,
    source: 'manual' as const,
    title: 'Q',
    done: false,
    due: '2027-03-05T17:00',
    estimate: 60,
  }
  const free = gaps('2027-03-05', [], [t], new Date(2027, 2, 5, 16))
  expect(free[0].minutes).toBe(60)
  expect(free[1].start).toBe('2027-03-05T18:00')
  const [a, b] = split(
    [
      { ...t, study: { topics: [{ name: 'Vectors', status: 'Needs practice', note: '' }] } },
      { ...t, due: '2027-03-06' },
    ],
    120,
    '2027-03-04T17:00',
  )
  expect(a + b).toBe(120)
  expect(a).toBeGreaterThan(b)
})

it('resumes a revision after grades persisted but tasks failed, even after recovery', () => {
  commitSetup('math', prepare(lines([page]), 'file'))
  const original = readStores().courses.at(-1)!.syllabus!
  const q = readStores().tasks.find((t) => t.courseId === 'math')!
  useGradeStore.getState().updateComponent(q.study!.grade!, { score: 81 })
  const next = prepare(lines([page.replace('30%', '35%').replace('03-05', '03-09')]), 'revised', original)
  const failure = vi.spyOn(useTaskStore, 'setState').mockImplementationOnce(() => {
    throw Error('interrupted')
  })
  try {
    expect(() => commitSetup('math', next)).toThrow('interrupted')
  } finally {
    failure.mockRestore()
  }
  writeStores(parseBackup(backupText(readStores()))!)
  const saved = readStores().courses.at(-1)!.syllabus!
  expect(saved.pendingFrom?.file).toBe('file')
  expect(files(useScheduleStore.getState().courses)).toEqual(new Set(['file', 'revised']))
  expect(commitSetup('math', prepare(saved, saved.file, saved))).toBe(true)
  expect(readStores().components.find((g) => g.id === q.study!.grade)).toMatchObject({ score: 81, weight: 35 })
  expect(
    readStores()
      .tasks.filter((t) => t.id === q.id)
      .map((t) => t.due),
  ).toEqual(['2027-03-09'])
  expect(readStores().courses.at(-1)!.syllabus!.pendingFrom).toBeUndefined()
})
it('keeps open study blocks together and leaves completed work and grade links behind', () => {
  const quiz = {
    id: 'q',
    title: 'Quiz',
    kind: 'assignment' as const,
    source: 'manual' as const,
    done: false,
    courseId: 'math',
    externalId: 'uid',
    study: { grade: 'g' },
  }
  const block = { ...quiz, id: 'b', externalId: undefined, study: { parent: 'q', plannedFor: '2027-01-10' } }
  const completed = { ...block, id: 'done', done: true }
  const tasks = [quiz, block, completed]
  expect(unfinishedGroups(tasks, 'first')).toEqual([{ task: quiz, blocks: [block] }])
  const moved = moveWork(tasks, 'first', 'second', ['q'])
  expect(moved[0]).toMatchObject({ termId: 'second', externalId: 'second|uid' })
  expect(moved[0].study?.grade).toBeUndefined()
  expect(moved[1]).toMatchObject({ termId: 'second', study: { parent: 'q' } })
  expect(moved[2]).toBe(completed)
  expect(moveWork([{ ...quiz, done: true }, block], 'first', 'second', ['b'])[1].study?.parent).toBeUndefined()
})
it('remaps the grade, parent, and a conflicting note when merging an assessment twice', () => {
  commitSetup('math', prepare(lines([page]), 'file'))
  const incoming = readStores()
  const quiz = incoming.tasks.find((t) => t.courseId === 'math')!
  quiz.study = { ...quiz.study, topics: [{ name: 'Vectors', status: 'Ready', note: incoming.notes[0].id }] }
  incoming.tasks.push({ ...quiz, id: 'block', title: 'Study', study: { parent: quiz.id } })
  const account = {
    ...incoming,
    notes: [{ ...incoming.notes[0], body: 'Other' }],
    tasks: [{ ...quiz, id: 'matched', study: undefined }],
    components: incoming.components.map((g) => (g.id === quiz.study!.grade ? { ...g, id: 'grade' } : g)),
    courses: incoming.courses.map((c) =>
      c.id === 'math' ? (Object.fromEntries(Object.entries(c).filter(([k]) => k !== 'syllabus')) as typeof c) : c,
    ),
  }
  const merged = mergeImport(account, incoming).doc
  const result = mergeImport(merged, incoming).doc
  expect(result.notes.length).toBe(merged.notes.length)
  expect(result.tasks.find((t) => t.id === 'block')?.study?.parent).toBe('matched')
  const study = result.tasks.find((t) => t.id === 'matched')?.study
  expect(study?.grade).toBe('grade')
  expect(study?.topics?.map((t) => t.note)).toEqual([incoming.notes[0].id + '-import2'])
  expect(result.courses.at(-1)?.syllabus?.rows.find((r) => r.name === 'Quiz 1')).toMatchObject({ gradeId: 'grade', taskId: 'matched' })
})
it('clears untouched samples only, preserving personal work and Undo', () => {
  const before = readStores()
  const added = useTaskStore.getState().addTask({ kind: 'todo', title: 'Own' })
  useTaskStore.getState().updateTask(before.tasks[0].id, { done: true })
  useNoteStore.setState({
    notes: [...before.notes, { ...before.notes[0], id: 'personal', title: 'Mine', courseId: undefined, sessionId: undefined }],
  })
  clearAllData(true)
  expect(readStores().notes.map((n) => n.id)).toEqual(['personal'])
  expect(
    readStores()
      .tasks.map((t) => t.id)
      .sort(),
  ).toEqual([before.tasks[0].id, added].sort())
  useUiStore.getState().toast?.undo?.()
  expect(readStores().tasks.length).toBe(before.tasks.length + 1)
})
it('reserves a deferred study block until it is actually replaced', () => {
  const block = {
    id: 'b',
    title: 'Study',
    kind: 'todo' as const,
    source: 'manual' as const,
    done: false,
    due: '2027-03-05T17:00',
    estimate: 60,
    study: { parent: 'q' },
  }
  const now = new Date(2027, 2, 5, 16)
  expect(planWindow(block.due, [], [block], [undefined], now).limit).toBe(0)
  expect(planWindow(block.due, [], [block], ['b'], now).limit).toBeGreaterThan(60)
})
it('shares scoped snapshots and skips renders on unrelated task changes across many terms', () => {
  const task = useTaskStore.getState().tasks[0]
  useTaskStore.setState({
    tasks: Array.from({ length: 2000 }, (_, i) => ({ ...task, id: String(i), termId: i === 0 ? 'second' : String(i % 30) })),
  })
  const first = renderHook(() => scopedTasks((s) => s.tasks))
  let renders = 0
  const other = renderHook(() => {
    renders++
    return scopedTasks((s) => s.tasks)
  })
  expect(first.result.current).toBe(other.result.current)
  const count = renders
  act(() => useTaskStore.getState().updateTask('45', { title: 'Different' }))
  expect(renders).toBe(count)
  expect(other.result.current).toHaveLength(1)
  first.unmount()
  other.unmount()
})
