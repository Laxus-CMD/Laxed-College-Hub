import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Task } from '@/types'
import { useSettling } from '@/features/assignments/useSettling'
import { useTaskStore } from '@/store/useTaskStore'
import { resetStores } from '@/test/seed'

const essay: Task = { id: 'essay', kind: 'todo', title: 'Essay draft', done: false, source: 'manual' }
const stored = () => useTaskStore.getState().tasks.find((t) => t.id === 'essay')!
let reduced = false

beforeEach(() => {
  resetStores(new Date(2026, 10, 24, 8, 0))
  useTaskStore.setState({ tasks: [essay] })
  reduced = false
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduced && query.includes('reduce'), media: query, addEventListener() {}, removeEventListener() {} }))
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('saves at once, and keeps the row in its place until it has folded away', () => {
  const { result } = renderHook(() => useSettling())
  act(() => result.current.toggle(stored()))
  expect(stored().done).toBe(true)
  expect(result.current.place([stored()])[0]!.done).toBe(false)
  expect(result.current.leaving('essay')).toBe(false)
  act(() => void vi.advanceTimersByTime(620))
  expect(result.current.leaving('essay')).toBe(true)
  act(() => void vi.advanceTimersByTime(280))
  expect(result.current.leaving('essay')).toBe(false)
  expect(result.current.place([stored()])[0]!.done).toBe(true)
})

it('keeps a task pressed twice, and never folds it', () => {
  const { result } = renderHook(() => useSettling())
  act(() => result.current.toggle(stored()))
  act(() => result.current.toggle(stored()))
  expect(stored().done).toBe(false)
  act(() => void vi.advanceTimersByTime(2000))
  expect(result.current.leaving('essay')).toBe(false)
  expect(result.current.place([stored()])[0]!.done).toBe(false)
})

it.each([
  ['the next task in its list', '<ul>ROW<li class="row" data-task-id="b"><button role="checkbox" id="to"></button></li></ul>'],
  ['the next list, when it was the only one in its own', '<ul>ROW</ul><ul><li class="row" data-task-id="b"><button role="checkbox" id="to"></button></li></ul>'],
  ['adding a task, when there is no other', '<form class="composer"><input id="to"></form><ul>ROW</ul>'],
  ['the day, where there is nothing to add to', '<h2 id="to" data-rest tabindex="-1"></h2><ul>ROW</ul>'],
])('hands the keyboard on to %s', (_where, html) => {
  document.body.innerHTML = html.replace('ROW', '<li class="row" data-task-id="essay"><button role="checkbox" id="from"></button></li>')
  document.getElementById('from')!.focus()
  const { result } = renderHook(() => useSettling())
  act(() => result.current.toggle(stored()))
  act(() => void vi.advanceTimersByTime(900))
  expect(document.activeElement?.id).toBe('to')
  document.body.innerHTML = ''
})

it('moves the row straight away for someone who asked for less motion', () => {
  reduced = true
  const { result } = renderHook(() => useSettling())
  act(() => result.current.toggle(stored()))
  expect(result.current.place([stored()])[0]!.done).toBe(true)
})
