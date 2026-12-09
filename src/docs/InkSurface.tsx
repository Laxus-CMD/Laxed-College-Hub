import { useCallback, useEffect, useImperativeHandle, useRef, type Ref } from 'react'
import { History, simplify, strokesHit, type Page, type Stroke, type Tool } from './ink'
import { PAGE_H, PAGE_W, PaperCanvas } from './PaperCanvas'
import { paintAll, paintStroke, strokePath } from './render'

export interface Pen {
  tool: Tool
  color: string
  size: number
  /** Only a stylus draws; a finger scrolls the page instead. Palm rejection beyond this is the device's. */
  stylusOnly: boolean
}

export interface InkControls {
  undo: () => void
  redo: () => void
}

const ERASER_RADIUS = 10
const HIGHLIGHTER_FACTOR = 4

const uid = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`

/**
 * One page you can write on. Three layers: paper (never touched by ink), committed ink (redrawn only when the page
 * changes) and the live stroke. While a stroke is being drawn nothing in React changes: points go into a plain array
 * and a requestAnimationFrame paints them. `onCommit` runs once, when the pen lifts.
 */
export function InkSurface({
  page,
  history,
  pen,
  onCommit,
  controls,
}: {
  page: Page
  history: History
  pen: Pen
  /** Receives a new page object after a stroke, an erase, an undo or a redo. */
  onCommit: (page: Page) => void
  /** Filled with undo and redo for this page, so the toolbar and the keyboard share one path. */
  controls?: Ref<InkControls>
}) {
  const ink = useRef<HTMLCanvasElement>(null)
  const live = useRef<HTMLCanvasElement>(null)
  const latest = useRef(page)
  const drawing = useRef<{ pointer: number; stroke: Stroke; tool: Tool } | null>(null)
  const erasing = useRef(new Set<string>())
  const frame = useRef(0)

  // The page prop is the truth between strokes. A commit updates `latest` at once so two quick strokes never clash.
  useEffect(() => {
    latest.current = page
  }, [page])

  const redraw = useCallback(() => {
    const ctx = ink.current?.getContext('2d')
    if (ctx) paintAll(ctx, latest.current.strokes, PAGE_W, PAGE_H, erasing.current)
  }, [])

  // Backing store at device pixel ratio, drawing in page units.
  useEffect(() => {
    const dpr = Math.min(3, window.devicePixelRatio || 1)
    for (const c of [ink.current, live.current]) {
      if (!c) continue
      c.width = Math.round(PAGE_W * dpr)
      c.height = Math.round(PAGE_H * dpr)
    }
    redraw()
  }, [redraw])

  useEffect(redraw, [page, redraw])

  const point = (e: PointerEvent | React.PointerEvent, rect: DOMRect): [number, number, number] => {
    const x = ((e.clientX - rect.left) / rect.width) * PAGE_W
    const y = ((e.clientY - rect.top) / rect.height) * PAGE_H
    const p = e.pointerType === 'pen' || e.pointerType === 'touch' ? (e.pressure > 0 ? e.pressure : 0.5) : 0.5
    return [x, y, p]
  }

  const paintLive = useCallback(() => {
    frame.current = 0
    const d = drawing.current
    const c = live.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx || !d) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, c.width, c.height)
    if (d.tool !== 'eraser') {
      ctx.setTransform(c.width / PAGE_W, 0, 0, c.height / PAGE_H, 0, 0)
      paintStroke(ctx, d.stroke, strokePath(d.stroke))
    }
  }, [])

  const schedule = () => {
    if (!frame.current) frame.current = requestAnimationFrame(paintLive)
  }

  const erase = (x: number, y: number) => {
    let changed = false
    for (const id of strokesHit(latest.current.strokes, x, y, ERASER_RADIUS)) {
      if (!erasing.current.has(id)) {
        erasing.current.add(id)
        changed = true
      }
    }
    if (changed) redraw()
  }

  const commit = (change: (draft: Page) => boolean) => {
    // Work on a copy: the page in React state is never edited in place.
    const draft: Page = { ...latest.current, strokes: latest.current.strokes.slice() }
    if (!change(draft)) return
    latest.current = draft
    redraw()
    onCommit(draft)
  }

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (drawing.current) return
    if (pen.stylusOnly && e.pointerType === 'touch') return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    const rect = e.currentTarget.getBoundingClientRect()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    const [x, y, p] = point(e, rect)
    const highlighter = pen.tool === 'highlighter'
    drawing.current = {
      pointer: e.pointerId,
      tool: pen.tool,
      stroke: { id: uid(), tool: highlighter ? 'highlighter' : 'pen', color: pen.color, size: highlighter ? pen.size * HIGHLIGHTER_FACTOR : pen.size, pts: [x, y, p] },
    }
    if (pen.tool === 'eraser') erase(x, y)
    schedule()
  }

  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drawing.current
    if (!d || e.pointerId !== d.pointer) return
    const rect = e.currentTarget.getBoundingClientRect()
    // A fast pen reports several points per event; skipping them would make strokes polygonal.
    const events = e.nativeEvent.getCoalescedEvents?.() ?? []
    for (const ev of events.length ? events : [e.nativeEvent]) {
      const [x, y, p] = point(ev, rect)
      if (d.tool === 'eraser') erase(x, y)
      else d.stroke.pts.push(x, y, p)
    }
    schedule()
  }

  const finish = (e: React.PointerEvent<HTMLCanvasElement>, cancelled: boolean) => {
    const d = drawing.current
    if (!d || e.pointerId !== d.pointer) return
    drawing.current = null
    cancelAnimationFrame(frame.current)
    frame.current = 0
    const lc = live.current
    lc?.getContext('2d')?.clearRect(0, 0, lc.width, lc.height)
    const hidden = new Set(erasing.current)
    erasing.current.clear()
    if (cancelled) return redraw()
    if (d.tool === 'eraser') {
      commit((p) => history.erase(p, hidden) > 0)
      return redraw()
    }
    // Fewer points to store and draw, with no visible change at this tolerance.
    d.stroke.pts = simplify(d.stroke.pts, 0.25)
    commit((p) => {
      history.add(p, d.stroke)
      return true
    })
  }

  useImperativeHandle(controls, () => ({
    undo: () => commit((p) => history.undo(p)),
    redo: () => commit((p) => history.redo(p)),
  }))

  return (
    <div className="relative w-full" style={{ aspectRatio: `${PAGE_W} / ${PAGE_H}` }}>
      <PaperCanvas template={page.template} dark={false} className="absolute inset-0 block h-full w-full" />
      <canvas ref={ink} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />
      <canvas
        ref={live}
        role="img"
        aria-label={`Page ${page.strokes.length ? `with ${page.strokes.length} strokes` : 'is empty'}. Draw here with a pen, finger or mouse.`}
       
        className="absolute inset-0 h-full w-full"
        style={{ touchAction: pen.stylusOnly ? 'pan-y pinch-zoom' : 'none', cursor: pen.tool === 'eraser' ? 'cell' : 'crosshair' }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={(e) => finish(e, false)}
        onPointerCancel={(e) => finish(e, true)}
      />
    </div>
  )
}

