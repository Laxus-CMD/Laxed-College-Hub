import { act, createElement } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { PomodoroCard } from './PomodoroCard'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { firstSaved, POMODORO_KEY } from './pomodoroState'
import { scheduleChime, setMuted, unlockSound } from './timerSound'

const started = vi.fn()
class FakeAudio {
  state = 'running'
  currentTime = 0
  destination = {}
  createOscillator = () => ({ frequency: { value: 0 }, connect: (node: unknown) => node, start: started, stop: () => {} })
  createGain = () => ({ gain: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} }, connect: () => {} })
}

const store = (endsAt: number | null) => {
  const saved = firstSaved()
  localStorage.setItem(POMODORO_KEY, JSON.stringify({ ...saved, timer: { ...saved.timer, endsAt } }))
}
const start = (ms: number) => {
  const endsAt = Date.now() + ms
  store(endsAt)
  scheduleChime(endsAt)
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('AudioContext', FakeAudio)
  started.mockClear()
  setMuted(false)
  unlockSound()
})
afterEach(() => {
  scheduleChime(null)
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('timer chime', () => {
  it('rings once, when the interval ends', () => {
    start(60_000)
    vi.advanceTimersByTime(59_999)
    expect(started).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(started).toHaveBeenCalledTimes(3)
  })

  it('still rings when the card redraws at zero before the chime is due to run', () => {
    render(createElement(PomodoroCard))
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    act(() => void vi.advanceTimersByTime(25 * 60_000 - 100))
    // The clock reaches the end while the chime's own timer has not run yet.
    vi.setSystemTime(Date.now() + 100)
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    act(() => void vi.advanceTimersByTime(100))
    expect(started).toHaveBeenCalledTimes(3)
  })

  it('stays quiet when cancelled, muted, or paused in another tab', () => {
    start(60_000)
    scheduleChime(null)
    vi.advanceTimersByTime(60_000)

    setMuted(true)
    start(60_000)
    vi.advanceTimersByTime(60_000)

    setMuted(false)
    start(60_000)
    store(null)
    vi.advanceTimersByTime(60_000)
    expect(started).not.toHaveBeenCalled()
  })
})
