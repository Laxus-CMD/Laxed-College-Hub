import { useSettingsStore } from '@/store/useSettingsStore'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetStores } from '@/test/seed'
import { useAuthStore } from '@/store/useAuthStore'
import { useNoteStore } from '@/store/useNoteStore'
import { useTaskStore } from '@/store/useTaskStore'
import { useUiStore } from '@/store/useUiStore'
import { THEME_STORAGE_KEY } from '@/store/useThemeStore'
import App from './App'

// Monday, October 26 2026, 8:45 AM
const NOW = new Date(2026, 9, 26, 8, 45)

const FEED = [
  'BEGIN:VCALENDAR',
  'BEGIN:VEVENT',
  'UID:event-assignment-9001',
  'SUMMARY:Problem Set 4 [FNDSTAT-A]',
  'DTSTART:20261110T080000',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:event-assignment-9002',
  'SUMMARY:Essay 2 draft [ENG 102]',
  'DTSTART;VALUE=DATE:20261112',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n')

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  resetStores(NOW)
})

afterEach(() => {
  vi.useRealTimers()
})

const user = () => userEvent.setup()

it('browses without activating, then moves only selected tasks and reopens the old term', async () => {
  const u = user()
  render(<App />)
  const task = useTaskStore.getState().tasks.find(t => !t.done)!
  await u.click(screen.getByRole('button', {name:'New term'}))
  await u.click(screen.getByRole('button', {name:'Create term'}))
  const picker = screen.getByRole('combobox', {name:'Browse term'})
  const workspace = useSettingsStore.getState().workspace!
  const next = workspace.terms[1]!
  expect(workspace.active).toBe('first')
  expect(picker).toHaveValue(next.id)
  expect(next.scale?.length).toBeGreaterThan(0)
  expect(next.calendar).toBeDefined()
  expect(screen.queryByText(task.title)).toBeNull()
  await u.click(screen.getByRole('button', {name:'Activate term'}))
  const dialog = within(screen.getByRole('dialog'))
  await u.click(dialog.getByRole('checkbox', {name:task.title}))
  await u.click(dialog.getByRole('button', {name:/Activate term/}))
  expect(useTaskStore.getState().tasks.filter(t=>t.termId===next.id).map(t=>t.id)).toEqual([task.id])
  await u.selectOptions(picker, 'first')
  expect(useSettingsStore.getState().workspace?.active).toBe(next.id)
  expect(screen.getByText('Past')).toBeVisible()
  expect(screen.queryByText(task.title)).toBeNull()
})

describe('Overview', () => {
  it('shows the hero for a class 30 minutes away, with a greeting and today\'s classes', () => {
    render(<App />)
    expect(screen.getByRole('heading', { name: /good morning/i })).toBeInTheDocument()
    const hero = screen.getByRole('region', { name: 'Right now' })
    expect(within(hero).getByText('Next class in 30 minutes')).toBeInTheDocument()
    expect(within(hero).getByRole('heading', { name: 'FNDSTAT' })).toBeInTheDocument()
    const today = screen.getByRole('region', { name: 'Today' })
    expect(within(today).getByText('MATH 201')).toBeInTheDocument()
  })

  it('lists open tasks, most urgent first, and counts them', () => {
    render(<App />)
    const tasks = screen.getByRole('region', { name: 'Tasks' })
    expect(within(tasks).getByText('6 open')).toBeInTheDocument()
    const rows = within(tasks).getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('Fix edge case bug in Binary Search Tree assignment')
    expect(rows[0]).toHaveTextContent('Due today')
  })

  it('marks a task done and updates the count', async () => {
    render(<App />)
    await user().click(screen.getByRole('checkbox', { name: /Mark done: Fix edge case bug/ }))
    expect(within(screen.getByRole('region', { name: 'Tasks' })).getByText('5 open')).toBeInTheDocument()
  })

  it('shows the term GPA from the demo scores', () => {
    render(<App />)
    const gpa = screen.getByRole('region', { name: 'Term GPA' })
    expect(within(gpa).getByText(/^\d\.\d{2}$/)).toBeInTheDocument()
  })

  it('clears the sample data from the banner, with undo', async () => {
    const u = user()
    render(<App />)
    await u.click(screen.getByRole('button', { name: 'Clear sample data' }))
    expect(screen.queryByText(/looking at sample data/i)).not.toBeInTheDocument()
    expect(screen.getByText(/All clear/)).toBeInTheDocument()
    expect(screen.getByText('Sample data cleared.')).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Undo' }))
    expect(within(screen.getByRole('region', { name: 'Tasks' })).getByText('6 open')).toBeInTheDocument()
  })
})

describe('Navigation and search', () => {
  it('opens every page from the menu', async () => {
    const u = user()
    render(<App />)
    const pages: [string, string][] = [
      ['Schedule', 'Schedule'],
      ['Tasks & Assignments', 'Tasks & Assignments'],
      ['Grades', 'Grades'],
      ['Notebook', 'Folders'],
      ['Overview', 'Good morning'],
    ]
    for (const [link, heading] of pages) {
      await u.click(screen.getByRole('link', { name: link }))
      expect(await screen.findByRole('heading', { level: 1, name: new RegExp(heading, 'i') })).toBeInTheDocument()
    }
  })

  it('finds a task from search and jumps to it', async () => {
    const u = user()
    render(<App />)
    await u.type(screen.getByRole('combobox',{name:/Search courses/}), 'binary')
    await u.click(await screen.findByRole('option', { name: /Binary Search Tree/ }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Tasks & Assignments' })).toBeInTheDocument()
  })
})

describe('Sign in', () => {
  it('shows the login page when signed out and lets a guest in', async () => {
    useAuthStore.setState({ account: null, guest: false })
    const u = user()
    render(<App />)
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in to College Hub' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Main menu' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy.html')
    expect(screen.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('href', '/terms.html')
    await u.click(screen.getByRole('button', { name: 'Continue as guest' }))
    expect(await screen.findByRole('heading', { name: /good morning/i })).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem('college-hub.auth') ?? '{}').state.guest).toBe(true)
  })
})

describe('Appearance', () => {
  const shown = () => document.documentElement.dataset.theme
  const saved = () => JSON.parse(localStorage.getItem(THEME_STORAGE_KEY) ?? '{}').state
  const themeWindow = () => screen.queryByRole('dialog', { name: 'Appearance' })

  it('switches between light and dark and remembers the choice', async () => {
    const u = user()
    render(<App />)
    expect(shown()).toBe('matcha-light')

    await u.click(screen.getByRole('radio', { name: 'Dark' }))
    expect(shown()).toBe('matcha-dark')
    expect(saved()).toEqual({ family: 'matcha', theme: 'dark' })

    await u.click(screen.getByRole('button', { name: 'Switch to light mode' }))
    expect(shown()).toBe('matcha-light')
    expect(screen.getByRole('radio', { name: 'Light' })).toHaveAttribute('aria-checked', 'true')

    // The choice survives moving between pages.
    await u.click(screen.getByRole('link', { name: 'Notebook' }))
    expect(shown()).toBe('matcha-light')
  })

  it('applies a theme at once, in the current mode, and remembers it', async () => {
    const u = user()
    render(<App />)
    await u.click(screen.getByRole('button', { name: 'Themes' }))
    const win = within(themeWindow()!)
    expect(win.getAllByRole('radio', { name: /, / })).toHaveLength(5)
    const matcha = win.getByRole('radio', { name: 'Matcha, Ceremonial Matcha' })
    expect(matcha).toBeChecked()
    expect(matcha).toHaveFocus()

    await u.click(win.getByRole('radio', { name: 'Coffee, Oat Latte' }))
    expect(shown()).toBe('coffee-light')
    expect(matcha).not.toBeChecked()

    // The previews and names follow the mode.
    await u.click(win.getByRole('radio', { name: 'Dark' }))
    expect(shown()).toBe('coffee-dark')
    expect(win.getByRole('radio', { name: 'Coffee, Dark Espresso' })).toBeChecked()
    expect(themeWindow()!.querySelectorAll('[data-theme$="-dark"]')).toHaveLength(5)
    expect(saved()).toEqual({ family: 'coffee', theme: 'dark' })
  })

  it('closes with the red dot, Escape or a click outside, and gives focus back', async () => {
    const u = user()
    render(<App />)
    const button = screen.getByRole('button', { name: 'Themes' })

    await u.click(button)
    await u.click(within(themeWindow()!).getByRole('button', { name: 'Close' }))
    expect(themeWindow()).toBeNull()
    expect(button).toHaveFocus()

    await u.click(button)
    await u.keyboard('{Escape}')
    expect(themeWindow()).toBeNull()

    await u.click(button)
    await u.click(screen.getByTestId('appearance-backdrop'))
    expect(themeWindow()).toBeNull()
    expect(button).toHaveFocus()
  })

  it('keeps Tab inside the window', async () => {
    const u = user()
    render(<App />)
    await u.click(screen.getByRole('button', { name: 'Themes' }))
    for (let i = 0; i < 12; i++) {
      await u.tab()
      expect(themeWindow()).toContainElement(document.activeElement as HTMLElement)
    }
  })

  it('opens over Your data without losing what was typed there', async () => {
    const u = user()
    render(<App />)
    await u.click(screen.getAllByRole('button', { name: 'Your data' })[0]!)
    const data = screen.getByRole('dialog', { name: 'Your data' })
    const name = within(data).getByLabelText('Your name')
    await u.type(name, 'Sam')
    await u.click(within(data).getByRole('button', { name: 'Themes' }))
    await u.keyboard('{Escape}')
    expect(themeWindow()).toBeNull()
    expect(name).toBeInTheDocument()
    expect(name).toHaveValue('Sam')
  })

  it('is on the sign-in page too', async () => {
    useAuthStore.setState({ account: null, guest: false })
    const u = user()
    render(<App />)
    await u.click(screen.getByRole('button', { name: 'Themes' }))
    await u.click(within(themeWindow()!).getByRole('radio', { name: 'Navy, Harbor Mist' }))
    expect(shown()).toBe('navy-light')
  })
})

describe('Schedule', () => {
  it('draws classes on the calendar and opens the drawer with notes for that class', async () => {
    const u = user()
    render(<App />)
    await u.click(screen.getByRole('link', { name: 'Schedule' }))
    const monday = (await screen.findAllByRole('button', { name: /^FNDSTAT, Monday, .*9:15 to 10:45 AM, UH 310/ }))[0]!
    await u.click(monday)
    // Details first, then the full drawer with notes.
    const details = await screen.findByRole('dialog', { name: 'Class' })
    expect(details).toHaveTextContent(/Fundamentals of statistics.*9:15 to 10:45 AM.*UH 310.*Prof. Reyes/)
    await u.click(within(details).getByRole('button', { name: 'Notes and details' }))
    const drawer = await screen.findByRole('dialog', { name: 'FNDSTAT' })
    expect(within(drawer).getByText('Mon, Thu, 9:15 to 10:45 AM')).toBeInTheDocument()
    expect(within(drawer).getByText('Probability distributions')).toBeInTheDocument()
    expect(within(drawer).getByText('Prof. Reyes')).toBeInTheDocument()
  })

  it('adds a class on two days and warns about an overlap', async () => {
    const u = user()
    render(<App />)
    await u.click(screen.getByRole('link', { name: 'Schedule' }))
    await u.click(screen.getByRole('button', { name: 'Add class' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add class' })
    await u.selectOptions(within(dialog).getByLabelText('Course'), 'c-cs101')
    // Mon is already a day; add Thursday at a time that overlaps FNDSTAT
    await u.click(within(dialog).getByRole('checkbox', { name: 'Thu' }))
    fireEvent.change(within(dialog).getByLabelText('Starts'), { target: { value: '09:30' } })
    fireEvent.change(within(dialog).getByLabelText('Ends'), { target: { value: '10:30' } })
    expect(await within(dialog).findByRole('status')).toHaveTextContent(/overlaps with FNDSTAT on Mon, FNDSTAT on Thu/)
    await u.click(within(dialog).getByRole('button', { name: 'Add class' }))
    expect(await screen.findAllByRole('button', { name: /^CS 101, \w+day, .*9:30 to 10:30 AM/ })).toHaveLength(2)
  })
})

describe('Tasks', () => {
  it('adds a task from the quick bar and groups it by urgency', async () => {
    const u = user()
    render(<App />)
    await u.click(screen.getByRole('link', { name: 'Tasks & Assignments' }))
    const form = await screen.findByRole('form', { name: 'Add a task' })
    await u.type(within(form).getByLabelText('Task title'), 'Email the professor{Enter}')
    expect(await screen.findByText('Email the professor')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'No due date' })).toHaveTextContent('Email the professor')
  })

  it('shows overdue work in its own group', async () => {
    const u = user()
    useTaskStore.getState().addTask({ kind: 'todo', title: 'Missed reading', due: '2026-10-20T23:59' })
    render(<App />)
    await u.click(screen.getByRole('link', { name: 'Tasks & Assignments' }))
    const group = await screen.findByRole('region', { name: 'Overdue' })
    expect(group).toHaveTextContent('Missed reading')
    expect(group).toHaveTextContent('Overdue 6 days')
  })

  it('deletes a task and brings it back with Undo', async () => {
    const u = user()
    render(<App />)
    await u.click(screen.getByRole('link', { name: 'Tasks & Assignments' }))
    await u.click(await screen.findByRole('button', { name: /Delete Read Chapter 5/ }))
    expect(screen.queryByText('Read Chapter 5 on work and energy')).not.toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByText('Read Chapter 5 on work and energy')).toBeInTheDocument()
  })

  it('imports Canvas deadlines from pasted .ics text, matches courses and skips repeats', async () => {
    const u = user()
    render(<App />)
    await u.click(screen.getByRole('link', { name: 'Tasks & Assignments' }))
    await u.click(await screen.findByRole('button', { name: 'Import from Canvas' }))
    const dialog = await screen.findByRole('dialog', { name: 'Import from Canvas' })
    fireEvent.change(within(dialog).getByLabelText('Or paste the file text'), { target: { value: FEED } })
    expect(await within(dialog).findByText('Problem Set 4')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Course for Problem Set 4')).toHaveValue('c-fndstat')
    expect(within(dialog).getByLabelText('Course for Essay 2 draft')).toHaveValue('c-eng102')
    await u.click(within(dialog).getByRole('button', { name: 'Import 2 tasks' }))
    expect(await screen.findByText('Problem Set 4')).toBeInTheDocument()
    expect(screen.getByText('Imported 2 tasks.')).toBeInTheDocument()

    await u.click(screen.getByRole('button', { name: 'Import from Canvas' }))
    const again = await screen.findByRole('dialog', { name: 'Import from Canvas' })
    fireEvent.change(within(again).getByLabelText('Or paste the file text'), { target: { value: FEED } })
    expect(await within(again).findAllByText('Already imported')).toHaveLength(2)
    expect(within(again).getByRole('button', { name: 'Import' })).toBeDisabled()
  })
})

describe('Grades', () => {
  it('works out what is needed on the rest and updates when a score changes', async () => {
    const u = user()
    render(<App />)
    await u.click(screen.getByRole('link', { name: 'Grades' }))
    await u.click(await screen.findByRole('tab', { name: 'Course grades' }))
    await u.click(within(screen.getByRole('group', { name: 'Course' })).getByRole('button', { name: /^FNDSTAT/ }))
    const current = screen.getByRole('region', { name: 'Current grade' })
    expect(within(current).getByText('80.8%')).toBeInTheDocument()
    expect(within(current).getByRole('status')).toHaveTextContent(/average of 83\.2% on the remaining 50%/)

    await u.click(screen.getByRole('button', { name: /^Long exam 2,/ }))
    const exam2 = screen.getByLabelText('Points earned for Long exam 2')
    await u.type(exam2, '90')
    expect(within(current).getByText(/84\.[23]%/)).toBeInTheDocument()
  })

  it('projects a what-if final grade from the sliders', async () => {
    const u = user()
    render(<App />)
    await u.click(screen.getByRole('link', { name: 'Grades' }))
    await u.click(await screen.findByRole('tab', { name: 'Course grades' }))
    await u.click(within(screen.getByRole('group', { name: 'Course' })).getByRole('button', { name: /^FNDSTAT/ }))
    const whatIf = screen.getByRole('region', { name: 'What-if' })
    fireEvent.change(within(whatIf).getByLabelText(/Long exam 2/), { target: { value: '100' } })
    fireEvent.change(within(whatIf).getByLabelText(/Final project/), { target: { value: '100' } })
    expect(within(whatIf).getByText('90.4%')).toBeInTheDocument()
  })

  it('projects a cumulative GPA and the term GPA needed for a target', async () => {
    const u = user()
    render(<App />)
    await u.click(screen.getByRole('link', { name: 'Grades' }))
    await u.type(await screen.findByLabelText('Previous CGPA'), '3.4')
    await u.type(screen.getByLabelText('Previous units'), '36')
    expect(within(screen.getByRole('region', { name: 'Cumulative GPA' })).getByText(/New CGPA/)).toBeInTheDocument()
    await u.type(screen.getByLabelText('Target CGPA'), '3.8')
    expect(screen.getByText(/Aim for a term GPA of|Out of reach/)).toBeInTheDocument()
  })
})

describe('Notes', () => {
  it('starts a note with nothing to fill in, and files it from its own line', async () => {
    const u = user()
    render(<App />)
    await u.click(screen.getByRole('link', { name: 'Notebook' }))
    await u.click(await screen.findByRole('link', { name: 'Notes' }))
    await u.click(await screen.findByRole('button', { name: 'New note (N)' }))
    const title = await screen.findByRole('textbox', { name: 'Title' })
    expect(title).toHaveFocus()
    await u.type(title, 'Quiz prep')
    await u.click(screen.getByRole('button', { name: 'Course: none' }))
    await u.click(screen.getByRole('menuitemradio', { name: /CS 101/ }))
    const note = useNoteStore.getState().notes.find((n) => n.title === 'Quiz prep')
    expect(note).toMatchObject({ courseId: 'c-cs101', body: '' })
    expect(window.location.hash).toBe(`#notes/${note!.id}`)
  })

  it('starts a note from a task, keeping what was changed there, and finds it again', async () => {
    const u = user()
    render(<App />)
    const task = useTaskStore.getState().tasks.find((t) => !t.done)!
    act(() => useUiStore.getState().openDialog({ type: 'task', id: task.id }))
    const field = within(screen.getByRole('dialog')).getByLabelText('Task')
    await u.clear(field)
    await u.type(field, 'Renamed')
    await u.click(screen.getByRole('button', { name: 'Start a note' }))
    expect(await screen.findByRole('textbox', { name: 'Title' })).toHaveValue('Renamed')
    expect(useTaskStore.getState().tasks.find((t) => t.id === task.id)?.title).toBe('Renamed')
    expect(useNoteStore.getState().notes.find((n) => n.taskId === task.id)).toMatchObject({ title: 'Renamed' })
    act(() => useUiStore.getState().openDialog({ type: 'task', id: task.id }))
    expect(within(screen.getByRole('group', { name: 'Notes for this task' })).getByRole('button', { name: 'Renamed' })).toBeInTheDocument()
  })

  it('starts a note for the class in session from the hero', async () => {
    vi.setSystemTime(new Date(2026, 9, 26, 10, 0)) // FNDSTAT is on
    const u = user()
    render(<App />)
    await u.click(await screen.findByRole('button', { name: 'Take notes' }))
    expect(await screen.findByRole('textbox', { name: 'Title' })).toHaveValue('FNDSTAT, Oct 26')
    expect(useNoteStore.getState().notes.find((n) => n.title === 'FNDSTAT, Oct 26')).toMatchObject({ sessionId: 's-fndstat', courseId: 'c-fndstat' })
  })
})
