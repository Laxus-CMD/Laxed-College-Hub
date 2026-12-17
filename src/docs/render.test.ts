import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Capture } from './capture'
import type { Stroke } from './ink'
import { LiveStroke } from './render'
import { trace } from './stroke'

/** A path that only remembers the shapes it was given, as polygons. */
class Path {
  shapes: [number, number][][] = []
  moveTo(x: number, y: number) { this.shapes.push([[x, y]]) }
  lineTo(x: number, y: number) { this.shapes.at(-1)!.push([x, y]) }
  quadraticCurveTo(a: number, b: number, x: number, y: number) {
    const [p, q] = this.shapes.at(-1)!.at(-1)!
    for (let k = 1; k <= 6; k++) {
      const [t, u] = [k / 6, 1 - k / 6]
      this.lineTo(u * u * p + 2 * u * t * a + t * t * x, u * u * q + 2 * u * t * b + t * t * y)
    }
  }
  closePath() {}
  addPath(p: Path) { this.shapes.push(...p.shapes) }
}
/** Whether a nonzero fill of these shapes covers the place. */
function covers(shapes: [number, number][][], x: number, y: number): boolean {
  let turns = 0
  for (const s of shapes)
    s.forEach(([ax, ay], i) => {
      const [bx, by] = s[(i + 1) % s.length]!
      if (ay <= y === by <= y) return
      if (ax + ((y - ay) / (by - ay)) * (bx - ax) > x) turns += by > ay ? 1 : -1
    })
  return turns !== 0
}
function canvas() {
  const c = {
    canvas: { width: 800, height: 600 }, m: { a: 1, d: 1, e: 0, f: 0 }, cleared: [] as number[][], drawn: [] as [number, number][][],
    getTransform: () => c.m, setTransform() {}, save() {}, restore() {}, beginPath() {}, rect() {}, clip() {},
    clearRect: (...r: number[]) => void c.cleared.push(r),
    fill: (p: Path) => void (c.drawn = p.shapes),
  }
  return c
}
beforeEach(() => void vi.stubGlobal('Path2D', Path))
afterEach(() => void vi.unstubAllGlobals())

const write = (pressure: (i: number) => number, each: (s: Stroke, hand: Capture, i: number) => void) => {
  const hand = new Capture(1, true)
  const s: Stroke = { id: 'a', tool: 'pen', color: '#000000', size: 4, pts: hand.pts }
  for (let i = 0; i < 300; i++) {
    hand.add({ x: 60 + i * 2, y: 300 + Math.sin(i / 9) * 60, pressure: pressure(i), at: i * 4 })
    each(s, hand, i)
  }
  return s
}

it.each([
  ['an even pen', () => 0.5],
  ['a pen that presses more and less', (i: number) => 0.5 + 0.4 * Math.sin(i / 20)],
  ['a pen that says how hard only after a while', (i: number) => (i < 7 ? 0 : 0.9)],
  ['a pen that never says', () => 0],
])('painted bit by bit, the stroke of %s is the whole stroke', (_name, pressure) => {
  const c = canvas()
  const live = new LiveStroke()
  const s = write(pressure, (stroke, hand, i) => {
    if (i % 5 === 0 || i === 299) live.paint(c as never, stroke, hand.settled)
  })
  live.again()
  live.paint(c as never, s, s.pts.length / 3 - 2)
  const t = trace(s.pts, s.size)
  // The round end at the start, seen from behind it.
  const [ux, uy, len] = [t[0]! - t[3]!, t[1]! - t[4]!, Math.hypot(t[3]! - t[0]!, t[4]! - t[1]!)]
  expect([0.85, 1.2].map((k) => covers(c.drawn, t[0]! + (ux / len) * t[2]! * k, t[1]! + (uy / len) * t[2]! * k))).toEqual([true, false])
  for (let i = 3; i < t.length - 3; i += 15) {
    const [dx, dy] = [t[i + 3]! - t[i - 3]!, t[i + 4]! - t[i - 2]!]
    const [nx, ny] = [(-dy / Math.hypot(dx, dy)) * t[i + 2]!, (dx / Math.hypot(dx, dy)) * t[i + 2]!]
    // As wide as it should be there, on both sides, and no wider.
    expect([-1.2, -0.85, 0, 0.85, 1.2].map((k) => covers(c.drawn, t[i]! + nx * k, t[i + 1]! + ny * k))).toEqual([false, true, true, true, false])
  }
})

it('clears only around what is new, and all of it when the view has moved', () => {
  const c = canvas()
  const live = new LiveStroke()
  write(() => 0.5, (s, hand, i) => {
    c.cleared = []
    if (i === 200) c.m = { a: 1, d: 1, e: -100, f: -50 }
    live.paint(c as never, s, hand.settled)
    const [, , w, h] = c.cleared[0]!
    if (i === 0 || i === 200) expect([w, h]).toEqual([800, 600])
    else expect(w! * h!).toBeLessThan(800 * 60)
  })
})
