import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetStores } from '@/test/seed'
import { useUiStore } from '@/store/useUiStore'
import App from '@/app/App'
import { ErrorBoundary, RootFallback, SectionFallback } from '@/app/ErrorScreens'

const NOW = new Date(2026, 9, 26, 8, 45)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  resetStores(NOW)
})
afterEach(() => {
  vi.useRealTimers()
  window.location.hash = ''
})

describe('unknown pages', () => {
  it('says the page is not on the schedule and leads back to the dashboard', async () => {
    window.location.hash = '#nope'
    render(<App />)
    const heading = await screen.findByRole('heading', { level: 1, name: "This page isn't on your schedule" })
    expect(heading).toHaveFocus()
    // The menu stays, so there is always a way out, and no page is marked as current.
    expect(screen.getByRole('navigation', { name: 'Main menu' })).toBeInTheDocument()
    expect(document.querySelector('[aria-current="page"]')).toBeNull()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Back to dashboard' }))
    expect(await screen.findByRole('heading', { level: 1, name: /good morning/i })).toBeInTheDocument()
    expect(window.location.hash).toBe('#overview')
  })

  it('treats an empty address as the dashboard, not a missing page', () => {
    window.location.hash = ''
    render(<App />)
    expect(screen.queryByRole('heading', { name: "This page isn't on your schedule" })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: /good morning/i })).toBeInTheDocument()
  })
})

describe('crashes', () => {
  let broken = true
  function Bomb() {
    if (broken) throw new Error('boom')
    return <p>Recovered content</p>
  }
  beforeEach(() => {
    broken = true
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('keeps a failing section apart and brings it back with Retry this section', async () => {
    render(
      <ErrorBoundary fallback={(reset) => <SectionFallback onRetry={reset} />}>
        <Bomb />
      </ErrorBoundary>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('This section ran into a problem')
    broken = false
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry this section' }))
    expect(screen.getByText('Recovered content')).toBeInTheDocument()
  })

  it('offers a reload and a local backup from the last-resort screen', async () => {
    const create = vi.fn(() => 'blob:backup')
    const revoke = vi.fn()
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    render(<RootFallback />)
    expect(screen.getByRole('heading', { level: 1, name: 'Something went wrong' })).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Reload College Hub' })).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Download local backup' }))
    await waitFor(() => expect(create).toHaveBeenCalled())
    expect(click).toHaveBeenCalled()
    expect(await screen.findByRole('status')).toHaveTextContent('Backup downloaded')
  })
})

describe('calendar import problems', () => {
  it('keeps the dialog open when a file cannot be read, and offers another file', async () => {
    render(<App />)
    useUiStore.getState().openDialog({ type: 'ics' })
    const input = (await screen.findByLabelText('Calendar file')) as HTMLInputElement
    const file = new File(['x'], 'feed.ics', { type: 'text/calendar' })
    Object.defineProperty(file, 'text', { value: () => Promise.reject(new Error('gone')) })
    fireEvent.change(input, { target: { files: [file] } })
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('feed.ics could not be read')
    expect(screen.getByRole('dialog', { name: 'Import from Canvas' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Choose another file' })).toBeInTheDocument()
  })
})
