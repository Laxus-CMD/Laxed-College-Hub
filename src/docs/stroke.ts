/**
 * The shape of a stroke. Pure geometry: no DOM, no storage.
 *
 * A stroke is a curve through its points with a round tip drawn along it. What it looks like depends only on where the
 * points are, never on how many there are: that is what lets a finished stroke be thinned out, or come from a pen that
 * reports slowly, and still look like the one that was being drawn.
 */

type Pt = [number, number]
/** Flat x, y, radius triples, close enough together to be joined by short curves. */
type Trace = number[]

/** Where the outline goes. A canvas path and an SVG path are both one of these. */
export interface Pencil {
  moveTo(x: number, y: number): void
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void
  lineTo(x: number, y: number): void
  closePath(): void
}

/** Half the width of the line at a pressure. Half pressed is exactly the size that was chosen. */
export const radiusAt = (size: number, pressure: number): number => Math.max(0.05, size * (0.5 - 0.6 * (0.5 - (pressure >= 0 ? Math.min(1, pressure) : 0))))

/** How far, in page units, short curves may be from the true one. */
const FLAT = 0.02
const MAX_STEPS = 32
const DEGREE = Math.PI / 180

/** How far the line turns at point `i`, from 0 to pi. Its ends do not turn. */
function turnAt(p: number[], i: number): number {
  if (i <= 0 || i * 3 + 3 >= p.length) return 0
  const [ax, ay] = [p[i * 3]! - p[i * 3 - 3]!, p[i * 3 + 1]! - p[i * 3 - 2]!]
  const [bx, by] = [p[i * 3 + 3]! - p[i * 3]!, p[i * 3 + 4]! - p[i * 3 + 1]!]
  return Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by))
}

/**
 * Whether point `i` is a corner: the curve stops there and starts again, instead of swinging round it. A corner turns all
 * at once, where a round letter written fast turns about as much at each of its points. A very sharp turn between two long
 * pieces is one too.
 */
function corner(p: number[], i: number, size: number): boolean {
  const turn = turnAt(p, i)
  if (turn < 50 * DEGREE) return false
  if (Math.max(turnAt(p, i - 1), turnAt(p, i + 1)) < turn * 0.35) return true
  const leg = (k: number) => Math.hypot(p[k * 3 + 3]! - p[k * 3]!, p[k * 3 + 4]! - p[k * 3 + 1]!)
  return turn > 100 * DEGREE && Math.min(leg(i - 1), leg(i)) > Math.max(6, size * 2)
}

/** The direction and speed of the curve at point `i`, for the piece from `i` to `i + 1` (`side` 1) or the one before it (-1).
 * Centripetal Catmull-Rom: the one kind that neither loops nor overshoots however unevenly the points are spaced. */
function tangent(p: number[], i: number, side: 1 | -1): Pt {
  const [x, y] = [p[i * 3]!, p[i * 3 + 1]!]
  const [ax, ay, bx, by] = [x - p[i * 3 - 3]!, y - p[i * 3 - 2]!, p[i * 3 + 3]! - x, p[i * 3 + 4]! - y]
  const [a, b] = [Math.sqrt(Math.hypot(ax, ay)) || 1e-6, Math.sqrt(Math.hypot(bx, by)) || 1e-6]
  const k = side === 1 ? b : a
  return [k * (ax / a - (ax + bx) / (a + b) + bx / b), k * (ay / a - (ay + by) / (a + b) + by / b)]
}

/** Points on the same spot say nothing about direction: one is kept, pressed as hard as the hardest of them. */
export function distinct(pts: number[]): number[] {
  const out = pts.slice(0, 3)
  for (let i = 3; i < pts.length; i += 3) {
    const n = out.length
    if (Math.abs(pts[i]! - out[n - 3]!) < 1e-3 && Math.abs(pts[i + 1]! - out[n - 2]!) < 1e-3) out[n - 1] = Math.max(out[n - 1]!, pts[i + 2]!)
    else out.push(pts[i]!, pts[i + 1]!, pts[i + 2]!)
  }
  return out
}

/** Adds the curve from point `i` to the next one to `out`, without its first point. `p` has distinct points only. */
export function piece(p: number[], i: number, size: number, out: Trace): void {
  const n = p.length / 3
  const [x0, y0, x1, y1] = [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 3]!, p[i * 3 + 4]!]
  const [r0, r1] = [radiusAt(size, p[i * 3 + 2]!), radiusAt(size, p[i * 3 + 5]!)]
  const [dx, dy] = [x1 - x0, y1 - y0]
  const open = i === 0 || corner(p, i, size)
  const shut = i + 2 >= n || corner(p, i + 1, size)
  let a: Pt = open ? [dx, dy] : tangent(p, i, 1)
  let b: Pt = shut ? [dx, dy] : tangent(p, i + 1, -1)
  // A free end just follows on from the other one.
  if (open && !shut) a = [1.5 * dx - 0.5 * b[0], 1.5 * dy - 0.5 * b[1]]
  else if (shut && !open) b = [1.5 * dx - 0.5 * a[0], 1.5 * dy - 0.5 * a[1]]
  // Second differences of the Bezier curve say how many straight steps it takes to look smooth.
  const bend = Math.max(Math.hypot(dx - (2 * a[0] + b[0]) / 3, dy - (2 * a[1] + b[1]) / 3), Math.hypot(dx - (a[0] + 2 * b[0]) / 3, dy - (a[1] + 2 * b[1]) / 3))
  const steps = Math.max(1, Math.min(MAX_STEPS, Math.ceil(Math.sqrt((0.75 * bend) / FLAT))))
  for (let k = 1; k < steps; k++) {
    const t = k / steps
    const [t2, t3] = [t * t, t * t * t]
    const [h1, h2, h3] = [t3 - 2 * t2 + t, 3 * t2 - 2 * t3, t3 - t2]
    out.push(x0 + h1 * a[0] + h2 * dx + h3 * b[0], y0 + h1 * a[1] + h2 * dy + h3 * b[1], r0 + (r1 - r0) * t)
  }
  out.push(x1, y1, r1)
}

/** The whole curve. */
export function trace(pts: number[], size: number): Trace {
  const p = distinct(pts)
  if (!p.length) return []
  const out: Trace = [p[0]!, p[1]!, radiusAt(size, p[2]!)]
  for (let i = 0; i + 1 < p.length / 3; i++) piece(p, i, size, out)
  return out
}

/** Part of a circle about a point, in curves that touch the true circle. */
function cap(to: Pencil, x: number, y: number, r: number, from: number, sweep = Math.PI): void {
  const turns = Math.max(1, Math.ceil(sweep / (Math.PI / 4) - 0.01))
  const out = r / Math.cos(sweep / turns / 2)
  for (let k = 0; k < turns; k++) {
    const mid = from + ((k + 0.5) * sweep) / turns
    const end = from + ((k + 1) * sweep) / turns
    to.quadraticCurveTo(x + Math.cos(mid) * out, y + Math.sin(mid) * out, x + Math.cos(end) * r, y + Math.sin(end) * r)
  }
}

/**
 * The outline of a round tip drawn along a curve. Where the line turns more tightly than it is wide, its inner edge would
 * fold back on itself and leave a nick, so the outline ends there with a round cap and another begins. All of them go the
 * same way round, so filling them together (nonzero) has neither holes nor seams.
 */
export function outline(t: Trace, to: Pencil): void {
  const n = t.length / 3
  if (!n) return
  if (n === 1) {
    const [x, y, r] = t as [number, number, number]
    to.moveTo(x + r, y)
    cap(to, x, y, r, 0, 2 * Math.PI)
    return to.closePath()
  }
  const way = (i: number) => Math.atan2(t[i * 3 + 4]! - t[i * 3 + 1]!, t[i * 3 + 3]! - t[i * 3]!)
  const long = (i: number) => Math.hypot(t[i * 3 + 3]! - t[i * 3]!, t[i * 3 + 4]! - t[i * 3 + 1]!)
  /** How far the edge leans between two points because the line gets wider there. */
  const lean = (i: number) => Math.asin(Math.max(-0.9, Math.min(0.9, (t[i * 3 + 5]! - t[i * 3 + 2]!) / (long(i) || 1e-9))))
  let start = 0
  /** The direction of the edge at each point since `start`. */
  let turns = [way(0)]
  let [a, la] = [turns[0]!, long(0)]
  const close = (end: number) => {
    const leans = [lean(start)]
    for (let i = start + 1; i < end; i++) leans.push((lean(i - 1) + lean(i)) / 2)
    leans.push(lean(end - 1))
    const at = (i: number, side: number): Pt => {
      const d = turns[i - start]! + side * (Math.PI / 2 + leans[i - start]!)
      const r = t[i * 3 + 2]!
      return [t[i * 3]! + Math.cos(d) * r, t[i * 3 + 1]! + Math.sin(d) * r]
    }
    const edge = (from: number, last: number, by: number, side: number) => {
      for (let i = from + by; i !== last; i += by) {
        const [p, q] = [at(i, side), at(i + by, side)]
        if (i + by === last) to.quadraticCurveTo(p[0], p[1], q[0], q[1])
        else to.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2)
      }
      if (from + by === last) to.lineTo(...at(last, side))
    }
    to.moveTo(...at(start, -1))
    edge(start, end, 1, -1)
    cap(to, t[end * 3]!, t[end * 3 + 1]!, t[end * 3 + 2]!, turns[end - start]! - Math.PI / 2 - leans[end - start]!, Math.PI + 2 * leans[end - start]!)
    edge(end, start, -1, 1)
    cap(to, t[start * 3]!, t[start * 3 + 1]!, t[start * 3 + 2]!, turns[0]! + Math.PI / 2 + leans[0]!, Math.PI - 2 * leans[0]!)
    to.closePath()
  }
  for (let i = 1; i < n - 1; i++) {
    const [b, lb] = [way(i), long(i)]
    let turn = b - a
    if (turn > Math.PI) turn -= 2 * Math.PI
    else if (turn < -Math.PI) turn += 2 * Math.PI
    if (Math.abs(turn) > 0.7 || t[i * 3 + 2]! * Math.tan(Math.abs(turn) / 2) > Math.min(la, lb) / 2) {
      turns.push(a)
      close(i)
      start = i
      turns = [b]
    } else turns.push(a + turn / 2)
    a = b
    la = lb
  }
  turns.push(a)
  close(n - 1)
}

/** How far a point is from the nearest part of a run of the curve, squared. */
function away(x: number, y: number, t: Trace): number {
  let best = Infinity
  for (let i = 3; i < t.length; i += 3) {
    const [ax, ay] = [t[i - 3]!, t[i - 2]!]
    const [dx, dy] = [t[i]! - ax, t[i + 1]! - ay]
    const l = dx * dx + dy * dy
    const k = l === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l))
    best = Math.min(best, (x - ax - k * dx) ** 2 + (y - ay - k * dy) ** 2)
  }
  return best
}

/**
 * Leaves out points a finished stroke can do without. It is checked against the curve that will be drawn, both ways: every
 * point left out is within `tolerance` of it, and it goes nowhere the pen did not. Points come back until that is so.
 */
export function thin(pts: number[], size: number, tolerance: number, rough: (pts: number[]) => number[]): number[] {
  const all = distinct(pts)
  const n = all.length / 3
  if (n < 4) return all
  const some = rough(all)
  const keep: number[] = []
  for (let i = 0, j = 0; i < n && j < some.length; i++) {
    if (all[i * 3] !== some[j] || all[i * 3 + 1] !== some[j + 1]) continue
    keep.push(i)
    j += 3
  }
  if (keep[0] !== 0 || keep.at(-1) !== n - 1) return all
  const limit = tolerance * tolerance
  const pick = (list: number[]) => list.flatMap((i) => [all[i * 3]!, all[i * 3 + 1]!, all[i * 3 + 2]!])
  let list = keep
  for (let round = 0; round < 16; round++) {
    const p = pick(list)
    const next: number[] = []
    let good = true
    for (let k = 0; k + 1 < list.length; k++) {
      const [a, b] = [list[k]!, list[k + 1]!]
      next.push(a)
      if (b - a < 2) continue
      const run: Trace = [p[k * 3]!, p[k * 3 + 1]!, 0]
      piece(p, k, size, run)
      let [far, worst] = [0, limit]
      for (let i = a + 1; i < b; i++) {
        const d = away(all[i * 3]!, all[i * 3 + 1]!, run)
        if (d > worst) [far, worst] = [i, d]
      }
      if (!far) {
        const raw = all.slice(a * 3, b * 3 + 3)
        for (let j = 3; j < run.length - 3; j += 3) if (away(run[j]!, run[j + 1]!, raw) > limit) far = (a + b) >> 1
      }
      if (far) {
        good = false
        next.push(far)
      }
    }
    next.push(list.at(-1)!)
    if (good) return p
    list = next
  }
  return all
}
