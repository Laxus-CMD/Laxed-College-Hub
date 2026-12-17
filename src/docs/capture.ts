import { PRESSURE_STEP, simplify } from './ink'
import { thin } from './stroke'

/**
 * From what a pen, finger or mouse reports to the points of a stroke. Nothing here touches React or storage: points go
 * into one growing array, and only its last two can still change.
 */

/** What is read from a pointer event. Anything else it has is not needed. */
export interface Sample {
  x: number
  y: number
  /** As reported; 0 when the device did not say. */
  pressure: number
  /** In milliseconds. */
  at: number
}

/** Pressure settles to a new value over about this long, whatever the pen's report rate. */
const PRESS_MS = 14
/** Smoothing never moves a point further than this, in pixels on screen. */
const NUDGE = 0.35
/** Points further apart than this, in pixels, are never smoothed: there the hand was fast and every one counts. */
const NEAR = 3
/** A pen that has not said how hard it is pressed after this many points is not going to. */
const SILENT = 12

export class Capture {
  /** x, y, pressure triples in page units. */
  readonly pts: number[] = []
  private readonly px: number
  private readonly presses: boolean
  /** The last two places as reported, before any smoothing. */
  private raw: [number, number][] = []
  private pressure: number | null = null
  private time = 0

  /** `px` is the size of one screen pixel on the page. `presses` says whether the device knows how hard it is pressed. */
  constructor(px: number, presses: boolean) {
    this.px = px
    this.presses = presses
  }

  /** How many points at the start will not change any more. */
  get settled(): number {
    // The first pressure there is goes back to the points before it.
    if (this.presses && this.pressure === null) return 0
    return Math.max(0, this.pts.length / 3 - 2)
  }

  add({ x, y, pressure, at }: Sample): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return
    const p = this.press(pressure, at)
    const { pts, raw, px } = this
    const n = pts.length
    const last = raw.at(-1)
    // The same report twice, or a pen that rests: only how hard it presses is news.
    if (last && Math.abs(x - last[0]) < px * 0.05 && Math.abs(y - last[1]) < px * 0.05) {
      pts[n - 1] = Math.max(pts[n - 1]!, p)
      return
    }
    const before = raw.at(-2)
    if (last && before) {
      // A point between two close ones goes a little towards the line between them: that is the shaking of the sensor.
      const [ax, ay, bx, by] = [last[0] - before[0], last[1] - before[1], x - last[0], y - last[1]]
      if (Math.max(Math.hypot(ax, ay), Math.hypot(bx, by)) < NEAR * px && ax * bx + ay * by > 0) {
        const [dx, dy] = [(bx - ax) / 4, (by - ay) / 4]
        const k = Math.min(1, (NUDGE * px) / Math.max(1e-9, Math.hypot(dx, dy)))
        pts[n - 3] = last[0] + dx * k
        pts[n - 2] = last[1] + dy * k
      }
    }
    raw.push([x, y])
    if (raw.length > 2) raw.shift()
    pts.push(x, y, p)
  }

  private press(raw: number, at: number): number {
    if (!this.presses) return 0.5
    const dt = at - this.time
    // Zero is what a pen says before it knows, and as it lifts. It is never "half pressed".
    if (!(raw > 0)) {
      if (this.pressure === null && this.pts.length >= SILENT * 3) this.pressure = 0.5
      return this.pressure ?? 0.5
    }
    this.time = at
    if (this.pressure === null) {
      for (let i = 2; i < this.pts.length; i += 3) this.pts[i] = raw
      this.pressure = raw
    } else this.pressure += (Math.min(1, raw) - this.pressure) * (1 - Math.exp(-(dt > 0 ? Math.min(dt, 50) : 4) / PRESS_MS))
    return this.pressure
  }
}

/** Every place the pointer was since the last event, or just this one where the browser does not keep them. */
export function eventsOf(e: PointerEvent): PointerEvent[] {
  const all = e.getCoalescedEvents?.() ?? []
  const last = all.at(-1)
  if (!last) return [e]
  // Some browsers leave the event itself out of its own list.
  return last.clientX === e.clientX && last.clientY === e.clientY ? all : [...all, e]
}

/** Where the browser expects the pen next, as far as that can be trusted: no further than it just came, and not round a bend. */
export function aheadOf(e: PointerEvent, pts: number[], place: (e: PointerEvent) => [number, number]): number[] {
  const n = pts.length
  if (e.pointerType === 'mouse' || n < 9) return []
  const [x, y, p] = [pts[n - 3]!, pts[n - 2]!, pts[n - 1]!]
  let [vx, vy] = [0, 0]
  // What it covered over the last few points.
  for (let i = n - 3; i >= 3 && i > n - 15; i -= 3) {
    vx += pts[i]! - pts[i - 3]!
    vy += pts[i + 1]! - pts[i - 2]!
  }
  const out: number[] = []
  for (const q of (e.getPredictedEvents?.() ?? []).slice(0, 2)) {
    const [qx, qy] = place(q)
    const [dx, dy] = [qx - x, qy - y]
    const far = Math.hypot(dx, dy)
    if (far > Math.hypot(vx, vy) || dx * vx + dy * vy < 0.7 * far * Math.hypot(vx, vy)) break
    out.push(qx, qy, p)
  }
  return out
}

/** A finished stroke, with only the points it needs. A tap is a dot as round as the line is wide, however light it was. */
export function finished(pts: number[], size: number, px: number): number[] {
  let [x0, y0, x1, y1, press] = [Infinity, Infinity, -Infinity, -Infinity, 0.4]
  for (let i = 0; i < pts.length; i += 3) {
    x0 = Math.min(x0, pts[i]!)
    x1 = Math.max(x1, pts[i]!)
    y0 = Math.min(y0, pts[i + 1]!)
    y1 = Math.max(y1, pts[i + 1]!)
    press = Math.max(press, pts[i + 2]!)
  }
  if (Math.hypot(x1 - x0, y1 - y0) < px * 1.5) return [pts[0]!, pts[1]!, press]
  return thin(pts, size, 0.12 * px, (p) => simplify(p, 0.3 * px, PRESSURE_STEP))
}

/**
 * On an iPad, writing with the Pencil can be taken for handwriting to turn into text (Scribble) or for the start of a
 * selection, and then quick strokes lose their beginning or never arrive. Saying no to the touch that comes with them
 * keeps every one. Fingers are left alone unless something is being drawn, and so is a Pencil that is not `writing`: its
 * taps still have to count as clicks.
 */
export function keepPencil(el: HTMLElement, writing: () => boolean, drawing: () => boolean): () => void {
  const no = (e: TouchEvent) => {
    if (!e.cancelable || (e.target as HTMLElement | null)?.closest?.('textarea, input, button')) return
    const pencil = writing() && [...e.changedTouches].some((t) => (t as Touch & { touchType?: string }).touchType === 'stylus')
    if (pencil || (e.type === 'touchmove' && drawing())) e.preventDefault()
  }
  el.addEventListener('touchstart', no, { passive: false })
  el.addEventListener('touchmove', no, { passive: false })
  return () => {
    el.removeEventListener('touchstart', no)
    el.removeEventListener('touchmove', no)
  }
}
