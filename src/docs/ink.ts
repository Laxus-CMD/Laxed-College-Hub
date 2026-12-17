/**
 * Notebook model: strokes, pages, undo/redo, stroke eraser, a compact versioned encoding, and paper
 * templates that stay independent of the ink. Pure: no DOM, no storage.
 */

import { paperGeometry } from './paper'
import { cleanBackground, cleanObjects, type PageObject, type PdfBackground } from './objects'

export type Tool = 'pen' | 'highlighter' | 'eraser' | 'select' | 'objects' | 'move'
export type Template = 'blank' | 'lined' | 'grid' | 'dotted' | 'engineering' | 'cornell'
export const TEMPLATES: Template[] = ['blank', 'lined', 'grid', 'dotted', 'engineering', 'cornell']

/** `pts` is a flat list of x, y, pressure triples. */
export interface Stroke {
  id: string
  tool: 'pen' | 'highlighter'
  color: string
  size: number
  pts: number[]
}

export type Spacing = 'compact' | 'normal' | 'wide'
export const SPACINGS: Spacing[] = ['compact', 'normal', 'wide']
/** Portrait is 820 x 1060 page units; landscape swaps them. Ink coordinates live in this space. */
export const PORTRAIT = { w: 820, h: 1060 }

export interface Page {
  id: string
  template: Template
  /** Paper line spacing. Absent means normal. Never part of the ink. */
  spacing?: Spacing
  /** Absent means portrait. Only changed while the page is empty, so no ink can fall off the page. */
  landscape?: boolean
  strokes: Stroke[]
  /** A PDF page shown under the ink. When present it decides the page size and the paper is not drawn. */
  background?: PdfBackground
  /** Text boxes and pictures. Absent means none. */
  objects?: PageObject[]
  /** A whiteboard: ink and objects anywhere, with no paper edge. */
  board?: boolean
  /** The size of a sheet cut from a whiteboard to show or print it. Never stored. */
  size?: { w: number; h: number }
  /** Counts accepted local changes. */
  rev: number
  /**
   * Set only on a page this version could not read (made by a newer version, or damaged). It is shown as untouched and
   * is never written, so opening a notebook here cannot destroy it. Never stored.
   */
  locked?: boolean
}

export const newPage = (id: string, template: Template = 'lined'): Page => ({ id, template, strokes: [], rev: 0 })

type Op =
  | { t: 'add'; stroke: Stroke }
  | { t: 'adds'; strokes: Stroke[] }
  | { t: 'erase'; removed: { stroke: Stroke; index: number }[] }
  /** Strokes replaced by id: `before` and `after` hold the same ids in the same order. */
  | { t: 'xform'; before: Stroke[]; after: Stroke[] }
  | { t: 'obj-add'; obj: PageObject }
  | { t: 'obj-del'; obj: PageObject; index: number }
  | { t: 'obj-set'; before: PageObject; after: PageObject }

/** Operation based undo and redo for one page. No snapshots, so a long page costs nothing extra. */
export class History {
  private undoStack: Op[] = []
  private redoStack: Op[] = []
  private readonly limit: number
  constructor(limit = 500) {
    this.limit = limit
  }

  add(page: Page, stroke: Stroke): void {
    page.strokes.push(stroke)
    this.record(page, { t: 'add', stroke })
  }

  /** One undo step for everything the eraser touched in one drag. */
  erase(page: Page, ids: Set<string>): number {
    const removed: { stroke: Stroke; index: number }[] = []
    page.strokes.forEach((stroke, index) => ids.has(stroke.id) && removed.push({ stroke, index }))
    if (!removed.length) return 0
    page.strokes = page.strokes.filter((s) => !ids.has(s.id))
    this.record(page, { t: 'erase', removed })
    return removed.length
  }

  /** Several strokes at once, as one undo step. */
  addAll(page: Page, strokes: Stroke[]): void {
    page.strokes.push(...strokes)
    this.record(page, { t: 'adds', strokes })
  }

  recolor(page: Page, ids: ReadonlySet<string>, color: string): number {
    const before = page.strokes.filter((s) => ids.has(s.id) && s.color !== color)
    if (!before.length) return 0
    const after = before.map((s) => ({ ...s, color }))
    replaceById(page, after)
    this.record(page, { t: 'xform', before, after })
    return after.length
  }

  /** Moves, scales or rotates the given strokes as one undo step. Returns how many changed. */
  transform(page: Page, ids: ReadonlySet<string>, m: Affine): number {
    const before = page.strokes.filter((s) => ids.has(s.id))
    if (!before.length) return 0
    const after = before.map((s) => transformStroke(s, m))
    replaceById(page, after)
    this.record(page, { t: 'xform', before, after })
    return after.length
  }

  addObject(page: Page, obj: PageObject): void {
    page.objects = [...(page.objects ?? []), obj]
    this.record(page, { t: 'obj-add', obj })
  }

  removeObject(page: Page, id: string): boolean {
    const list = page.objects ?? []
    const index = list.findIndex((o) => o.id === id)
    if (index < 0) return false
    page.objects = list.filter((o) => o.id !== id)
    this.record(page, { t: 'obj-del', obj: list[index]!, index })
    return true
  }

  /** Replaces the object with the same id (moved, resized, retyped) as one undo step. */
  private typingUntil=0
  updateObject(page: Page, next: PageObject): boolean {
    const before = (page.objects ?? []).find((o) => o.id === next.id)
    if (!before || JSON.stringify(before) === JSON.stringify(next)) return false
    setObject(page, next)
    const last=this.undoStack.at(-1)
    const typing=next.kind==='text'&&before.kind==='text'&&next.text!==before.text
    const now=Date.now()
    if(typing&&last?.t==='obj-set'&&last.after.id===next.id&&now<this.typingUntil&&!this.redoStack.length){
      last.after=next
      page.rev++
    }else this.record(page, { t: 'obj-set', before, after: next })
    this.typingUntil=typing?now+1000:0
    return true
  }

  undo(page: Page): boolean {
    const op = this.undoStack.pop()
    if (!op) return false
    switch (op.t) {
      case 'add':
        page.strokes = page.strokes.filter((s) => s.id !== op.stroke.id)
        break
      case 'adds':
        page.strokes = page.strokes.filter((s) => !op.strokes.some((o) => o.id === s.id))
        break
      case 'xform':
        replaceById(page, op.before)
        break
      case 'erase':
        for (const { stroke, index } of [...op.removed].sort((a, b) => a.index - b.index)) page.strokes.splice(Math.min(index, page.strokes.length), 0, stroke)
        break
      case 'obj-add':
        page.objects = (page.objects ?? []).filter((o) => o.id !== op.obj.id)
        break
      case 'obj-del': {
        const list = (page.objects ?? []).slice()
        list.splice(Math.min(op.index, list.length), 0, op.obj)
        page.objects = list
        break
      }
      case 'obj-set':
        setObject(page, op.before)
        break
    }
    this.redoStack.push(op)
    page.rev++
    return true
  }

  redo(page: Page): boolean {
    const op = this.redoStack.pop()
    if (!op) return false
    switch (op.t) {
      case 'add':
        page.strokes.push(op.stroke)
        break
      case 'adds':
        page.strokes.push(...op.strokes)
        break
      case 'xform':
        replaceById(page, op.after)
        break
      case 'erase':
        page.strokes = page.strokes.filter((s) => !op.removed.some((r) => r.stroke.id === s.id))
        break
      case 'obj-add':
        page.objects = [...(page.objects ?? []), op.obj]
        break
      case 'obj-del':
        page.objects = (page.objects ?? []).filter((o) => o.id !== op.obj.id)
        break
      case 'obj-set':
        setObject(page, op.after)
        break
    }
    this.undoStack.push(op)
    page.rev++
    return true
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0
  }
  get canRedo(): boolean {
    return this.redoStack.length > 0
  }

  private record(page: Page, op: Op): void {
    this.undoStack.push(op)
    if (this.undoStack.length > this.limit) this.undoStack.shift()
    this.redoStack = []
    page.rev++
  }
}

/** An affine transform [a, b, c, d, e, f]: x' = a x + c y + e, y' = b x + d y + f. */
export type Affine = [number, number, number, number, number, number]

export const move = (dx: number, dy: number): Affine => [1, 0, 0, 1, dx, dy]
/** Uniform scale about a point. */
export const scaleAbout = (k: number, cx: number, cy: number): Affine => [k, 0, 0, k, cx - k * cx, cy - k * cy]
/** Rotation (radians) about a point. */
export function rotateAbout(rad: number, cx: number, cy: number): Affine {
  const c = Math.cos(rad)
  const s = Math.sin(rad)
  return [c, s, -s, c, cx - c * cx + s * cy, cy - s * cx - c * cy]
}
/** First `a`, then `b`. */
export const compose = (a: Affine, b: Affine): Affine => [
  b[0] * a[0] + b[2] * a[1],
  b[1] * a[0] + b[3] * a[1],
  b[0] * a[2] + b[2] * a[3],
  b[1] * a[2] + b[3] * a[3],
  b[0] * a[4] + b[2] * a[5] + b[4],
  b[1] * a[4] + b[3] * a[5] + b[5],
]

/** The same stroke (same id) under a transform. Pen size follows the scale; pressure is untouched. */
export function transformStroke(s: Stroke, m: Affine): Stroke {
  const pts = new Array<number>(s.pts.length)
  for (let i = 0; i < s.pts.length; i += 3) {
    const x = s.pts[i]!
    const y = s.pts[i + 1]!
    pts[i] = m[0] * x + m[2] * y + m[4]
    pts[i + 1] = m[1] * x + m[3] * y + m[5]
    pts[i + 2] = s.pts[i + 2]!
  }
  const k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]))
  return { ...s, size: Math.max(0.5, Math.min(200, s.size * k)), pts }
}

function setObject(page: Page, next: PageObject): void {
  page.objects = (page.objects ?? []).map((o) => (o.id === next.id ? next : o))
}

function replaceById(page: Page, next: Stroke[]): void {
  const by = new Map(next.map((s) => [s.id, s]))
  page.strokes = page.strokes.map((s) => by.get(s.id) ?? s)
  page.rev++
}

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** The box around some strokes, including their thickness. Null when there are none. */
export function boundsOf(strokes: Stroke[]): Box | null {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const s of strokes) {
    const r = s.size / 2
    for (let i = 0; i < s.pts.length; i += 3) {
      x0 = Math.min(x0, s.pts[i]! - r)
      x1 = Math.max(x1, s.pts[i]! + r)
      y0 = Math.min(y0, s.pts[i + 1]! - r)
      y1 = Math.max(y1, s.pts[i + 1]! + r)
    }
  }
  return x0 === Infinity ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/** A move that brings the box's centre back onto the page, or no move at all when it is already there. */
export function keepCentreOn(b: Box, w: number, h: number): Affine {
  const cx = b.x + b.w / 2
  const cy = b.y + b.h / 2
  return move(Math.max(0, -cx) - Math.max(0, cx - w), Math.max(0, -cy) - Math.max(0, cy - h))
}

/** Distance from (px, py) to the segment (ax, ay)-(bx, by). */
export function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/** Ids of strokes a circular stroke eraser at (x, y) touches. Brute force: measured at 1000 strokes, p95 1.5 ms. */
export function strokesHit(strokes: Stroke[], x: number, y: number, radius: number): Set<string> {
  const hit = new Set<string>()
  for (const s of strokes) {
    const reach = radius + s.size / 2
    const p = s.pts
    if (p.length === 3) {
      if (Math.hypot(x - p[0]!, y - p[1]!) <= reach) hit.add(s.id)
      continue
    }
    for (let i = 3; i < p.length; i += 3) {
      if (segmentDistance(x, y, p[i - 3]!, p[i - 2]!, p[i]!, p[i + 1]!) <= reach) {
        hit.add(s.id)
        break
      }
    }
  }
  return hit
}

/**
 * Ramer-Douglas-Peucker on the x, y of a stroke. Returns a new flat list. With `pressure`, a point also stays when
 * leaving it out would change the pressure there by more than that, so a line keeps the thickness it was drawn with.
 * Where the pen rested, only its hardest press is kept: that covers the rest, however long it took.
 */
export function simplify(pts: number[], tolerance: number, pressure = Infinity): number[] {
  const n = pts.length / 3
  if (n <= 2) return pts.slice()
  const keep = new Uint8Array(n)
  keep[0] = keep[n - 1] = 1
  const stack: [number, number][] = [[0, n - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()!
    let far = -1
    let max = tolerance
    for (let i = a + 1; i < b; i++) {
      const d = segmentDistance(pts[i * 3]!, pts[i * 3 + 1]!, pts[a * 3]!, pts[a * 3 + 1]!, pts[b * 3]!, pts[b * 3 + 1]!)
      if (d > max) {
        max = d
        far = i
      }
    }
    if (far < 0 && pressure < Infinity) {
      const [ax, ay, ap] = [pts[a * 3]!, pts[a * 3 + 1]!, pts[a * 3 + 2]!]
      const [dx, dy, dp] = [pts[b * 3]! - ax, pts[b * 3 + 1]! - ay, pts[b * 3 + 2]! - ap]
      const length = dx * dx + dy * dy
      // Every point here is this close to the piece, so a piece this short is a pen at rest.
      if (length <= tolerance * tolerance) {
        let hardest = Math.max(ap, ap + dp) + pressure
        for (let i = a + 1; i < b; i++) {
          if (pts[i * 3 + 2]! > hardest) {
            hardest = pts[i * 3 + 2]!
            far = i
          }
        }
        if (far > 0) keep[far] = 1
        continue
      }
      let most = pressure
      for (let i = a + 1; i < b; i++) {
        // Where the point is along the straight piece that would replace it, and the pressure there.
        const t = Math.min(1, Math.max(0, ((pts[i * 3]! - ax) * dx + (pts[i * 3 + 1]! - ay) * dy) / length))
        const d = Math.abs(pts[i * 3 + 2]! - (ap + dp * t))
        if (d > most) {
          most = d
          far = i
        }
      }
    }
    if (far > 0) {
      keep[far] = 1
      stack.push([a, far], [far, b])
    }
  }
  const out: number[] = []
  for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i * 3]!, pts[i * 3 + 1]!, pts[i * 3 + 2]!)
  return out
}

/** How far pressure may move when a finished stroke is thinned out. Below this the line's width changes by less than can be seen. */
export const PRESSURE_STEP = 0.02

export const pageSize = (p: Pick<Page, 'landscape' | 'background' | 'size'>): { w: number; h: number } =>
  p.size ? p.size : p.background ? { w: p.background.w, h: p.background.h } : p.landscape ? { w: PORTRAIT.h, h: PORTRAIT.w } : PORTRAIT

/** Quantised, versioned form for storage: 1/100 px positions, so writing made small while zoomed in stays smooth, and 1/100 pressure. */
export interface EncodedPage {
  schema: 1
  id: string
  template: Template
  spacing?: Spacing
  landscape?: boolean
  background?: PdfBackground
  objects?: PageObject[]
  board?: boolean
  rev: number
  strokes: { id: string; tool: 'pen' | 'highlighter'; color: string; size: number; pts: number[] }[]
}

/** Strokes never change once made, so each is rounded once and not again with every save of its page. */
const rounded = new WeakMap<Stroke, Stroke>()
function encodeStroke(s: Stroke): Stroke {
  let out = rounded.get(s)
  if (!out) rounded.set(s, (out = { ...s, pts: s.pts.map((v) => Math.round(v * 100) / 100) }))
  return out
}

export function encodePage(page: Page): EncodedPage {
  return {
    schema: 1,
    id: page.id,
    template: page.template,
    // Only written when they differ from the default, so a plain page encodes exactly as before.
    ...(page.spacing && page.spacing !== 'normal' ? { spacing: page.spacing } : {}),
    ...(page.landscape ? { landscape: true } : {}),
    ...(page.background ? { background: page.background } : {}),
    ...(page.objects?.length ? { objects: page.objects } : {}),
    ...(page.board ? { board: true } : {}),
    rev: page.rev,
    strokes: page.strokes.map(encodeStroke),
  }
}

export function decodePage(e: EncodedPage): Page {
  if (e.schema !== 1) throw new Error(`Unsupported page schema ${String(e.schema)}`)
  const objects = cleanObjects(e.objects)
  const background = cleanBackground(e.background)
  return {
    id: e.id,
    template: e.template,
    ...(e.spacing && SPACINGS.includes(e.spacing) ? { spacing: e.spacing } : {}),
    ...(e.landscape === true ? { landscape: true } : {}),
    ...(background ? { background } : {}),
    ...(objects.length ? { objects } : {}),
    ...(e.board === true ? { board: true } : {}),
    rev: e.rev,
    strokes: e.strokes,
  }
}

/** Bytes per point of a page once encoded as JSON (an upper bound; a quantised binary form is a later option). */
export function bytesPerPoint(page: Page): number {
  const points = page.strokes.reduce((n, s) => n + s.pts.length / 3, 0)
  return points === 0 ? 0 : JSON.stringify(encodePage(page)).length / points
}

/** Paper only. Never part of the ink data. `spacing` stretches the rulings, not the page. */
export function drawTemplate(ctx: CanvasRenderingContext2D, template: Template, w: number, h: number, dark: boolean, spacing: Spacing = 'normal'): void {
  const line = dark ? 'rgba(255,255,255,0.14)' : 'rgba(40,60,90,0.18)'
  const strong = dark ? 'rgba(255,255,255,0.28)' : 'rgba(40,60,90,0.35)'
  const g = paperGeometry(template, w, h, spacing)
  ctx.save()
  ctx.fillStyle = dark ? '#16181d' : '#fdfdfb'
  ctx.fillRect(0, 0, w, h)
  ctx.lineWidth = 1
  for (const r of g.h) {
    ctx.strokeStyle = r.strong ? strong : line
    ctx.beginPath()
    ctx.moveTo(0, r.at + 0.5)
    ctx.lineTo(w, r.at + 0.5)
    ctx.stroke()
  }
  for (const r of g.v) {
    ctx.strokeStyle = r.strong ? strong : line
    ctx.beginPath()
    ctx.moveTo(r.at + 0.5, 0)
    ctx.lineTo(r.at + 0.5, h)
    ctx.stroke()
  }
  ctx.fillStyle = line
  for (const d of g.dots) ctx.fillRect(d.x - 1, d.y - 1, 2, 2)
  ctx.restore()
}
