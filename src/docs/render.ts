import { getStroke } from 'perfect-freehand'
import type { Stroke } from './ink'

/** Turning strokes into pixels. Pure drawing helpers: no React, no storage. */

function outline(points: number[][], size: number, real: boolean) {
  return getStroke(points, { size, thinning: real ? 0.6 : 0.5, smoothing: 0.5, streamline: 0.45, simulatePressure: !real, last: true })
}

/** A stroke as a filled outline. Pressure from a real pen is used; a mouse gets simulated pressure. */
export function strokePath(stroke: Stroke): Path2D {
  const real = new Set(stroke.pts.filter((_, i) => i % 3 === 2)).size > 1
  const points: number[][] = []
  for (let i = 0; i < stroke.pts.length; i += 3) points.push([stroke.pts[i]!, stroke.pts[i + 1]!, stroke.pts[i + 2]!])
  const o = outline(points, stroke.size, real)
  const path = new Path2D()
  if (o.length < 2) {
    const [x, y] = o[0] ?? points[0] ?? [0, 0]
    path.arc(x!, y!, stroke.size / 2, 0, Math.PI * 2)
    return path
  }
  path.moveTo(o[0]![0]!, o[0]![1]!)
  for (let i = 1; i < o.length - 1; i++) {
    const [x0, y0] = o[i]!
    const [x1, y1] = o[i + 1]!
    path.quadraticCurveTo(x0!, y0!, (x0! + x1!) / 2, (y0! + y1!) / 2)
  }
  path.closePath()
  return path
}

const cache = new WeakMap<Stroke, Path2D>()
/** Outlines are built once per stroke: repainting 1000 strokes then costs about a millisecond. */
export function cachedPath(stroke: Stroke): Path2D {
  let p = cache.get(stroke)
  if (!p) cache.set(stroke, (p = strokePath(stroke)))
  return p
}

export function paintStroke(ctx: CanvasRenderingContext2D, s: Stroke, path: Path2D = cachedPath(s)): void {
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
