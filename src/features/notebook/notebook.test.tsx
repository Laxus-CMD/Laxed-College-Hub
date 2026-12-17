import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Menu } from '@/components/ui/Menu'
import { emptyOldTrash, followRename } from '@/store/actions'
import { useNoteStore } from '@/store/useNoteStore'
import { useScheduleStore } from '@/store/useScheduleStore'
import { useSettingsStore } from '@/store/useSettingsStore'
import { useUiStore } from '@/store/useUiStore'
import { resetStores } from '@/test/seed'
import type { Note } from '@/types'
import { diffLines } from './diff'
import { around, entryOfNote, groupEntries, headingsOf, highlight, isBlank, linkedFrom, matchNote, shortWhen, tagsOf, words } from './model'
import NotebookPage from './NotebookPage'
import { useNotebook } from './useNotebook'

const NOW = new Date(2026, 9, 26, 8, 45)
const note = (id: string, title: string, body = '', more: Partial<Note> = {}): Note => ({ id, title, body, createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(), ...more })
const notes = () => useNoteStore.getState().notes
/** The names in the list, not the same words inside the open note. */
const listed = () => [...document.querySelectorAll('[data-note-row]')].map((r) => r.textContent)
const get = (id: string) => notes().find((n) => n.id === id)

/** jsdom has no media queries; the page asks for one width. */
let width = 1280
const media = (query: string) => {
  const min = /min-width: (\d+)/.exec(query)
  const max = /max-width: (\d+)/.exec(query)
  return { matches: (!min || width >= +min[1]!) && (!max || width <= +max[1]!) && (!!min || !!max), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false } as MediaQueryList
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  resetStores(NOW)
  width = 1280
  vi.stubGlobal('matchMedia', media)
  localStorage.removeItem('college-hub.notebook')
  useNotebook.setState({ scope: 'all', query: '', listHidden: false, last: null })
  window.history.replaceState(null, '', '#notes')
  useNoteStore.setState({
    notes: [
      note('a', 'Trees', 'Left is smaller than right.', { courseId: 'c-cs101' }),
      note('b', 'Limits', 'See [[Trees]].', { updatedAt: new Date(2026, 9, 25, 9).toISOString() }),
      note('old', 'Old ideas', 'gone', { archivedAt: NOW.toISOString() }),
      note('bin', 'Thrown away', 'rubbish', { deletedAt: NOW.toISOString() }),
    ],
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the helpers', () => {
  it('finds a note when every word is in it somewhere, and shows the line', () => {
    const n = note('x', 'Trees', 'one\n- **Rotate** the parent\nlast')
    expect(matchNote(n, { code: 'CS 101', name: 'Data' }, words('cs rotate'))).toEqual({ score: 1, snippet: 'Rotate the parent' })
    expect(matchNote(n, undefined, words('tre'))?.score).toBe(3)
    expect(matchNote(n, undefined, words('tre missing'))).toBeNull()
    expect(around(`${'x '.repeat(80)}needle ${'y '.repeat(80)}`, 'needle')).toContain('needle')
    expect(highlight('a+b', ['a+'])).toEqual([{ text: 'a+', hit: true }, { text: 'b', hit: false }])
  })

  it('reads tags, headings and links, and not the ones inside code', () => {
    const n = note('x', 'X', '# One\n#exam and #2 and c#sharp\n```\n# no\n#nope\n```\n### Three')
    expect(tagsOf(n)).toEqual(['#exam'])
    expect(headingsOf(n.body).map((h) => [h.level, h.text, h.line])).toEqual([[1, 'One', 1], [3, 'Three', 7]])
    expect(linkedFrom(notes(), get('a')!).map((x) => x.id)).toEqual(['b'])
  })

  it('groups by day, pinned first, and says when in few words', () => {
    const day = (d: number) => new Date(2026, 9, d, 9).toISOString()
    const es = [note('1', '1', '', { updatedAt: day(26) }), note('2', '2', '', { updatedAt: day(25) }), note('3', '3', '', { updatedAt: day(21) }), note('4', '4', '', { updatedAt: '2025-03-03T09:00:00.000Z', pinned: true })].map(entryOfNote)
    expect(groupEntries(es, NOW, 'all').map((g) => [g.label, g.entries.length])).toEqual([['Pinned', 1], ['Today', 1], ['Yesterday', 1], ['This week', 1]])
    expect(shortWhen(new Date(2026, 9, 21).getTime(), NOW)).toBe('Wed')
    expect(shortWhen(new Date(2025, 9, 21).getTime(), NOW)).toBe('Oct 21, 2025')
  })

  it('knows a note nobody wrote in', () => {
    const courses = [{ id: 'c', code: 'CS' }]
    expect(isBlank(note('x', ''), courses)).toBe(true)
    expect(isBlank(note('x', 'CS, Oct 26', '', { courseId: 'c', sessionDate: '2026-10-26' }), courses)).toBe(true)
    expect(isBlank(note('x', 'Mine'), courses)).toBe(false)
    expect(isBlank(note('x', '', 'word'), courses)).toBe(false)
  })

  it('compares two versions line by line, and can always put both back together', () => {
    const d = diffLines('a\nb\nc\nd', 'a\nx\nc\nd\ne')
    expect(d.filter((l) => l.side !== 'theirs').map((l) => l.text).join('\n')).toBe('a\nb\nc\nd')
    expect(d.filter((l) => l.side !== 'mine').map((l) => l.text).join('\n')).toBe('a\nx\nc\nd\ne')
    expect(d.filter((l) => l.side !== 'both')).toHaveLength(3)
  })
})

describe('renaming and Trash', () => {
  it('points links at the new name without marking those notes as edited', () => {
    const before = get('b')!.updatedAt
    followRename('a', 'Trees', 'Search trees')
    expect(get('b')).toMatchObject({ body: 'See [[Search trees]].', updatedAt: before })
  })

  it('leaves links alone when another note has the same name', () => {
    useNoteStore.setState((s) => ({ notes: [...s.notes, note('c', 'trees')] }))
    followRename('a', 'Trees', 'Other')
    expect(get('b')!.body).toBe('See [[Trees]].')
  })

  it('never cuts another note short to make room for a longer name', () => {
    const body = `${'x'.repeat(99_980)} [[Trees]] end`
    useNoteStore.setState((s) => ({ notes: [...s.notes, note('full', 'Full', body)] }))
    followRename('a', 'Trees', 'A very much longer name for trees')
    expect(get('full')!.body).toBe(body)
  })

  it('keeps a note in Trash that was written in since', () => {
    const later = new Date(NOW.getTime() + 20 * 86_400_000).toISOString()
    useNoteStore.setState((s) => ({ notes: s.notes.map((n) => (n.id === 'bin' ? { ...n, updatedAt: later } : n)) }))
    emptyOldTrash(new Date(NOW.getTime() + 31 * 86_400_000))
    expect(get('bin')).toBeDefined()
  })

  it('deletes only what has been in Trash for 30 days', () => {
    emptyOldTrash(new Date(NOW.getTime() + 29 * 86_400_000))
    expect(get('bin')).toBeDefined()
    emptyOldTrash(new Date(NOW.getTime() + 31 * 86_400_000))
    expect(get('bin')).toBeUndefined()
    expect(notes()).toHaveLength(3)
  })
})

describe('Menu', () => {
  it('moves with the arrows and letters, skips what is off, and gives focus back', async () => {
    const u = userEvent.setup()
    const close = vi.fn()
    const pick = vi.fn()
    const button = document.createElement('button')
    document.body.append(button)
    button.focus()
    const entries = [{ label: 'One', onSelect: pick }, 'line' as const, { label: 'Two', disabled: true, onSelect: pick }, { label: 'Three', onSelect: pick }]
    const { unmount } = render(<Menu anchor={button} label="Things" entries={entries} onClose={close} />)
    expect(screen.getByRole('menuitem', { name: 'One' })).toHaveFocus()
    await u.keyboard('{ArrowDown}')
    expect(screen.getByRole('menuitem', { name: 'Three' })).toHaveFocus()
    await u.keyboard('o')
    expect(screen.getByRole('menuitem', { name: 'One' })).toHaveFocus()
    await u.keyboard('{Enter}')
    expect(close).toHaveBeenCalledBefore(pick)
    unmount()
    expect(button).toHaveFocus()
    button.remove()
  })
})

describe('the Notebook', () => {
  const title = () => screen.findByRole('textbox', { name: 'Title' })

  it('opens the newest note beside the list, and keeps archived and trashed ones out of it', async () => {
    render(<NotebookPage />)
    expect(await title()).toHaveValue('Trees')
    expect(screen.getByText('Yesterday')).toBeInTheDocument()
    expect(screen.queryByText('Old ideas')).toBeNull()
    expect(screen.queryByText('Thrown away')).toBeNull()
  })

  it('follows the address, and the address follows it', async () => {
    window.history.replaceState(null, '', '#notes/b')
    render(<NotebookPage />)
    expect(await title()).toHaveValue('Limits')
    act(() => useUiStore.getState().selectNote('a'))
    expect(await title()).toHaveValue('Trees')
    expect(window.location.hash).toBe('#notes/a')
    act(() => useUiStore.getState().selectNote('not there'))
    // Gone, so the last one that can be shown is.
    await waitFor(() => expect(window.location.hash).toBe('#notes/a'))
  })

  it('makes a note with one key in the course being looked at, and drops it if nothing is written', async () => {
    useNotebook.setState({ scope: 'course:c-cs101' })
    render(<NotebookPage />)
    await title()
    fireEvent.keyDown(document.body, { key: 'n' })
    const made = notes().find((n) => !['a', 'b', 'old', 'bin'].includes(n.id))!
    expect(made).toMatchObject({ title: '', body: '', courseId: 'c-cs101' })
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Title' })).toHaveFocus())
    act(() => useUiStore.getState().selectNote('a'))
    await waitFor(() => expect(get(made.id)).toBeUndefined())
    expect(notes()).toHaveLength(4)
  })

  it('does not take N from someone typing', async () => {
    render(<NotebookPage />)
    const field = await title()
    fireEvent.keyDown(field, { key: 'n' })
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'n' })
    expect(notes()).toHaveLength(4)
  })

  it('searches the text of notes and shows where', async () => {
    const u = userEvent.setup()
    render(<NotebookPage />)
    await u.type(screen.getByRole('searchbox'), 'smaller')
    await waitFor(() => expect(listed()).toHaveLength(1))
    expect(listed()[0]).toContain('Trees')
    expect(document.querySelector('[data-note-row] mark')).toHaveTextContent('smaller')
  })

  it('moves a note to Trash, takes it back, and shows one in Trash as read only', async () => {
    useNotebook.setState({ scope: 'trash' })
    render(<NotebookPage />)
    expect(await title()).toHaveValue('Thrown away')
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveAttribute('readonly')
    await userEvent.click(screen.getByRole('button', { name: 'Put back' }))
    expect(get('bin')!.deletedAt).toBeNull()
  })

  it('keeps notes from another term out, unless that term is being looked at', async () => {
    useScheduleStore.setState((s) => ({ courses: s.courses.map((c) => (c.id === 'c-cs101' ? { ...c, termId: 'first' } : { ...c, termId: 'second' })) }))
    useSettingsStore.setState({ workspace: { active: 'second', terms: [{ id: 'first', name: 'Spring', past: true }, { id: 'second', name: 'Fall' }] } as never })
    render(<NotebookPage />)
    expect(await title()).toHaveValue('Limits')
    expect(listed()).toHaveLength(1)
    act(() => useUiStore.getState().selectNote('a'))
    expect(await title()).toHaveAttribute('readonly')
    expect(screen.getByRole('button', { name: 'Copy to this term' })).toBeInTheDocument()
  })

  it('on a phone shows the list first, then the note alone, and Back returns', async () => {
    width = 390
    render(<NotebookPage />)
    expect(screen.queryByRole('textbox', { name: 'Title' })).toBeNull()
    await userEvent.click(screen.getByText('Limits'))
    expect(await title()).toHaveValue('Limits')
    expect(screen.queryByRole('searchbox')).toBeNull()
    const steps = window.history.length
    await userEvent.click(screen.getByRole('button', { name: 'Notes' }))
    expect(await screen.findByRole('searchbox')).toBeInTheDocument()
    await waitFor(() => expect(window.location.hash).toBe('#notes'))
    // The step into the note was taken back, not added to.
    expect(window.history.length).toBe(steps)
  })

  it('stays in the note when a phone reloads the page', async () => {
    width = 390
    window.history.replaceState({ fromList: true }, '', '#notes/b')
    render(<NotebookPage />)
    expect(await title()).toHaveValue('Limits')
    await new Promise((r) => setTimeout(r, 50))
    expect(window.location.hash).toBe('#notes/b')
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Limits')
  })

  it('never clears away a note that was already there, however empty', async () => {
    useNoteStore.setState((s) => ({ notes: [note('bare', '', ''), ...s.notes] }))
    window.history.replaceState(null, '', '#notes/bare')
    render(<NotebookPage />)
    await title()
    act(() => useUiStore.getState().selectNote('a'))
    await new Promise((r) => setTimeout(r, 20))
    expect(get('bare')).toBeDefined()
  })

  it('shows the list whenever no note is open, even if it was hidden', async () => {
    useNotebook.setState({ listHidden: true })
    useNoteStore.setState({ notes: [] })
    useUiStore.getState().setQuiet(true)
    render(<NotebookPage />)
    expect(await screen.findByRole('searchbox')).toBeInTheDocument()
    expect(useUiStore.getState().quiet).toBe(false)
  })

  it('moves a note to another course with an Undo that brings everything back', async () => {
    useNoteStore.getState().updateNote('a', { sessionId: 's-cs101', sessionDate: '2026-10-26', taskId: 't-x' })
    render(<NotebookPage />)
    await title()
    const u = userEvent.setup()
    await u.click(screen.getByRole('button', { name: 'Options for Trees' }))
    await u.click(screen.getByRole('menuitem', { name: 'Move to course' }))
    await u.click(screen.getByRole('menuitemradio', { name: 'MATH 201' }))
    expect(get('a')).toMatchObject({ courseId: 'c-math201', sessionId: undefined, taskId: null })
    act(() => useUiStore.getState().toast!.undo!())
    expect(get('a')).toMatchObject({ courseId: 'c-cs101', sessionId: 's-cs101', sessionDate: '2026-10-26', taskId: 't-x' })
  })

  it('hands the keyboard to the next row when one goes to Trash', async () => {
    render(<NotebookPage />)
    await title()
    const row = document.querySelector<HTMLElement>('[data-note-row]')!
    row.focus()
    fireEvent.keyDown(row, { key: 'Delete' })
    await waitFor(() => expect(listed()).toHaveLength(1))
    expect(get('a')!.deletedAt).toBeTruthy()
    expect(document.activeElement).toHaveTextContent('Limits')
    // The page moves on too, rather than staying on the note that just left.
    expect(await title()).toHaveValue('Limits')
    expect(window.location.hash).toBe('#notes/b')
  })

  it('finds any note with Ctrl+K, or starts one with that name', async () => {
    const u = userEvent.setup()
    render(<NotebookPage />)
    await title()
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true })
    const find = within(screen.getByRole('dialog', { name: 'Find a note' }))
    await u.type(find.getByRole('combobox'), 'Heaps{Enter}')
    expect(await title()).toHaveValue('Heaps')
  })
})
