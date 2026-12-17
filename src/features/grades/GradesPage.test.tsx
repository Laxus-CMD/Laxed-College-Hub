import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import GradesPage from '@/features/grades/GradesPage'
import { DEFAULT_SCALE } from '@/features/grades/gradeMath'
import { useGradeStore } from '@/store/useGradeStore'
import { useScheduleStore } from '@/store/useScheduleStore'
import { resetStores } from '@/test/seed'

const course = (id: string, code: string, units = 3) => ({ id, code, name: `${code} name`, units, color: '#4fd1c5' })

beforeEach(() => {
  resetStores(new Date(2026, 10, 23, 9, 0))
  useScheduleStore.setState({ courses: [course('a', 'CS 101'), course('b', 'MATH 201', 4)], sessions: [] })
  useGradeStore.setState({
    components: [
      { id: 'a1', courseId: 'a', name: 'Quiz', weight: 50, score: 90 },
      { id: 'a2', courseId: 'a', name: 'Exam', weight: 50, score: null },
    ],
    scale: DEFAULT_SCALE.map((r) => ({ ...r })),
    overrides: {},
    targets: {},
    prior: { cgpa: null, units: null },
  })
})

const gpa = () => screen.getByRole('region', { name: 'Term GPA result' })
const units = (code: string) => useScheduleStore.getState().courses.find((c) => c.code === code)!.units

describe('Term GPA', () => {
  it('follows the scores until a grade is picked, and goes back to them', async () => {
    render(<GradesPage />)
    expect(gpa()).toHaveTextContent('3.501 course, 3 units counted')
    expect(within(gpa()).getByRole('img')).toHaveAccessibleName('CS 101 3.5, 3 units; MATH 201 no grade, 4 units. GPA 3.50.')

    await userEvent.click(screen.getByRole('button', { name: 'Grade for MATH 201: Auto, no scores' }))
    await userEvent.click(screen.getByRole('menuitemradio', { name: '2.0' }))
    expect(useGradeStore.getState().overrides).toEqual({ b: 2 })
    // (3.5 x 3 + 2 x 4) / 7
    expect(gpa()).toHaveTextContent('2.642 courses, 7 units counted')
    const picked = screen.getByRole('button', { name: 'Grade for MATH 201: 2.0, picked' })
    expect(picked).toHaveFocus()

    await userEvent.click(picked)
    await userEvent.click(screen.getByRole('menuitemradio', { name: /^Auto/ }))
    expect(useGradeStore.getState().overrides).toEqual({})
  })

  it('keeps a 0.0 grade apart from no grade', async () => {
    render(<GradesPage />)
    await userEvent.click(screen.getByRole('button', { name: /^Grade for CS 101/ }))
    await userEvent.click(screen.getByRole('menuitemradio', { name: '0.0' }))
    expect(gpa()).toHaveTextContent('0.001 course')
  })

  it('changes units by one with a press or an arrow key, and by halves when typed', async () => {
    render(<GradesPage />)
    const box = screen.getByRole('textbox', { name: 'Units for CS 101' })
    const group = screen.getByRole('group', { name: 'Units for CS 101' })
    await userEvent.click(within(group).getByRole('button', { name: 'More units for CS 101' }))
    expect(units('CS 101')).toBe(4)
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    expect(units('CS 101')).toBe(2)
    await userEvent.clear(box)
    // An empty box is a pause, not zero units.
    expect(units('CS 101')).toBe(2)
    await userEvent.type(box, '1.5')
    expect(box).toHaveValue('1.5')
    expect(units('CS 101')).toBe(1.5)
    await userEvent.click(within(group).getByRole('button', { name: /^More/ }))
    expect(units('CS 101')).toBe(2)
    await userEvent.clear(box)
    // The sign stays to be seen, so -4 is never taken for 4.
    await userEvent.type(box, '-4')
    expect(box).toHaveValue('-4')
    expect(box).toHaveAccessibleDescription('Cannot be negative.')
    expect(units('CS 101')).toBe(2)
  })

  it('takes .5 units, and explains too many', async () => {
    render(<GradesPage />)
    const box = screen.getByRole('textbox', { name: 'Units for CS 101' })
    await userEvent.clear(box)
    await userEvent.type(box, '.5')
    expect(units('CS 101')).toBe(0.5)
    fireEvent.blur(box)
    await userEvent.clear(box)
    await userEvent.type(box, '15')
    expect(box).toHaveAccessibleDescription('Up to 12.')
    // Not 1, the half that was typed before it became too many.
    expect(units('CS 101')).toBe(0.5)
    fireEvent.blur(box)
    expect(box).toHaveValue('0.5')
    await userEvent.clear(box)
    await userEvent.type(box, '1.25')
    fireEvent.blur(box)
    expect(box).toHaveValue('1.25')
  })

  it('takes only plain numbers', async () => {
    render(<GradesPage />)
    const box = screen.getByRole('textbox', { name: 'Units for CS 101' })
    for (const text of ['0xA', '1e1', '0b11']) {
      fireEvent.change(box, { target: { value: text } })
      expect(box).toHaveAccessibleDescription('Enter a number.')
      expect(units('CS 101')).toBe(3)
    }
  })

  it('lets units already over the limit be typed again', async () => {
    useScheduleStore.setState({ courses: [course('a', 'CS 101', 18)] })
    render(<GradesPage />)
    const box = screen.getByRole('textbox', { name: 'Units for CS 101' })
    await userEvent.clear(box)
    await userEvent.type(box, '15')
    expect(units('CS 101')).toBe(15)
  })

  it('shows the menu before moving the keyboard into it', async () => {
    render(<GradesPage />)
    const seen: string[] = []
    const look = (e: FocusEvent) => seen.push((e.target as HTMLElement).closest<HTMLElement>('[role=menu]')?.style.visibility ?? 'outside')
    const opener = screen.getByRole('button', { name: /^Grade for CS 101/ })
    opener.focus()
    document.addEventListener('focusin', look)
    await userEvent.keyboard('{Enter}')
    document.removeEventListener('focusin', look)
    // A browser gives no focus to what is hidden; this one would.
    expect(seen).toEqual(['visible'])
  })

  it('keeps the saved CGPA through a mistyped one, and shows one that arrives from elsewhere', async () => {
    useGradeStore.setState({ prior: { cgpa: 3.42, units: 36 } })
    render(<GradesPage />)
    const cgpa = screen.getByRole('textbox', { name: 'Previous CGPA' })
    await userEvent.clear(cgpa)
    await userEvent.type(cgpa, '34.2')
    expect(cgpa).toHaveAccessibleDescription('Up to 4.')
    expect(useGradeStore.getState().prior.cgpa).toBe(3.42)
    act(() => useGradeStore.setState({ prior: { cgpa: 3.9, units: 36 } }))
    expect(cgpa).toHaveValue('3.9')
    // Still in the box: a mistake now goes back to what arrived, not to what was there before it.
    fireEvent.change(cgpa, { target: { value: '2' } })
    act(() => useGradeStore.setState({ prior: { cgpa: 3.5, units: 36 } }))
    fireEvent.change(cgpa, { target: { value: '35' } })
    expect(useGradeStore.getState().prior.cgpa).toBe(3.5)
  })

  it('explains a CGPA that cannot be, and keeps the last good one', async () => {
    render(<GradesPage />)
    const cgpa = screen.getByRole('textbox', { name: 'Previous CGPA' })
    await userEvent.type(cgpa, '3.4')
    await userEvent.type(screen.getByRole('textbox', { name: 'Previous units' }), '36')
    const card = screen.getByRole('region', { name: 'Cumulative GPA' })
    // (3.4 x 36 + 3.5 x 3) / 39
    expect(card).toHaveTextContent('New CGPA3.41+0.01')
    fireEvent.change(cgpa, { target: { value: '34' } })
    expect(cgpa).toHaveAccessibleDescription('Up to 4.')
    expect(useGradeStore.getState().prior.cgpa).toBe(3.4)
    fireEvent.blur(cgpa)
    expect(cgpa).toHaveValue('34')
    fireEvent.change(cgpa, { target: { value: '' } })
    expect(useGradeStore.getState().prior.cgpa).toBeNull()
  })

  it('opens the course that was pressed, and comes back to the same target', async () => {
    render(<GradesPage />)
    await userEvent.type(screen.getByRole('textbox', { name: 'Target CGPA' }), '3.5')
    await userEvent.click(screen.getByRole('button', { name: /^MATH 201/ }))
    expect(screen.getByRole('tab', { name: 'Course grades' })).toHaveAttribute('aria-selected', 'true')
    const pressed = within(screen.getByRole('group', { name: 'Course' })).getByRole('button', { name: /^MATH 201/ })
    expect(pressed).toHaveAttribute('aria-pressed', 'true')
    expect(pressed).toHaveFocus()
    await userEvent.click(screen.getByRole('tab', { name: 'Term GPA' }))
    expect(screen.getByRole('textbox', { name: 'Target CGPA' })).toHaveValue('3.5')
  })
})

describe('Course grades', () => {
  const open = async () => {
    render(<GradesPage />)
    await userEvent.click(screen.getByRole('tab', { name: 'Course grades' }))
    return screen.getByRole('region', { name: 'Current grade' })
  }

  it('says which grades are safe and which are gone, and what the chosen one takes', async () => {
    useGradeStore.setState({
      components: [
        { id: 'a1', courseId: 'a', name: 'Quiz', weight: 80, score: 80 },
        { id: 'a2', courseId: 'a', name: 'Exam', weight: 20, score: null },
      ],
    })
    const card = await open()
    // 64 earned, 84 at best.
    expect(within(card).getByRole('radio', { name: '1.5, 64% and up, secured' })).toBeInTheDocument()
    expect(within(card).getByRole('radio', { name: '3.5, 88% and up, out of reach' })).toBeInTheDocument()
    expect(within(card).getByRole('radio', { name: '3.0, 82% and up' })).toBeChecked()
    await userEvent.click(within(card).getByRole('radio', { name: /^2\.5/ }))
    expect(useGradeStore.getState().targets).toEqual({ a: 2.5 })
    expect(within(card).getByRole('status')).toHaveTextContent('You need an average of 60.0% on the remaining 20% of the grade.')
  })

  it('lets a cutoff be retyped without passing through zero, and resets them all', async () => {
    const card = await open()
    await userEvent.click(screen.getByRole('button', { name: 'Grading scale' }))
    const top = screen.getByRole('textbox', { name: 'Minimum percent for 4.0' })
    await userEvent.clear(top)
    expect(useGradeStore.getState().scale[0]!.min).toBe(94)
    await userEvent.type(top, '90')
    expect(within(card).getByRole('radio', { name: /^4\.0, 90% and up/ })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Reset to starting point' }))
    expect(useGradeStore.getState().scale[0]!.min).toBe(94)
  })

  it('clears a mistake from a cutoff with the reset', async () => {
    await open()
    await userEvent.click(screen.getByRole('button', { name: 'Grading scale' }))
    const top = () => screen.getByRole('textbox', { name: 'Minimum percent for 4.0' })
    await userEvent.clear(top())
    await userEvent.type(top(), '950')
    expect(top()).toHaveAccessibleDescription('Up to 100.')
    expect(useGradeStore.getState().scale[0]!.min).toBe(94)
    await userEvent.click(screen.getByRole('button', { name: 'Reset to starting point' }))
    expect(top()).toHaveValue('94')
    expect(top()).not.toHaveAccessibleDescription()
  })

  it('calls no grade secured or gone while a score has a mistake in it', async () => {
    const card = await open()
    await userEvent.click(screen.getByRole('button', { name: /^Exam,/ }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Points earned for Exam' }), 'x')
    expect(within(card).queryByRole('radio', { name: /secured|out of reach/ })).not.toBeInTheDocument()
  })

  it('takes a closed editor out of reach at once and off the page soon after', async () => {
    await open()
    await userEvent.click(screen.getByRole('button', { name: /^Quiz,/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('textbox', { name: 'Component name' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Quiz,/ })).toHaveFocus()
    await waitFor(() => expect(document.getElementById('edit-a1')).toBeNull())
  })

  it('never puts another course in place of the one on screen when that one goes', async () => {
    await open()
    act(() => useScheduleStore.setState({ courses: [course('b', 'MATH 201', 4)] }))
    expect(screen.getByText('This course is not here any more.')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Current grade' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Show my other courses' }))
    expect(within(screen.getByRole('group', { name: 'Course' })).getByRole('button', { name: /^MATH 201/ })).toHaveFocus()
    act(() => useScheduleStore.setState({ courses: [] }))
    expect(screen.getByText('This course is not here any more.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add course' })).toBeInTheDocument()
  })

  it('names only the cutoffs that fit the track as it is drawn', async () => {
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(230)
    const names = (card: HTMLElement) => [...card.querySelectorAll<HTMLElement>('[role=img] > span')].map((el) => [el.textContent, (parseFloat(el.style.left) / 100) * 230] as const)
    useGradeStore.setState({ scale: DEFAULT_SCALE.map((r) => (r.grade === 2 ? { ...r, min: 74 } : { ...r })) })
    const shown = names(await open())
    width.mockRestore()
    expect(shown.map(([t]) => t)).toContain('3.0')
    for (let i = 1; i < shown.length; i++) expect(shown[i]![1] - shown[i - 1]![1]).toBeGreaterThanOrEqual(21)
  })

  it('shows a course with nothing in it', async () => {
    render(<GradesPage />)
    act(() => useGradeStore.setState({ components: [] }))
    await userEvent.click(screen.getByRole('tab', { name: 'Course grades' }))
    expect(screen.getByRole('region', { name: 'Current grade' })).toHaveTextContent('Enter points earned to see your standing.')
    expect(screen.getByText(/as on your syllabus/)).toBeInTheDocument()
  })
})
