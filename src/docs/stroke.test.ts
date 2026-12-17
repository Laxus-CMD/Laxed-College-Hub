import { describe, expect, it } from 'vitest'
import { shapePoints } from './board'
import { PRESSURE_STEP, simplify } from './ink'
import { outline, radiusAt, thin, trace, type Pencil } from './stroke'

/** Loops like joined-up writing, reported this many times over. */
const loops = (n: number, w = 14) =>
  Array.from({ length: n + 1 }, (_, i) => (i / n) * 18).flatMap((t) => [50 + t * w * 0.3 + Math.sin(t) * w * 0.5, 50 + Math.cos(t) * w, 0.5 + 0.2 * Math.sin(t / 2)])

/** The furthest any place on `a` is from the curve `b`. */
function apart(a: number[], b: number[]): number {
  let most = 0
  for (let i = 0; i < a.length; i += 3) {
    let near = Infinity
    for (let j = 3; j < b.length; j += 3) {
      const [dx, dy] = [b[j]! - b[j - 3]!, b[j + 1]! - b[j - 2]!]
      const k = Math.max(0, Math.min(1, ((a[i]! - b[j - 3]!) * dx + (a[i + 1]! - b[j - 2]!) * dy) / (dx * dx + dy * dy || 1)))
      near = Math.min(near, Math.hypot(a[i]! - b[j - 3]! - k * dx, a[i + 1]! - b[j - 2]! - k * dy))
    }
    most = Math.max(most, near)
  }
  return most
}

function drawn(t: number[]) {
  const all: [number, number][] = []
  let pieces = 0
  const to: Pencil = {
    moveTo: (x, y) => (pieces++, void all.push([x, y])),
    lineTo: (x, y) => void all.push([x, y]),
    quadraticCurveTo: (_a, _b, x, y) => void all.push([x, y]),
    closePath() {},
  }
  outline(t, to)
  return { all, pieces }
}

describe('the shape of a stroke', () => {
  it('is the same from a slow pen and a fast one', () => {
    expect(apart(trace(loops(90), 3), trace(loops(720), 3))).toBeLessThan(0.35)
  })

  it('goes through every point it was given', () => {
    const pts = loops(60)
    expect(apart(pts, trace(pts, 3))).toBeLessThan(0.001)
  })

  it('keeps a corner a corner: a rectangle stays inside its own edges', () => {
    const t = trace(shapePoints('rect', [10, 10], [110, 80]), 3)
    for (let i = 0; i < t.length; i += 3) {
      expect(t[i]!).toBeGreaterThanOrEqual(9.99)
      expect(t[i]!).toBeLessThanOrEqual(110.01)
      expect(t[i + 1]!).toBeGreaterThanOrEqual(9.99)
      expect(t[i + 1]!).toBeLessThanOrEqual(80.01)
    }
  })

  it('keeps the tip of a small sharp letter', () => {
    const v: number[] = []
    for (let i = 0; i <= 5; i++) v.push(i * 0.8, i * 1.6, 0.5)
    for (let i = 1; i <= 5; i++) v.push(4 + i * 0.8, 8 - i * 1.6, 0.5)
    const t = trace(v, 1.2)
    expect(Math.max(...t.filter((_, i) => i % 3 === 1))).toBeCloseTo(8, 1)
  })

  it('is as wide as was chosen when nothing presses, all the way', () => {
    expect(radiusAt(3, 0.5)).toBe(1.5)
    expect(new Set(trace([0, 0, 0.5, 10, 4, 0.5, 20, 0, 0.5], 3).filter((_, i) => i % 3 === 2))).toEqual(new Set([1.5]))
  })

  it('never strays from the line by more than the tip', () => {
    const t = trace(loops(200, 5), 12)
    const { all } = drawn(t)
    expect(apart(all.flatMap(([x, y]) => [x, y, 0]), t)).toBeLessThan(radiusAt(12, 0.72) * 1.05)
  })

  it.each([
    ['nothing', [], 0],
    ['one point', [5, 5, 0.5], 1],
    ['the same point many times', [5, 5, 0.1, 5, 5, 0.9, 5, 5, 0.2], 1],
    ['there and back again', [0, 0, 0.5, 20, 0, 0.5, 0, 0, 0.5], 2],
  ])('draws %s without a broken number', (_name, pts, pieces) => {
    const d = drawn(trace(pts, 3))
    expect(d.pieces).toBe(pieces)
    expect(d.all.flat().every(Number.isFinite)).toBe(true)
  })
})

describe('thinning', () => {
  const rough = (p: number[]) => simplify(p, 0.3, PRESSURE_STEP)
  it('leaves out most points of a fast pen and moves the line by less than can be seen', () => {
    const pts = loops(720)
    const few = thin(pts, 3, 0.12, rough)
    expect(few.length).toBeLessThan(pts.length / 2)
    expect(apart(pts, trace(few, 3))).toBeLessThan(0.13)
    expect(apart(trace(few, 3), pts)).toBeLessThan(0.2)
  })
  it('keeps both ends exactly', () => {
    const pts = loops(300)
    const few = thin(pts, 3, 0.12, rough)
    expect(few.slice(0, 3)).toEqual(pts.slice(0, 3))
    expect(few.slice(-3)).toEqual(pts.slice(-3))
  })
})
