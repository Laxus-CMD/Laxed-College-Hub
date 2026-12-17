import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PenRest } from './penRest'

beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }))
afterEach(() => void vi.useRealTimers())

it('waits until the pen has rested, and does the work once', () => {
  const run = vi.fn()
  const r = new PenRest(300)
  for (let i = 0; i < 5; i++) {
    r.later(run, () => false)
    vi.advanceTimersByTime(200)
  }
  expect(run).not.toHaveBeenCalled()
  vi.advanceTimersByTime(101)
  expect(run).toHaveBeenCalledTimes(1)
  expect(r.waiting).toBe(false)
})

it('never in the middle of a stroke, but not put off for ever either', () => {
  const run = vi.fn()
  const r = new PenRest(300, 2000)
  let busy = true
  r.later(run, () => busy)
  vi.advanceTimersByTime(1500)
  expect(run).not.toHaveBeenCalled()
  vi.advanceTimersByTime(700)
  expect(run).toHaveBeenCalledTimes(1)
  r.later(run, () => busy)
  vi.advanceTimersByTime(600)
  busy = false
  vi.advanceTimersByTime(61)
  expect(run).toHaveBeenCalledTimes(2)
})

it('does not wait at all once the app is out of sight', () => {
  const run = vi.fn()
  const r = new PenRest(300)
  r.later(run, () => true)
  const see = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  r.later(run, () => true)
  expect(run).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(5000)
  expect(run).toHaveBeenCalledTimes(1)
  see.mockRestore()
})

it('can be called off', () => {
  const run = vi.fn()
  const r = new PenRest(300)
  r.later(run, () => false)
  r.cancel()
  vi.advanceTimersByTime(5000)
  expect(run).not.toHaveBeenCalled()
})
