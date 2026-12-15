import { act, renderHook } from '@testing-library/react'
import { useTaskStore as scopedTasks } from '@/store/scoped'
import { useNoteStore } from '@/store/useNoteStore'
import { useUiStore } from '@/store/useUiStore'
import { clearAllData } from '@/store/actions'
import { beforeEach, it, expect } from 'vitest'
import { resetStores } from '@/test/seed'
import { useSettingsStore } from '@/store/useSettingsStore'
import { useGradeStore } from '@/store/useGradeStore'
import { useTaskStore } from '@/store/useTaskStore'
import { initial, browse } from '@/store/terms'
import { readStores, apply, diff, writeStores } from '@/sync/doc'
import { backupText, parseBackup } from '@/sync/deviceData'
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
