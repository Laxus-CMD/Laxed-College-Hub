import { describe, expect, it, vi } from 'vitest'
import { Capture, aheadOf, eventsOf, finished, keepPencil } from './capture'

const ev = (x: number, y = 0, more: Partial<PointerEvent> = {}) => ({ clientX: x, clientY: y, pointerType: 'pen', ...more }) as PointerEvent
const place = (e: PointerEvent): [number, number] => [e.clientX, e.clientY]

describe('what a pen reports', () => {
  it('a pressure of nothing is not half pressed: it goes on as it was', () => {
    const c = new Capture(1, true)
    c.add({ x: 0, y: 0, pressure: 0.2, at: 0 })
    c.add({ x: 10, y: 0, pressure: 0.2, at: 8 })
    c.add({ x: 20, y: 0, pressure: 0, at: 16 })
    expect(c.pts.at(-1)).toBeCloseTo(0.2)
  })

  it('a pen that says how hard only after a moment starts that hard', () => {
    const c = new Capture(1, true)
    c.add({ x: 0, y: 0, pressure: 0, at: 0 })
    c.add({ x: 10, y: 0, pressure: 0.9, at: 8 })
    expect(c.pts[2]).toBe(0.9)
  })

  it('a jump in pressure comes in over a few reports', () => {
    const c = new Capture(1, true)
    for (let i = 0; i < 12; i++) c.add({ x: i * 5, y: 0, pressure: i < 2 ? 0.2 : 0.8, at: i * 8 })
    expect(c.pts[8]!).toBeLessThan(0.6)
    expect(c.pts.at(-1)!).toBeGreaterThan(0.75)
  })

  it('a mouse or finger draws one even width, whatever it claims', () => {
    const c = new Capture(1, false)
    for (const [i, pressure] of [0, 1, 0.3].entries()) c.add({ x: i * 9, y: 0, pressure, at: i * 8 })
    expect(c.pts.filter((_, i) => i % 3 === 2)).toEqual([0.5, 0.5, 0.5])
  })

  it('evens out the shaking of the sensor, by less than a pixel, and leaves fast points and corners alone', () => {
    const shaky = new Capture(1, true)
    for (let i = 0; i < 30; i++) shaky.add({ x: i * 1.5, y: i % 2 ? 0.4 : -0.4, pressure: 0.5, at: i * 4 })
    const ys = shaky.pts.filter((_, i) => i % 3 === 1).slice(1, -1)
    expect(Math.max(...ys.map(Math.abs))).toBeLessThan(0.1)
    const corner = new Capture(1, true)
    for (const [i, [x, y]] of ([[0, 0], [2, 0], [2, 2], [2, 4]] as const).entries()) corner.add({ x, y, pressure: 0.5, at: i * 4 })
    expect(corner.pts.slice(3, 5)).toEqual([2, 0])
    const fast = new Capture(1, true)
    for (const [i, [x, y]] of ([[0, 0], [9, 4], [18, 0]] as const).entries()) fast.add({ x, y, pressure: 0.5, at: i * 4 })
    expect(fast.pts.slice(3, 5)).toEqual([9, 4])
  })
})

describe('events a browser may not have', () => {
  it('uses the event itself where there is no list, or an empty one', () => {
    const e = ev(5)
    expect(eventsOf(e)).toEqual([e])
    expect(eventsOf(Object.assign(ev(5), { getCoalescedEvents: () => [] }))).toHaveLength(1)
  })
  it('adds the event when its own list stops short of it', () => {
    const e = Object.assign(ev(5), { getCoalescedEvents: () => [ev(3), ev(4)] })
    expect(eventsOf(e).map((x) => x.clientX)).toEqual([3, 4, 5])
  })
  it('trusts a guess only a little way ahead, and the same way', () => {
    const pts = [0, 0, 0.5, 4, 0, 0.5, 8, 0, 0.5, 12, 0, 0.5]
    const guess = (...list: PointerEvent[]) => aheadOf(Object.assign(ev(12), { getPredictedEvents: () => list }), pts, place)
    expect(guess(ev(15))).toEqual([15, 0, 0.5])
    expect(guess(ev(90))).toEqual([])
    expect(guess(ev(6))).toEqual([])
    expect(aheadOf(ev(12), pts, place)).toEqual([])
  })
})

it('a light tap is a dot that can be seen', () => {
  expect(finished([5, 5, 0.02, 5.3, 5, 0.1], 3, 1)).toEqual([5, 5, 0.4])
})

it('keeps the Pencil from becoming text or a click while writing, and only then', () => {
  const el = document.createElement('div')
  let writing = true
  const stop = keepPencil(el, () => writing, () => false)
  const touch = (touchType: string) => {
    const e = Object.assign(new Event('touchstart', { cancelable: true, bubbles: true }), { changedTouches: [{ touchType }] })
    const spy = vi.spyOn(e, 'preventDefault')
    el.dispatchEvent(e)
    return spy.mock.calls.length
  }
  expect(touch('stylus')).toBe(1)
  expect(touch('direct')).toBe(0)
  writing = false
  expect(touch('stylus')).toBe(0)
  stop()
  writing = true
  expect(touch('stylus')).toBe(0)
})
