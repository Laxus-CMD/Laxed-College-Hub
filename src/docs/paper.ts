import type { Spacing, Template } from './ink'

/**
 * The geometry of each paper template, as plain numbers. The screen (canvas) and the PDF export both draw from this,
 * so the exported paper is the paper that was on screen.
 */

export const SPACING_FACTOR: Record<Spacing, number> = { compact: 0.75, normal: 1, wide: 1.5 }

export interface Paper {
  /** Horizontal rules: y position, and whether it is drawn heavier. */
  h: { at: number; strong: boolean }[]
  /** Vertical rules. */
  v: { at: number; strong: boolean }[]
  dots: { x: number; y: number }[]
}

export function paperGeometry(template: Template, w: number, h: number, spacing: Spacing = 'normal'): Paper {
  const f = SPACING_FACTOR[spacing]
  const step = 32 * f
  const out: Paper = { h: [], v: [], dots: [] }
  if (template === 'lined') for (let y = 56 * f; y < h; y += step) out.h.push({ at: y, strong: false })
  if (template === 'grid') {
    for (let y = step; y < h; y += step) out.h.push({ at: y, strong: false })
    for (let x = step; x < w; x += step) out.v.push({ at: x, strong: false })
  }
  if (template === 'dotted') for (let y = step; y < h; y += step) for (let x = step; x < w; x += step) out.dots.push({ x, y })
  if (template === 'engineering') {
    const fine = 8 * f
    for (let i = 1; i * fine < h; i++) out.h.push({ at: i * fine, strong: i % 5 === 0 })
    for (let i = 1; i * fine < w; i++) out.v.push({ at: i * fine, strong: i % 5 === 0 })
  }
  if (template === 'cornell') {
    for (let y = 80 * f; y < h - 140; y += step) out.h.push({ at: y, strong: false })
    out.h.push({ at: 64, strong: true }, { at: h - 140, strong: true })
    out.v.push({ at: Math.round(w * 0.3), strong: true })
  }
  return out
}
