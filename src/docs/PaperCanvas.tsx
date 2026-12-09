import { useEffect, useRef } from 'react'
import { drawTemplate, type Template } from './ink'

/** Logical page size. Ink coordinates use this space, whatever size the page is shown at. */
export const PAGE_W = 820
export const PAGE_H = 1060

/** Paper only: lines, grid or dots. It is never part of the ink data, so changing it cannot touch a stroke. */
export function PaperCanvas({ template, dark, width = PAGE_W, className }: { template: Template; dark: boolean; width?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    const dpr = Math.min(3, window.devicePixelRatio || 1)
    const scale = (width / PAGE_W) * dpr
    c.width = Math.round(PAGE_W * scale)
    c.height = Math.round(PAGE_H * scale)
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    drawTemplate(ctx, template, PAGE_W, PAGE_H, dark)
  }, [template, dark, width])
  return <canvas ref={ref} aria-hidden="true" className={className} style={{ aspectRatio: `${PAGE_W} / ${PAGE_H}` }} />
}
