import { boundsOf, simplify, strokesHit, transformStroke, type Affine, type Box, type Page, type Stroke } from './ink'
import { MAX_COORD, MAX_TEXT_SIZE, MIN_BOX, MIN_TEXT_SIZE, type PageObject } from './objects'

/** A whiteboard without a screen: where the student is looking, what is where, shapes, and undo. Pure. */

// --- Looking around ------------------------------------------------------------------

/** The board point at the top left of the screen, and how many pixels one board unit takes. */
export interface Camera {
  x: number
  y: number
  z: number
}
export const MIN_ZOOM = 0.1
export const MAX_ZOOM = 6
/** How far from the middle a board goes. Stored objects must stay inside `MAX_COORD`. */
export const REACH = 9000

const between = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
export const clampZoom = (z: number): number => between(z, MIN_ZOOM, MAX_ZOOM)

/** Zooms with the point under the fingers or pointer staying where it is. */
export function zoomAt(c: Camera, z: number, sx: number, sy: number): Camera {
  const next = clampZoom(z)
  return { x: c.x + sx / c.z - sx / next, y: c.y + sy / c.z - sy / next, z: next }
}

/** Keeps the middle of the screen on the board, so nobody gets lost in the empty part. */
export function keepNear(c: Camera, w: number, h: number): Camera {
  return { z: c.z, x: between(c.x + w / 2 / c.z, -REACH, REACH) - w / 2 / c.z, y: between(c.y + h / 2 / c.z, -REACH, REACH) - h / 2 / c.z }
}

/** The view that shows all of a box, with room around it. Small things are not blown up. */
export function fitTo(b: Box | null, w: number, h: number, room = 72): Camera {
  if (!b) return { x: -w / 2, y: -h / 2, z: 1 }
  const z = between(Math.min((w - room * 2) / Math.max(b.w, 1), (h - room * 2) / Math.max(b.h, 1)), MIN_ZOOM, 1)
  return { z, x: b.x + b.w / 2 - w / 2 / z, y: b.y + b.h / 2 - h / 2 / z }
}

/** Dots that keep their distance on screen at any zoom: as one grid gets tight, a wider one takes over. */
export function dotGrid(z: number): { step: number; fade: number } {
  let step = 32
  while (step * z < 22) step *= 2
  while (step * z >= 44) step /= 2
  // Every other dot fades out before it would be too close to the next.
  return { step, fade: between((step * z - 22) / 12, 0, 1) }
}

// --- What is where --------------------------------------------------------------------

export const STICKY_PAD = 16
export const STICKY_COLORS = [
  { value: '#fde68a', name: 'Yellow' },
  { value: '#fbcfe8', name: 'Pink' },
  { value: '#bfdbfe', name: 'Blue' },
  { value: '#bbf7d0', name: 'Green' },
  { value: '#ddd6fe', name: 'Purple' },
] as const

export function heightOf(o: PageObject): number {
  if (o.kind === 'image') return o.h
  const lines = o.text.split('\n').length
  const text = o.h ?? lines * o.size * 1.25 + (o.fill ? STICKY_PAD * 2 : 0)
  return o.fill ? Math.max(o.w, text) : text
}
export const boxOf = (o: PageObject): Box => ({ x: o.x, y: o.y, w: o.w, h: heightOf(o) })

const strokeBoxes = new WeakMap<Stroke, Box>()
export function strokeBox(s: Stroke): Box {
  let b = strokeBoxes.get(s)
  if (!b) strokeBoxes.set(s, (b = boundsOf([s]) ?? { x: 0, y: 0, w: 0, h: 0 }))
  return b
}

export function union(boxes: Box[]): Box | null {
  if (!boxes.length) return null
  const x = Math.min(...boxes.map((b) => b.x))
  const y = Math.min(...boxes.map((b) => b.y))
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y }
}
export const touches = (a: Box, b: Box): boolean => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h
const inside = (b: Box, x: number, y: number) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h

export interface Scene {
  strokes: Stroke[]
  objects: PageObject[]
}

export const contentBox = (s: Scene): Box | null => union([...s.strokes.map(strokeBox), ...s.objects.map(boxOf)])

/** Strokes the eraser touches. Far ones are ruled out by their box, so a full board erases as fast as an empty one. */
export function eraseHits(strokes: Stroke[], x: number, y: number, r: number): Set<string> {
  const near = { x: x - r, y: y - r, w: r * 2, h: r * 2 }
  return strokesHit(strokes.filter((s) => touches(strokeBox(s), near)), x, y, r)
}

/** What a tap lands on: ink is above notes and pictures, and the last one made is on top. */
export function pickAt(s: Scene, x: number, y: number, r: number): string | null {
  const ink = eraseHits(s.strokes, x, y, r)
  if (ink.size) return [...ink].at(-1)!
  return s.objects.findLast((o) => inside(boxOf(o), x, y))?.id ?? null
}

/** Everything that lies completely inside the box someone dragged. */
export const pickIn = (s: Scene, b: Box): Set<string> =>
  new Set([...s.strokes.map((k) => [k.id, strokeBox(k)] as const), ...s.objects.map((o) => [o.id, boxOf(o)] as const)].filter(([, k]) => k.x >= b.x && k.y >= b.y && k.x + k.w <= b.x + b.w && k.y + k.h <= b.y + b.h).map(([id]) => id))

/** How much of the straight piece from a to b is in the box, from 0 to 1. */
function partInside(b: Box, ax: number, ay: number, bx: number, by: number): number {
  let [from, to] = [0, 1]
  for (const [start, step, low, high] of [[ax, bx - ax, b.x, b.x + b.w], [ay, by - ay, b.y, b.y + b.h]] as const) {
    if (step === 0) {
      if (start < low || start > high) return 0
      continue
    }
    const [p, q] = [(low - start) / step, (high - start) / step]
    from = Math.max(from, Math.min(p, q))
    to = Math.min(to, Math.max(p, q))
  }
  return Math.max(0, to - from)
}

/** Strokes with at least half their length in the box, so a word is caught without going round every tail. */
export function pickMost(strokes: Stroke[], b: Box): Set<string> {
  const found = new Set<string>()
  for (const s of strokes) {
    if (!touches(strokeBox(s), b)) continue
    // By length, not by points: those lie closer together where the pen turned or pressed harder.
    let [within, length] = [0, 0]
    for (let i = 3; i < s.pts.length; i += 3) {
      const [ax, ay, bx, by] = [s.pts[i - 3]!, s.pts[i - 2]!, s.pts[i]!, s.pts[i + 1]!]
      const d = Math.hypot(bx - ax, by - ay)
      length += d
      within += d * partInside(b, ax, ay, bx, by)
    }
    if (length ? within * 2 >= length : inside(b, s.pts[0]!, s.pts[1]!)) found.add(s.id)
  }
  return found
}

/** A stored object outside these bounds would be refused when the board is read again, so it never gets there. */
export function keepObject<T extends PageObject>(o: T): T {
  const edge = MAX_COORD - 100
  return { ...o, x: between(o.x, -edge, edge - 100), y: between(o.y, -edge, edge - 100) }
}

/** Moves and evenly scales what is chosen. */
export function transformScene(s: Scene, ids: ReadonlySet<string>, m: Affine): Scene {
  const k = m[0]
  return {
    strokes: s.strokes.map((x) => (ids.has(x.id) ? transformStroke(x, m) : x)),
    objects: s.objects.map((o) => {
      if (!ids.has(o.id)) return o
      const at = { x: o.x * k + m[4], y: o.y * k + m[5], w: between(o.w * k, MIN_BOX, 8000) }
      if (o.kind === 'image') return keepObject({ ...o, ...at, h: between(o.h * k, MIN_BOX, 8000) })
      return keepObject({ ...o, ...at, size: between(o.size * k, MIN_TEXT_SIZE, MAX_TEXT_SIZE), ...(o.h ? { h: between(o.h * k, 1, 8000) } : {}) })
    }),
  }
}

/** The part of a whiteboard with something on it, as a sheet that can be shown small or printed. */
const sheets = new WeakMap<Page, Page>()
export function sheetOf(page: Page): Page {
  let sheet = sheets.get(page)
  if (!sheet) {
    const b = contentBox({ strokes: page.strokes, objects: page.objects ?? [] }) ?? { x: 0, y: 0, w: 0, h: 0 }
    const w = Math.max(960, b.w + 120)
    const h = Math.max(640, b.h + 120, w * 0.5)
    const dx = (w - b.w) / 2 - b.x
    const dy = (h - b.h) / 2 - b.y
    const moved = { strokes: page.strokes.map((s) => transformStroke(s, [1, 0, 0, 1, dx, dy])), objects: (page.objects ?? []).map((o) => ({ ...o, x: o.x + dx, y: o.y + dy })) }
    // Without its dots: on a wide board there would be a hundred thousand of them to draw, too small to see.
    sheets.set(page, (sheet = { ...page, ...moved, template: 'blank', size: { w, h } }))
  }
  return sheet
}

// --- Shapes ---------------------------------------------------------------------------

export const SHAPES = ['line', 'arrow', 'rect', 'ellipse'] as const
export type Shape = (typeof SHAPES)[number]
type Pt = [number, number]

/** Points along straight edges. The pressure barely changes: enough to be read as a pen's, so the line keeps one width. */
function along(corners: Pt[]): number[] {
  const out: number[] = []
  const put = ([x, y]: Pt) => out.push(x, y, out.length % 2 ? 0.51 : 0.5)
  corners.forEach((a, i) => {
    put(a)
    const b = corners[i + 1]
    if (!b) return
    const n = Math.min(400, Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1]) / 5))
    for (let j = 1; j < n; j++) put([a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n])
    // The corner itself, twice over, so smoothing does not round it off.
    put(b)
    put(b)
  })
  return out
}

/** A shape drawn from one corner to the other, as ink: it erases, moves and prints like any stroke. */
export function shapePoints(shape: Shape, a: Pt, b: Pt, even = false): number[] {
  let [x, y] = b
  if (even) {
    const [dx, dy] = [x - a[0], y - a[1]]
    if (shape === 'line' || shape === 'arrow') {
      // To the nearest 15 degrees.
      const t = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * (Math.PI / 12)
      const d = Math.hypot(dx, dy)
      ;[x, y] = [a[0] + Math.cos(t) * d, a[1] + Math.sin(t) * d]
    } else {
      const d = Math.max(Math.abs(dx), Math.abs(dy))
      ;[x, y] = [a[0] + d * (Math.sign(dx) || 1), a[1] + d * (Math.sign(dy) || 1)]
    }
  }
  if (shape === 'line') return along([a, [x, y]])
  if (shape === 'arrow') {
    const d = Math.hypot(x - a[0], y - a[1])
    const t = Math.atan2(y - a[1], x - a[0])
    const wing = between(d * 0.28, 8, 26)
    const at = (turn: number): Pt => [x - Math.cos(t + turn) * wing, y - Math.sin(t + turn) * wing]
    return along([a, [x, y], at(0.5), [x, y], at(-0.5)])
  }
  if (shape === 'rect') return along([a, [x, a[1]], [x, y], [a[0], y], a])
  const [cx, cy, rx, ry] = [(a[0] + x) / 2, (a[1] + y) / 2, Math.abs(x - a[0]) / 2, Math.abs(y - a[1]) / 2]
  const n = between(Math.round((rx + ry) * 1.6), 36, 600)
  const out: number[] = []
  for (let i = 0; i <= n + 2; i++) out.push(cx + rx * Math.cos((i / n) * Math.PI * 2), cy + ry * Math.sin((i / n) * Math.PI * 2), i % 2 ? 0.51 : 0.5)
  return out
}

/** A stroke that was recognised as a shape, from one corner or end to the other. */
export interface Snap {
  shape: Shape
  a: Pt
  b: Pt
}

/** Within a few degrees of level or upright, it is. */
function level(a: Pt, b: Pt): Pt {
  const [dx, dy] = [Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])]
  if (dy < dx * 0.06) return [b[0], a[1]]
  return dx < dy * 0.06 ? [a[0], b[1]] : b
}

/** The shape a rough stroke was meant to be, when the pen is held still at the end of it. Null when it is just writing.
 * How small is too small goes by the screen, so `zoom` matters. */
export function recognise(raw: number[], zoom = 1): Snap | null {
  if (raw.length < 12) return null
  // A hand's small shaking would make any line look long.
  const pts = simplify(raw, 1.5 / zoom)
  const n = pts.length / 3
  const at = (i: number): Pt => [pts[i * 3]!, pts[i * 3 + 1]!]
  const [a, z] = [at(0), at(n - 1)]
  const gap = Math.hypot(z[0] - a[0], z[1] - a[1])
  let [length, area, off] = [0, 0, 0]
  for (let i = 0; i < n; i++) {
    const [p, q] = [at(i), at((i + 1) % n)]
    if (i < n - 1) length += Math.hypot(q[0] - p[0], q[1] - p[1])
    area += (p[0] * q[1] - q[0] * p[1]) / 2
    off = Math.max(off, Math.abs((p[0] - a[0]) * (z[1] - a[1]) - (p[1] - a[1]) * (z[0] - a[0])) / Math.max(gap, 1))
  }
  if (gap > 20 / zoom && length < gap * 1.3 && off < Math.max(6 / zoom, gap * 0.16)) return { shape: 'line', a, b: level(a, z) }
  const b = boundsOf([{ id: '', tool: 'pen', color: '', size: 0, pts }])!
  if (gap > length * 0.2 || Math.min(b.w, b.h) < 24 / zoom) return null
  const full = Math.abs(area) / (b.w * b.h)
  return full > 0.6 ? { shape: full > 0.87 ? 'rect' : 'ellipse', a: [b.x, b.y], b: [b.x + b.w, b.y + b.h] } : null
}

export const snapPoints = (s: Snap): number[] => shapePoints(s.shape, s.a, s.b)

/** Still held, a shape follows the pen: a line by its end, a closed one by growing about its middle. */
export function stretch(s: Snap, from: Pt, to: Pt): Snap {
  if (s.shape === 'line') return { ...s, b: level(s.a, [s.b[0] + to[0] - from[0], s.b[1] + to[1] - from[1]]) }
  const [cx, cy] = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2]
  const k = between(Math.hypot(to[0] - cx, to[1] - cy) / Math.max(8, Math.hypot(from[0] - cx, from[1] - cy)), 0.2, 8)
  const at = ([x, y]: Pt): Pt => [cx + (x - cx) * k, cy + (y - cy) * k]
  return { ...s, a: at(s.a), b: at(s.b) }
}

// --- Undo -----------------------------------------------------------------------------

/** Every step keeps the lists as they were. Nothing in them is ever edited, so a step costs two arrays of references. */
export class BoardHistory {
  private past: Scene[] = []
  private future: Scene[] = []
  private joining: { key: string; until: number } | null = null

  /** Call with the scene before a change. Changes with the same `join` close together are one step, as in typing. */
  record(before: Scene, join?: string, now = Date.now()): void {
    const same = !!join && this.joining?.key === join && now < this.joining.until && !this.future.length
    this.joining = join ? { key: join, until: now + 1200 } : null
    if (same) return
    this.past.push(before)
    if (this.past.length > 200) this.past.shift()
    this.future = []
  }
  /** The scene the last step began from, to come back to with `forget`. */
  get last(): Scene | null {
    return this.past.at(-1) ?? null
  }
  /** Drops every step since that scene, with nothing to redo. False when it is too long ago to know. */
  forget(since: Scene): boolean {
    const at = this.past.lastIndexOf(since)
    if (at < 0) return false
    this.past.length = at
    this.future = []
    this.joining = null
    return true
  }
  undo(now: Scene): Scene | null {
    return this.step(this.past, this.future, now)
  }
  redo(now: Scene): Scene | null {
    return this.step(this.future, this.past, now)
  }
  private step(from: Scene[], to: Scene[], now: Scene): Scene | null {
    this.joining = null
    const next = from.pop()
    if (next) to.push(now)
    return next ?? null
  }
  get canUndo(): boolean {
    return this.past.length > 0
  }
  get canRedo(): boolean {
    return this.future.length > 0
  }
}
