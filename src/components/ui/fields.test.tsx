import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DateField } from '@/components/ui/DateField'
import { TimeField } from '@/components/ui/TimeField'
import { pickDate } from '@/test/fields'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 10, 24, 8, 0))
})
afterEach(() => void vi.useRealTimers())

describe('DateField', () => {
  it('says its date in full, and picks another one in a later month', () => {
    const onChange = vi.fn()
    render(<DateField label="Due" value="2026-11-24" onChange={onChange} />)
    expect(screen.getByRole('button', { name: 'Due: Tuesday, November 24, 2026' })).toBeInTheDocument()
    pickDate(document.body, 'Due', '2027-02-10')
    expect(onChange).toHaveBeenCalledExactlyOnceWith('2027-02-10')
    expect(screen.queryByRole('dialog', { name: 'Due' })).not.toBeInTheDocument()
  })

  it('goes from day to day with the arrow keys, across months', () => {
    render(<DateField label="Due" value="2026-11-30" onChange={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /^Due: / }))
    fireEvent.keyDown(screen.getByRole('button', { name: 'Monday, November 30, 2026' }), { key: 'ArrowRight' })
    expect(screen.getByRole('button', { name: 'Tuesday, December 1, 2026' })).toHaveFocus()
  })

  it('never puts the keyboard on a day that cannot be picked', () => {
    render(<DateField label="Last day" min="2026-11-20" value="2026-11-10" onChange={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /^Last day: / }))
    const first = screen.getByRole('button', { name: 'Friday, November 20, 2026' })
    expect(first).toHaveFocus()
    fireEvent.keyDown(first, { key: 'ArrowUp' })
    expect(first).toHaveFocus()
  })

  it('stops at the first month and still closes with Escape', () => {
    render(<DateField label="Last day" min="2026-11-20" value="2026-12-10" onChange={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /^Last day: / }))
    const back = screen.getByRole('button', { name: 'Previous month' })
    back.focus()
    fireEvent.click(back)
    fireEvent.click(back)
    expect(screen.getByText('November 2026')).toBeInTheDocument()
    expect(back).toHaveFocus()
    fireEvent.keyDown(back, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Last day' })).not.toBeInTheDocument()
  })

  it('does not offer days before the first one allowed, or clearing a date that has to be there', () => {
    const onChange = vi.fn()
    render(<DateField label="Last day" required min="2026-11-20" value="2026-11-24" onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: /^Last day: / }))
    const early = screen.getByRole('button', { name: 'Thursday, November 19, 2026' })
    fireEvent.click(early)
    expect(onChange).not.toHaveBeenCalled()
    expect(within(screen.getByRole('dialog', { name: 'Last day' })).queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument()
  })
})

describe('TimeField', () => {
  it.each(['10:50', ''])('Enter without choosing anything leaves %j as it is', (value) => {
    const onChange = vi.fn()
    render(<TimeField label="Time" value={value} onChange={onChange} />)
    const input = screen.getByRole('combobox', { name: 'Time' })
    fireEvent.click(input)
    expect(input).not.toHaveAttribute('aria-activedescendant')
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onChange).not.toHaveBeenCalled()
    expect(input).toHaveAttribute('aria-expanded', 'false')
  })

  it('Enter takes the row the arrow keys went to', () => {
    const onChange = vi.fn()
    render(<TimeField label="Time" value="10:45" onChange={onChange} />)
    const input = screen.getByRole('combobox', { name: 'Time' })
    fireEvent.click(input)
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onChange).toHaveBeenCalledExactlyOnceWith('11:00')
  })

  it('takes a time typed the way people say it, once it is finished', () => {
    const onChange = vi.fn()
    render(<TimeField label="Time" value="" onChange={onChange} />)
    const input = screen.getByRole('combobox', { name: 'Time' })
    fireEvent.change(input, { target: { value: '3:30p' } })
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.blur(input)
    expect(onChange).toHaveBeenCalledExactlyOnceWith('15:30')
  })

  it('puts the last time back after something that is not a time', () => {
    const onChange = vi.fn()
    render(<TimeField label="Time" value="09:15" onChange={onChange} />)
    const input = screen.getByRole('combobox', { name: 'Time' })
    fireEvent.change(input, { target: { value: 'later' } })
    expect(input).toHaveAttribute('aria-invalid', 'true')
    fireEvent.blur(input)
    expect(input).toHaveValue('9:15 AM')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('can be emptied only when a time is optional', () => {
    const onChange = vi.fn()
    const { rerender } = render(<TimeField label="Time" required value="09:15" onChange={onChange} />)
    const clear = () => {
      const input = screen.getByRole('combobox', { name: 'Time' })
      fireEvent.change(input, { target: { value: '' } })
      fireEvent.blur(input)
    }
    clear()
    expect(onChange).not.toHaveBeenCalled()
    rerender(<TimeField label="Time" value="09:15" onChange={onChange} />)
    clear()
    expect(onChange).toHaveBeenCalledExactlyOnceWith('')
  })
})
