import type { Stroke } from './ink'
import { distinct, outline, piece, radiusAt, trace, type Pencil } from './stroke'

/** Turning strokes into pixels. Pure drawing helpers: no React, no storage. */

/** A stroke as a filled outline. */
export function strokePath(stroke: Stroke): Path2D {
  const path = new Path2D()
  outline(trace(stroke.pts, stroke.size), path)
  return path
}

/** The same outline as SVG path data, for the PDF export. */
export function strokeSvgPath(stroke: Stroke): string {
  const n = (v: number) => Math.round(v * 100) / 100
  const d: string[] = []
  const pencil: Pencil = {
    moveTo: (x, y) => void d.push(`M ${n(x)} ${n(y)}`),
    lineTo: (x, y) => void d.push(`L ${n(x)} ${n(y)}`),
    quadraticCurveTo: (a, b, x, y) => void d.push(`Q ${n(a)} ${n(b)} ${n(x)} ${n(y)}`),
    closePath: () => void d.push('Z'),
  }
  outline(trace(stroke.pts, stroke.size), pencil)
  return d.join(' ')
}

const cache = new WeakMap<Stroke, Path2D>()
/** Outlines are built once per stroke: repainting 1000 strokes then costs about a millisecond. */
export function cachedPath(stroke: Stroke): Path2D {
  let p = cache.get(stroke)
  if (!p) cache.set(stroke, (p = strokePath(stroke)))
  return p
}

export function paintStroke(ctx: CanvasRenderingContext2D, s: Pick<Stroke, 'tool' | 'color'>, path: Path2D = cachedPath(s as Stroke)): void {
  ctx.save()
  if (s.tool === 'highlighter') {
    ctx.globalAlpha = 0.35
    // Overlaps do not darken as they would with plain alpha, like a real highlighter.
    ctx.globalCompositeOperation = 'multiply'
  }
  ctx.fillStyle = s.color
  ctx.fill(path)
  ctx.restore()
}

export function paintAll(ctx: CanvasRenderingContext2D, strokes: Stroke[], w: number, h: number, hidden?: ReadonlySet<string>): void {
  const c = ctx.canvas
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, c.width, c.height)
  ctx.setTransform(c.width / w, 0, 0, c.height / h, 0, 0)
  for (const s of strokes) if (!hidden?.has(s.id)) paintStroke(ctx, s)
}

/** Left, top, right, bottom. */
type Area = [number, number, number, number]
const NOWHERE: Area = [Infinity, Infinity, -Infinity, -Infinity]
const join = (a: Area, b: Area): Area => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]
const meets = (a: Area, b: Area) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1]
function areaOf(t: number[]): Area {
  const out: Area = [...NOWHERE]
  for (let i = 0; i < t.length; i += 3) {
    const r = t[i + 2]! * 1.1
    out[0] = Math.min(out[0], t[i]! - r)
    out[1] = Math.min(out[1], t[i + 1]! - r)
    out[2] = Math.max(out[2], t[i]! + r)
    out[3] = Math.max(out[3], t[i + 1]! + r)
  }
  return out
}

/** Pieces of the curve kept in one path. */
const BLOCK = 24

/**
 * The stroke being drawn. Each frame works out only what is new and repaints only where something changed, so the end of a
 * page-long scribble costs no more than its beginning. What it paints is exactly what `paintStroke` would.
 */
export class LiveStroke {
  private blocks: { path: Path2D; area: Area }[] = []
  private open: number[] = []
  /** Curve pieces that are done, and the place the last one ended. */
  private done = 0
  private tail: Area = NOWHERE
  private fresh = true
  /** How the canvas was set the last time: moved or zoomed since, everything on it is in the wrong place. */
  private view = ''

  /** `settled` is how many of the points will not change any more; `ahead` is only shown until the next frame. */
  paint(ctx: CanvasRenderingContext2D, s: Stroke, settled: number, ahead: number[] = []): void {
    const { pts, size } = s
    if (!pts.length) return
    let dirty = this.tail
    // Until a piece is done, even the width at the very start can change.
    if (!this.done) this.open = [pts[0]!, pts[1]!, radiusAt(size, pts[2]!)]
    const from = this.open.length
    // A piece is shaped by one point beyond it, and whether that is a corner by one more.
    const near = pts.slice(Math.max(0, this.done - 2) * 3)
    const first = Math.max(0, this.done - 2)
    for (; this.done + 4 <= settled; this.done++) {
      piece(near, this.done - first, size, this.open)
      if (this.done % BLOCK === BLOCK - 1) {
        const path = new Path2D()
        outline(this.open, path)
        const area = areaOf(this.open)
        dirty = join(dirty, area)
        this.blocks.push({ path, area })
        this.open = this.open.slice(-3)
      }
    }
    if (this.open.length > from) dirty = join(dirty, areaOf(this.open.slice(from - 3)))
    const at = Math.max(0, this.done - 2)
    const rest = distinct(ahead.length ? [...pts.slice(at * 3), ...ahead] : pts.slice(at * 3))
    const end = this.open.slice(-3)
    for (let i = this.done - at; i + 1 < rest.length / 3; i++) piece(rest, i, size, end)
    this.tail = areaOf(end)
    dirty = join(dirty, this.tail)
    this.wipe(ctx, dirty, (area) => {
      const path = new Path2D()
      for (const b of this.blocks) if (meets(b.area, area)) path.addPath(b.path)
      outline([...this.open, ...end.slice(3)], path)
      paintStroke(ctx, s, path)
    })
    this.fresh = false
  }

  /** Clears the area, in whole pixels, and paints inside it only. */
  private wipe(ctx: CanvasRenderingContext2D, dirty: Area, paint: (area: Area) => void): void {
    const m = ctx.getTransform()
    const { width, height } = ctx.canvas
    const view = [m.a, m.d, m.e, m.f, width, height].join()
    if (view !== this.view) this.fresh = true
    this.view = view
    const x0 = this.fresh ? 0 : Math.max(0, Math.floor(dirty[0] * m.a + m.e) - 2)
    const y0 = this.fresh ? 0 : Math.max(0, Math.floor(dirty[1] * m.d + m.f) - 2)
    const x1 = this.fresh ? width : Math.min(width, Math.ceil(dirty[2] * m.a + m.e) + 2)
    const y1 = this.fresh ? height : Math.min(height, Math.ceil(dirty[3] * m.d + m.f) + 2)
    if (x1 <= x0 || y1 <= y0) return
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.beginPath()
    ctx.rect(x0, y0, x1 - x0, y1 - y0)
    ctx.clip()
    ctx.clearRect(x0, y0, x1 - x0, y1 - y0)
    ctx.setTransform(m)
    paint([(x0 - m.e) / m.a, (y0 - m.f) / m.d, (x1 - m.e) / m.a, (y1 - m.f) / m.d])
    ctx.restore()
  }

  /** The canvas was cleared or changed size: the next frame paints all of it. */
  again(): void {
    this.fresh = true
  }
}
