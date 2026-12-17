import type { Pen } from './InkSurface'

export const COLORS = [
  { value: '#1f2937', name: 'Black' },
  { value: '#2563eb', name: 'Blue' },
  { value: '#dc2626', name: 'Red' },
  { value: '#16a34a', name: 'Green' },
  { value: '#f59e0b', name: 'Amber' },
] as const

/** Widths in pixels, as seen at 100%. */
export interface Range {
  min: number
  max: number
  step: number
}
export const PEN: Range = { min: 0.5, max: 24, step: 0.5 }
export const MARKER: Range = { min: 6, max: 72, step: 1 }
export const ERASER: Range = { min: 4, max: 120, step: 1 }

export const toRange = (v: number, r: Range): number => Math.max(r.min, Math.min(r.max, Math.round(v / r.step) * r.step))
/** What was stored, if it can be one of these sizes at all. */
export const sizeOr = (v: unknown, r: Range, or: number): number => (typeof v === 'number' && Number.isFinite(v) ? toRange(v, r) : or)

/** Thin sizes get more of the bar than thick ones, as one pixel matters more there. */
const CURVE = 1.8
export const sizeAt = (spot: number, r: Range): number => toRange(r.min + (r.max - r.min) * Math.max(0, Math.min(1, spot)) ** CURVE, r)
export const spotOf = (v: number, r: Range): number => ((toRange(v, r) - r.min) / (r.max - r.min)) ** (1 / CURVE)

export const DEFAULT_PEN: Pen = { tool: 'pen', color: COLORS[0].value, size: 3, stylusOnly: false }
