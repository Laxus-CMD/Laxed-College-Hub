import { MAX_ZOOM, MIN_ZOOM, SHAPES, STICKY_COLORS, type Camera, type Shape } from './board'
import { COLORS, ERASER, MARKER, PEN, sizeOr } from './penDefaults'

/** What a whiteboard remembers on this device: the pens as they were left, and where each board was being looked at. */

/** A real pen has been used on this device. Notebooks and whiteboards both go by it. */
export const PEN_SEEN = 'college-hub.board-pen-seen'

/** Whether only a pen writes and fingers move the page. Until the student says, that is so once a pen has been used. */
export const PEN_ONLY = 'college-hub.pen-only'
export function penOnly(or = false): boolean {
  const chosen = read<unknown>(PEN_ONLY, null)
  return typeof chosen === 'boolean' ? chosen : or || read<unknown>(PEN_SEEN, false) === true
}

export interface Kit {
  pen: string
  highlighter: string
  /** Widths in pixels. */
  size: number
  marker: number
  eraser: number
  shape: Shape
  sticky: string
}

export function read<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? fallback
  } catch {
    return fallback
  }
}
export function keep(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Only a convenience.
  }
}

const color = (c: unknown, or: string) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c : or)

export function readKit(): Kit {
  const v = read<Partial<Kit>>('college-hub.board-kit', {})
  return {
    pen: color(v.pen, COLORS[0].value),
    highlighter: color(v.highlighter, '#f59e0b'),
    sticky: color(v.sticky, STICKY_COLORS[0].value),
    size: sizeOr(v.size, PEN, 3),
    marker: sizeOr(v.marker, MARKER, 18),
    eraser: sizeOr(v.eraser, ERASER, 24),
    shape: SHAPES.find((s) => s === v.shape) ?? 'rect',
  }
}

const VIEWS = 'college-hub.board-views'
const views = (): [string, Camera][] => {
  const all = read<unknown>(VIEWS, [])
  return Array.isArray(all) ? all.filter((e): e is [string, Camera] => Array.isArray(e) && typeof e[0] === 'string') : []
}

export function readView(id: string): Camera | null {
  const v = views().find((e) => e[0] === id)?.[1]
  return v && [v.x, v.y, v.z].every(Number.isFinite) && v.z >= MIN_ZOOM && v.z <= MAX_ZOOM ? v : null
}

/** For the last forty boards. */
export const keepView = (id: string, c: Camera): void => keep(VIEWS, [[id, c], ...views().filter((e) => e[0] !== id)].slice(0, 40))
