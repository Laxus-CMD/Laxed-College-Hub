import { act, render, renderHook, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it } from 'vitest'
import { useCalendarPrefs } from '@/features/calendar/useCalendarPrefs'
import { deleteTask } from '@/store/actions'
import { browse, initial } from '@/store/terms'
import { useSettingsStore } from '@/store/useSettingsStore'
import { useTaskStore } from '@/store/useTaskStore'
import { useUiStore } from '@/store/useUiStore'
import { resetStores } from '@/test/seed'
import { TermBar } from './TermBar'

const second = { id: 'second', name: 'Term 2', past: false, start: '' }

beforeEach(() => {
  resetStores(new Date(2026, 10, 1))
  useSettingsStore.setState({ workspace: { active: 'first', terms: [...initial.terms, second] } })
  browse('second')
})

async function activate(move?: string) {
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Activate term' }))
  const dialog = within(screen.getByRole('dialog'))
  if (move) await user.click(dialog.getByRole('checkbox', { name: move }))
  await user.click(dialog.getByRole('button', { name: /Activate term/ }))
}

it('drops an earlier Undo on activation, so it cannot pull moved tasks back into the closed term', async () => {
  const [gone, moved] = useTaskStore.getState().tasks.filter((t) => !t.done)
  deleteTask(gone!.id)
  render(<TermBar />)
  await activate(moved!.title)
  expect(useSettingsStore.getState().workspace?.active).toBe('second')
  expect(useTaskStore.getState().tasks.find((t) => t.id === moved!.id)?.termId).toBe('second')
  expect(useUiStore.getState().toast?.undo).toBeUndefined()
})

it('activates a term when tasks that stay behind happen to share a Canvas id', async () => {
  const [a, b, ...rest] = useTaskStore.getState().tasks
  useTaskStore.setState({ tasks: [{ ...a!, externalId: 'uid' }, { ...b!, externalId: 'uid' }, ...rest] })
  render(<TermBar />)
  await activate()
  expect(useSettingsStore.getState().workspace?.active).toBe('second')
})

it('still refuses to move a task whose Canvas event is already in the next term', async () => {
  const [a, ...rest] = useTaskStore.getState().tasks.filter((t) => !t.done)
  useTaskStore.setState({ tasks: [{ ...a!, externalId: 'uid' }, ...rest, { ...a!, id: 'copy', termId: 'second', externalId: 'second|uid' }] })
  render(<TermBar />)
  await activate(a!.title)
  expect(screen.getByRole('alert')).toHaveTextContent('already in this term')
  expect(useSettingsStore.getState().workspace?.active).toBe('first')
})

it('keeps both of two calendar settings changed in a row in a term with its own settings', () => {
  const calendar = { view: 'week' as const, weekends: null, hidden: [], completed: true }
  useSettingsStore.setState({ workspace: { active: 'first', terms: [...initial.terms, { ...second, calendar }] } })
  const { result } = renderHook(() => useCalendarPrefs())
  act(() => {
    const [, update] = result.current
    update({ view: 'month' })
    update({ weekends: true })
  })
  expect(useSettingsStore.getState().workspace?.terms[1]?.calendar).toMatchObject({ view: 'month', weekends: true })
})
