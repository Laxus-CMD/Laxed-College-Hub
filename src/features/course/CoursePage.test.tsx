import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '@/app/App'
import { useGradeStore } from '@/store/useGradeStore'
import { useNoteStore } from '@/store/useNoteStore'
import { useScheduleStore } from '@/store/useScheduleStore'
import { useSettingsStore } from '@/store/useSettingsStore'
import { useTaskStore } from '@/store/useTaskStore'
import { useTerm } from '@/store/terms'
import { deleteCourse } from '@/store/actions'
import { resetStores } from '@/test/seed'

const NOW = new Date(2026, 10, 23, 9, 0) // a Monday

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
  resetStores(NOW)
  useScheduleStore.setState({
    courses: [
      { id: 'a', code: 'CS 101', name: 'Data Structures', units: 3, color: '#4fd1c5', professor: 'Dr. Cruz', professorEmail: 'cruz@example.edu', officeHours: 'Tue 2 PM' },
      { id: 'b', code: 'MATH 201', name: 'Calculus II', units: 4, color: '#f6ad55' },
    ],
    sessions: [
      { id: 's1', courseId: 'a', days: [1, 4], start: '10:00', end: '11:30', room: 'G301' },
      { id: 's2', courseId: 'b', days: [1], start: '09:30', end: '10:30', room: 'Z9' },
    ],
  })
  useTaskStore.setState({
    tasks: [
      { id: 't1', kind: 'assignment', title: 'Linked lists', courseId: 'a', due: '2026-11-24', done: false, source: 'manual' },
      { id: 't2', kind: 'assignment', title: 'Midterm', category: 'exam', courseId: 'a', due: '2026-11-29', done: false, source: 'manual' },
      { id: 't3', kind: 'assignment', title: 'Integrals', courseId: 'b', due: '2026-11-23', done: false, source: 'manual' },
    ],
  })
  useGradeStore.setState({ components: [{ id: 'g1', courseId: 'a', name: 'Quizzes', weight: 40, score: 90 }], overrides: {}, targets: {} })
  const at = '2026-11-20T08:00:00.000Z'
  useNoteStore.setState({
    notes: [
      { id: 'n1', title: 'Big O', body: 'Growth of functions', courseId: 'a', createdAt: at, updatedAt: at },
      { id: 'n2', title: 'Limits', body: '', courseId: 'b', createdAt: at, updatedAt: at },
      { id: 'n3', title: 'Put away', body: '', courseId: 'a', archivedAt: at, createdAt: at, updatedAt: at },
    ],
  })
})
afterEach(() => {
  vi.useRealTimers()
})

const open = async (code = 'CS 101') => {
  render(<App />)
  const courses = screen.getByRole('region', { name: 'Courses' })
  await userEvent.click(within(courses).getByTitle(`Open ${code}`))
  return screen.findByRole('heading', { level: 1, name: code }, { timeout: 8000 })
}
const part = (name: string) => screen.getByRole('region', { name })

describe('Course page', () => {
  it('opens from the sidebar with everything filed under that course, and nothing of another', async () => {
    await open()
    expect(window.location.hash).toBe('#course/a')
    expect(screen.getByTitle('Open CS 101')).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Email Dr. Cruz' })).toHaveAttribute('href', 'mailto:cruz@example.edu')

    expect(screen.getByRole('button', { name: /^Grade3\.590\.0% average/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Next classToday, 10:00 AMG301/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Next dueTomorrowLinked lists/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Next examIn 6 daysMidterm/ })).toBeInTheDocument()

    const work = part('Tasks and exams')
    expect(within(work).getAllByRole('listitem')).toHaveLength(2)
    expect(work).not.toHaveTextContent('Integrals')
    expect(part('Notes')).toHaveTextContent('Big O')
    expect(part('Notes')).not.toHaveTextContent(/Limits|Put away/)
    expect(part('Classes')).toHaveTextContent('Mon, Thu, 10:00 to 11:30 AMG301')
    expect(part('Scores')).toHaveTextContent('Quizzes40% of grade90%')
  })

  it('goes on to the scores of that course, and to its tasks', async () => {
    await open()
    await userEvent.click(within(part('Scores')).getByRole('button', { name: 'Open grades' }))
    const strip = await screen.findByRole('group', { name: 'Course' })
    expect(within(strip).getByRole('button', { name: /^CS 101/ })).toHaveAttribute('aria-pressed', 'true')
    expect(window.location.hash).toBe('#grades/a')
    // The menu goes to the term, not back to the course.
    act(() => {
      window.location.hash = 'grades'
    })
    expect(await screen.findByRole('region', { name: 'Term GPA result' })).toBeInTheDocument()
  })

  it('adds a task with the course already chosen', async () => {
    await open()
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Task or exam' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByRole('textbox', { name: /title|task/i }), 'Heaps')
    await userEvent.click(within(dialog).getByRole('button', { name: /^(Add|Save)/ }))
    expect(part('Tasks and exams')).toHaveTextContent('Heaps')
    expect(useTaskStore.getState().tasks.find((t) => t.title === 'Heaps')?.courseId).toBe('a')
  })

  it('shows ended class times after the others, and says so', async () => {
    useScheduleStore.setState((s) => ({ sessions: [{ id: 's0', courseId: 'a', days: [2], start: '07:00', end: '08:00', endsOn: '2026-10-01' }, ...s.sessions] }))
    await open()
    expect(within(part('Classes')).getAllByRole('listitem').map((li) => /ended/.test(li.textContent!))).toEqual([false, true])
  })

  it('moves from one course to another, and stands empty without falling over', async () => {
    useTaskStore.setState({ tasks: [] })
    useNoteStore.setState({ notes: [] })
    useGradeStore.setState({ components: [] })
    useScheduleStore.setState({ sessions: [] })
    await open()
    await userEvent.click(screen.getByTitle('Open MATH 201'))
    expect(await screen.findByRole('heading', { level: 1, name: 'MATH 201' })).toBeInTheDocument()
    expect(screen.getByText('No scores yet')).toBeInTheDocument()
    expect(within(part('Tasks and exams')).getByRole('button', { name: 'Open tasks' })).toBeInTheDocument()
    expect(part('Classes')).toHaveTextContent('No class times yet.')
  })

  it('says so when the course is deleted, and comes back with Undo', async () => {
    await open()
    act(() => deleteCourse('a'))
    expect(await screen.findByRole('heading', { name: 'This course is not here any more' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'CS 101' })).toBeInTheDocument()
  })

  it('brings the app to the term of the course it opens', async () => {
    useSettingsStore.setState({
      workspace: { active: 'second', terms: [{ id: 'first', name: 'Term 1', start: '', past: true }, { id: 'second', name: 'Term 2', start: '', past: false }] },
    })
    const Probe = () => <output data-testid="term">{useTerm().name}</output>
    window.location.hash = 'course/a'
    render(
      <>
        <App />
        <Probe />
      </>,
    )
    expect(await screen.findByRole('heading', { level: 1, name: 'CS 101' }, { timeout: 8000 })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('term')).toHaveTextContent('Term 1'))
    expect(screen.getByText('Term 1, past term')).toBeInTheDocument()
    // Its classes have no end date, and still do not meet.
    expect(part('Classes').ownerDocument.body).toHaveTextContent('Next class–Term is over')
    // A finished term is for looking back: nothing new is written into it.
    expect(within(part('Notes')).queryByRole('button', { name: 'New note' })).not.toBeInTheDocument()
  })

  describe('with two terms', () => {
    beforeEach(() => {
      useSettingsStore.setState({
        workspace: { active: 'second', terms: [{ id: 'first', name: 'Term 1', start: '', past: true }, { id: 'second', name: 'Term 2', start: '', past: false }] },
      })
      useScheduleStore.setState((s) => ({ courses: [...s.courses, { id: 'n', termId: 'second', code: 'NEW 1', name: '', units: 3, color: '#4fd1c5' }] }))
      useTaskStore.setState({ tasks: [{ id: 'tn', termId: 'second', kind: 'assignment', title: 'Fresh start', courseId: 'n', done: false, source: 'manual' }] })
    })
    const strip = () => screen.findByRole('group', { name: 'Course' }, { timeout: 8000 })

    it('opens the scores an address names in their own term, and lets the term be changed after', async () => {
      window.location.hash = 'grades/a'
      render(<App />)
      expect(within(await strip()).getByRole('button', { name: /^CS 101/ })).toHaveAttribute('aria-pressed', 'true')
      expect(window.location.hash).toBe('#grades/a')
      await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Browse term' }), 'second')
      await userEvent.click(await screen.findByRole('tab', { name: 'Course grades' }))
      expect(within(await strip()).getAllByRole('button')).toHaveLength(1)
      expect(window.location.hash).toBe('#grades/n')
    })

    it('shows no other scores for a course that is not here', async () => {
      window.location.hash = 'grades/gone'
      render(<App />)
      expect(await screen.findByText('This course is not here any more.', {}, { timeout: 8000 })).toBeInTheDocument()
      expect(screen.queryByRole('group', { name: 'Course' })).not.toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Show my other courses' }))
      await strip()
      expect(window.location.hash).toBe('#grades/n')
    })

    it('comes back to the same scores after a search into another term', async () => {
      window.location.hash = 'grades/a'
      render(<App />)
      await strip()
      await userEvent.type(screen.getByRole('combobox', { name: /Search courses/ }), 'Fresh{Enter}')
      await waitFor(() => expect(window.location.hash).toBe('#assignments'))
      act(() => window.history.back())
      expect(within(await strip()).getByRole('button', { name: /^CS 101/ })).toHaveAttribute('aria-pressed', 'true')
      expect(window.location.hash).toBe('#grades/a')
    })

    it('lets a search leave for another term', async () => {
      window.location.hash = 'course/a'
      render(<App />)
      await screen.findByRole('heading', { level: 1, name: 'CS 101' }, { timeout: 8000 })
      await userEvent.type(screen.getByRole('combobox', { name: /Search courses/ }), 'Fresh{Enter}')
      await waitFor(() => expect(window.location.hash).toBe('#assignments'))
      expect(await screen.findByRole('combobox', { name: 'Browse term' })).toHaveValue('second')
    })
  })
})
