import { useEffect, useRef } from 'react'
import { drawTemplate, pageSize, type Page } from './ink'

/** Paper only: lines, grid or dots. It is never part of the ink data, so changing it cannot touch a stroke. */
export function PaperCanvas({ page, dark, width, className }: { page: Pick<Page, 'template' | 'spacing' | 'landscape' | 'background'>; dark: boolean; width?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const { w, h } = pageSize(page)
  // A PDF page brings its own paper: only a white sheet of its size is drawn here (thumbnails use this).
  const template = page.background ? 'blank' : page.template
  const { spacing } = page
  useEffect(() => {
    const c = ref.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    const dpr = Math.min(3, window.devicePixelRatio || 1)
    const scale = ((width ?? w) / w) * dpr
    c.width = Math.round(w * scale)
    c.height = Math.round(h * scale)
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    drawTemplate(ctx, template, w, h, dark, spacing)
  }, [template, spacing, dark, width, w, h])
  return <canvas ref={ref} aria-hidden="true" className={className} style={{ aspectRatio: `${w} / ${h}` }} />
}
