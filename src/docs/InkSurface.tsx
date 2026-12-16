import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react'
import {
  History,
  boundsOf,
  pageSize,
  compose,
  keepCentreOn,
  move,
  rotateAbout,
  scaleAbout,
  simplify,
  strokesHit,
  strokesInPolygon,
  transformStroke,
  type Affine,
  type Page,
  type Stroke,
  type Tool,
} from './ink'
import type { Db } from './db'
import { MAX_OBJECTS, MAX_TEXT_SIZE, fitImage, type ImageObject, type TextObject } from './objects'
import { ObjectLayer } from './ObjectLayer'
import { useAssetUrls } from './useAssetUrls'
import { PaperCanvas } from './PaperCanvas'
import { PdfPageCanvas } from './PdfPageCanvas'
import { paintAll, paintStroke, strokePath } from './render'

export interface Pen {
  tool: Tool
  color: string
  size: number
  /** Only a stylus draws; a finger scrolls the page instead. Palm rejection beyond this is the device's. */
  stylusOnly: boolean
  radius?:number
}

export interface InkControls {
  undo: () => void
  redo: () => void
  /** Removes the selected strokes as one undo step. */
  deleteSelection: () => void
  clearSelection: () => void
  /** Puts a new text box on the page and returns whether there was room. */
  addText: (x?:number,y?:number) => boolean
  format:(patch:Partial<Omit<TextObject,"kind"|"id">>)=>void
  /** Puts a stored picture on the page, scaled to fit. */
  addImage: (img: { asset: string; width: number; height: number; alt: string }) => boolean
}

const ERASER_RADIUS = 10
const HIGHLIGHTER_FACTOR = 4
const MIN_SCALE = 0.1
const MAX_SCALE = 10

const uid = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`
const EMPTY: ReadonlySet<string> = new Set()

type Gesture =
  | { kind: 'draw'; pointer: number; stroke: Stroke; tool: Tool }
  | { kind: 'transform'; pointer: number; mode: 'move' | 'scale' | 'rotate'; from: [number, number]; matrix: Affine | null }

/**
 * One page you can write on. Layers: paper (never touched by ink), committed ink (redrawn only when the page changes)
 * and the live layer for the stroke or transform in progress. While a gesture is running nothing in React changes:
 * points go into a plain array and a requestAnimationFrame paints them. `onCommit` runs once, when the pen lifts.
 */
export function InkSurface({
  page,
  db,
  history,
  pen,
  onCommit,
  onSelect,
  onText,
  controls,
}: {
  page: Page
  /** Where pictures are read from. */
  db: Db | null
  history: History
  pen: Pen
  /** Receives a new page object after a stroke, an erase, a transform, an undo or a redo. */
  onCommit: (page: Page) => void
  /** How many strokes are selected, whenever that changes. */
  onText?:(obj:TextObject|undefined)=>void
  onSelect?: (count: number) => void
  /** Filled with the page's actions, so the toolbar and the keyboard share one path. */
  controls?: Ref<InkControls>
}) {
  const { w: PAGE_W, h: PAGE_H } = pageSize(page)
  const ink = useRef<HTMLCanvasElement>(null)
  const live = useRef<HTMLCanvasElement>(null)
  const latest = useRef(page)
  const gesture = useRef<Gesture | null>(null)
  const hidden = useRef(new Set<string>())
  const frame = useRef(0)
  const pan=useRef<{x:number;y:number;left:number;top:number}|null>(null)
  const [chosen, setChosen] = useState<ReadonlySet<string>>(EMPTY)
  const [dragging, setDragging] = useState(false)
  const [objectId, setObjectId] = useState<string | null>(null)
  const objectsOn = pen.tool === 'objects'
  const urls = useAssetUrls(db, page.objects)
  // Only an object still on the page, and only while the tool that shows them is on.
  const pickedObject = objectsOn ? (page.objects ?? []).find((o) => o.id === objectId) : undefined

  // The page prop is the truth between gestures. A commit updates `latest` at once so two quick strokes never clash.
  useEffect(() => {
    latest.current = page
  }, [page])

  // Only the lasso shows a selection, and only strokes still on the page can be in it.
  const selection = useMemo(
    () => (pen.tool === 'lasso' ? page.strokes.filter((s) => chosen.has(s.id)) : []),
    [pen.tool, page.strokes, chosen],
  )
  const box = useMemo(() => boundsOf(selection), [selection])
  const selectedCount = selection.length + (pickedObject ? 1 : 0)
  useEffect(() => onSelect?.(selectedCount), [selectedCount, onSelect])

  useEffect(()=>onText?.(pickedObject?.kind==='text'?pickedObject:undefined),[pickedObject,onText])
  const redraw = useCallback(() => {
    const ctx = ink.current?.getContext('2d')
    if (ctx) paintAll(ctx, latest.current.strokes, PAGE_W, PAGE_H, hidden.current)
  }, [PAGE_W, PAGE_H])

  // Backing store at device pixel ratio, drawing in page units.
  useEffect(() => {
    const dpr = Math.min(3, window.devicePixelRatio || 1)
    for (const c of [ink.current, live.current]) {
      if (!c) continue
      c.width = Math.round(PAGE_W * dpr)
      c.height = Math.round(PAGE_H * dpr)
    }
    redraw()
  }, [redraw, PAGE_W, PAGE_H])

  useEffect(redraw, [page, redraw])

  const point = (e: PointerEvent | React.PointerEvent, rect: DOMRect): [number, number, number] => {
    const x = ((e.clientX - rect.left) / rect.width) * PAGE_W
    const y = ((e.clientY - rect.top) / rect.height) * PAGE_H
    const p = e.pointerType === 'pen' || e.pointerType === 'touch' ? (e.pressure > 0 ? e.pressure : 0.5) : 0.5
    return [x, y, p]
  }

  const paintLive = useCallback(() => {
    frame.current = 0
    const g = gesture.current
    const c = live.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx || !g) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, c.width, c.height)
    ctx.setTransform(c.width / PAGE_W, 0, 0, c.height / PAGE_H, 0, 0)
    if (g.kind === 'draw') {
      if (g.tool === 'lasso') {
        ctx.save()
        ctx.setLineDash([6, 5])
        ctx.lineWidth = 1.5
        ctx.strokeStyle = '#2563eb'
        ctx.fillStyle = 'rgba(37,99,235,0.08)'
        ctx.beginPath()
        for (let i = 0; i < g.stroke.pts.length; i += 3) (i ? ctx.lineTo : ctx.moveTo).call(ctx, g.stroke.pts[i]!, g.stroke.pts[i + 1]!)
        ctx.closePath()
        ctx.fill()
        ctx.stroke()
        ctx.restore()
      } else if (g.tool !== 'eraser') paintStroke(ctx, g.stroke, strokePath(g.stroke))
    } else if (g.matrix) {
      for (const s of latest.current.strokes) if (hidden.current.has(s.id)) paintStroke(ctx, transformStroke(s, g.matrix), strokePath(transformStroke(s, g.matrix)))
    }
  }, [PAGE_W, PAGE_H])

  const schedule = () => {
    if (!frame.current) frame.current = requestAnimationFrame(paintLive)
  }

  const clearLive = () => {
    cancelAnimationFrame(frame.current)
    frame.current = 0
    const lc = live.current
    lc?.getContext('2d')?.clearRect(0, 0, lc.width, lc.height)
  }

  const erase = (x: number, y: number) => {
    let changed = false
    for (const id of strokesHit(latest.current.strokes, x, y, pen.radius??ERASER_RADIUS)) {
      if (!hidden.current.has(id)) {
        hidden.current.add(id)
        changed = true
      }
    }
    if (changed) redraw()
  }

  const commit = (change: (draft: Page) => boolean) => {
    // Work on a copy: the page in React state is never edited in place.
    const draft: Page = { ...latest.current, strokes: latest.current.strokes.slice() }
    if (!change(draft)) return false
    latest.current = draft
    redraw()
    onCommit(draft)
    return true
  }

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if(e.pointerType==='touch'&&!e.isPrimary&&gesture.current?.kind==='draw'){
     gesture.current=null;hidden.current.clear();clearLive();redraw();return
    }
    if(pen.tool==='move'&&e.pointerType!=='touch'){
     const scroll=e.currentTarget.closest('main')
     if(scroll){pan.current={x:e.clientX,y:e.clientY,left:scroll.scrollLeft,top:scroll.scrollTop};e.currentTarget.setPointerCapture?.(e.pointerId)}
     return
    }
    if (gesture.current || pen.tool === 'objects'||pen.tool==='move') return
    if (pen.stylusOnly && e.pointerType === 'touch') return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    const rect = e.currentTarget.getBoundingClientRect()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    const [x, y, p] = point(e, rect)
    const highlighter = pen.tool === 'highlighter'
    gesture.current = {
      kind: 'draw',
      pointer: e.pointerId,
      tool: pen.tool,
      stroke: { id: uid(), tool: highlighter ? 'highlighter' : 'pen', color: pen.color, size: highlighter ? pen.size * HIGHLIGHTER_FACTOR : pen.size, pts: [x, y, p] },
    }
    if (pen.tool === 'eraser') erase(x, y)
    schedule()
  }

  const move_ = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const start=pan.current
    if(start){e.currentTarget.closest('main')?.scrollTo(start.left+start.x-e.clientX,start.top+start.y-e.clientY);return}
    const g = gesture.current
    if (!g || g.kind !== 'draw' || e.pointerId !== g.pointer) return
    const rect = e.currentTarget.getBoundingClientRect()
    // A fast pen reports several points per event; skipping them would make strokes polygonal.
    const events = e.nativeEvent.getCoalescedEvents?.() ?? []
    for (const ev of events.length ? events : [e.nativeEvent]) {
      const [x, y, p] = point(ev, rect)
      if (g.tool === 'eraser') erase(x, y)
      else g.stroke.pts.push(x, y, p)
    }
    schedule()
  }

  const up = (e: React.PointerEvent<HTMLCanvasElement>, cancelled: boolean) => {
    pan.current=null
    const g = gesture.current
    if (!g || g.kind !== 'draw' || e.pointerId !== g.pointer) return
    gesture.current = null
    clearLive()
    const touched = new Set(hidden.current)
    hidden.current.clear()
    if (cancelled) return redraw()
    if (g.tool === 'lasso') {
      const xy: number[] = []
      for (let i = 0; i < g.stroke.pts.length; i += 3) xy.push(g.stroke.pts[i]!, g.stroke.pts[i + 1]!)
      // A tap, or a lasso too small to be a shape, clears the selection.
      setChosen(strokesInPolygon(latest.current.strokes, xy))
      return
    }
    if (g.tool === 'eraser') {
      commit((p) => history.erase(p, touched) > 0)
      return redraw()
    }
    // Fewer points to store and draw, with no visible change at this tolerance.
    g.stroke.pts = simplify(g.stroke.pts, 0.25)
    commit((p) => {
      history.add(p, g.stroke)
      return true
    })
  }

  // --- moving, scaling and rotating the selection ---------------------------------------------
  const grab = (mode: 'move' | 'scale' | 'rotate') => (e: React.PointerEvent<HTMLElement>) => {
    if (gesture.current || !box) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    const rect = live.current!.getBoundingClientRect()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    e.stopPropagation()
    const [x, y] = point(e, rect)
    gesture.current = { kind: 'transform', pointer: e.pointerId, mode, from: [x, y], matrix: null }
    hidden.current = new Set(selection.map((s) => s.id))
    setDragging(true)
    redraw()
  }

  const drag = (e: React.PointerEvent<HTMLElement>) => {
    const g = gesture.current
    if (!g || g.kind !== 'transform' || e.pointerId !== g.pointer || !box) return
    const [x, y] = point(e, live.current!.getBoundingClientRect())
    const cx = box.x + box.w / 2
    const cy = box.y + box.h / 2
    if (g.mode === 'move') g.matrix = move(x - g.from[0], y - g.from[1])
    else if (g.mode === 'scale') {
      // About the opposite (top-left) corner, so the picture grows away from where you started.
      const k = Math.hypot(x - box.x, y - box.y) / Math.max(1, Math.hypot(g.from[0] - box.x, g.from[1] - box.y))
      g.matrix = scaleAbout(Math.max(MIN_SCALE, Math.min(MAX_SCALE, k)), box.x, box.y)
    } else g.matrix = rotateAbout(Math.atan2(y - cy, x - cx) - Math.atan2(g.from[1] - cy, g.from[0] - cx), cx, cy)
    schedule()
  }

  const drop = (cancelled: boolean) => (e: React.PointerEvent<HTMLElement>) => {
    const g = gesture.current
    if (!g || g.kind !== 'transform' || e.pointerId !== g.pointer) return
    if (!cancelled) drag(e) // the lift position counts, not only the last move
    gesture.current = null
    clearLive()
    const ids = hidden.current
    hidden.current = new Set()
    setDragging(false)
    const m = g.matrix
    if (cancelled || !m || m.every((v, i) => Math.abs(v - [1, 0, 0, 1, 0, 0][i]!) < 1e-9)) return redraw()
    // The picture can be dropped partly off the page, but its centre stays on it.
    const moved = selection.map((s) => transformStroke(s, m))
    const b = boundsOf(moved)
    const fixed = b ? compose(m, keepCentreOn(b, PAGE_W, PAGE_H)) : m
    if (!commit((p) => history.transform(p, ids, fixed) > 0)) redraw()
  }

  const insertText=(px?:number,py?:number)=>{
    const objects=latest.current.objects??[]
    if(objects.length>=MAX_OBJECTS)return false
    const x=Math.min(PAGE_W*.8,Math.max(0,px??PAGE_W*.1))
    let y=Math.min(PAGE_H-42,Math.max(0,py??PAGE_H*.1))
    if(py===undefined)for(let i=0;i<objects.length&&objects.some(o=>Math.abs(o.y-y)<45);i++) y=(y+58)%(PAGE_H-48)
    const obj:TextObject={kind:'text',id:uid(),x,y,w:Math.min(PAGE_W*.72,PAGE_W-x),size:Math.min(MAX_TEXT_SIZE,24),color:pen.color,text:''}
    const ok=commit(p=>{history.addObject(p,obj);return true})
    if(ok)setObjectId(obj.id)
    return ok
  }
  useImperativeHandle(controls, () => ({
    undo: () => commit((p) => history.undo(p)),
    redo: () => commit((p) => history.redo(p)),
    deleteSelection: () => {
      if (pickedObject) {
        if (commit((p) => history.removeObject(p, pickedObject.id))) setObjectId(null)
        return
      }
      const ids = new Set(selection.map((s) => s.id))
      if (ids.size && commit((p) => history.erase(p, ids) > 0)) setChosen(EMPTY)
    },
    clearSelection: () => {
      setChosen(EMPTY)
      setObjectId(null)
    },
    addText:insertText,
    format:patch=>{if(pickedObject?.kind==='text')commit(p=>history.updateObject(p,{...pickedObject,...patch}))},
    addImage: ({ asset, width, height, alt }) => {
      if ((latest.current.objects?.length ?? 0) >= MAX_OBJECTS) return false
      const fit = fitImage(width, height, PAGE_W * 0.6, PAGE_H * 0.5)
      const obj: ImageObject = { kind: 'image', id: uid(), x: (PAGE_W - fit.w) / 2, y: PAGE_H * 0.15, w: fit.w, h: fit.h, asset, alt }
      const ok = commit((p) => (history.addObject(p, obj), true))
      if (ok) setObjectId(obj.id)
      return ok
    },
  }))

  const objectLayer = (active: boolean) => (
    <ObjectLayer
      objects={page.objects ?? []}
      urls={urls}
      w={PAGE_W}
      h={PAGE_H}
      active={active}
      selectedId={objectId}
      onSelect={setObjectId} onPlace={insertText}
      onChange={(next) => commit((p) => history.updateObject(p, next))}
    />
  )

  const pct = (v: number, of: number) => `${(v / of) * 100}%`

  return (
    <div className="relative w-full" style={{ aspectRatio: `${PAGE_W} / ${PAGE_H}` }}>
      {page.background ? (
        <PdfPageCanvas db={db} bg={page.background} className="absolute inset-0 block h-full w-full" />
      ) : (
        <PaperCanvas page={page} dark={false} className="absolute inset-0 block h-full w-full" />
      )}
      {objectsOn ? null : objectLayer(false)}
      <canvas ref={ink} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />
      <canvas
        ref={live}
        role="img"
        aria-label={`Page ${page.strokes.length ? `with ${page.strokes.length} strokes` : 'is empty'}. Draw here with a pen, finger or mouse.`}
        className="absolute inset-0 h-full w-full"
        style={{ touchAction: pen.stylusOnly||pen.tool==='move' ? 'pan-x pan-y pinch-zoom' : 'none', cursor: pen.tool==='move'?'grab':pen.tool === 'eraser' ? 'cell' : 'crosshair', pointerEvents: objectsOn ? 'none' : 'auto' }}
        onPointerDown={down}
        onPointerMove={move_}
        onPointerUp={(e) => up(e, false)}
        onPointerCancel={(e) => up(e, true)}
      />
      {objectsOn ? objectLayer(true) : null}
      {box && selection.length ? (
        <div
          data-selection
          className="absolute"
          style={{ left: pct(box.x, PAGE_W), top: pct(box.y, PAGE_H), width: pct(box.w, PAGE_W), height: pct(box.h, PAGE_H), opacity: dragging ? 0 : 1 }}
        >
          <div
            role="group"
            aria-label={`${selection.length} ${selection.length === 1 ? 'stroke' : 'strokes'} selected. Drag to move.`}
            className="absolute inset-0 cursor-move touch-none border-[1.5px] border-dashed border-accent-fill bg-accent-fill/5"
            onPointerDown={grab('move')}
            onPointerMove={drag}
            onPointerUp={drop(false)}
            onPointerCancel={drop(true)}
          />
          <button
            type="button"
            aria-label="Rotate selection"
            className="absolute -top-8 left-1/2 size-5 -translate-x-1/2 cursor-grab touch-none rounded-full border-2 border-accent-fill bg-surface pointer-coarse:size-8"
            onPointerDown={grab('rotate')}
            onPointerMove={drag}
            onPointerUp={drop(false)}
            onPointerCancel={drop(true)}
          />
          <button
            type="button"
            aria-label="Resize selection"
            className="absolute -right-2.5 -bottom-2.5 size-5 cursor-nwse-resize touch-none rounded-[4px] border-2 border-accent-fill bg-surface pointer-coarse:size-8"
            onPointerDown={grab('scale')}
            onPointerMove={drag}
            onPointerUp={drop(false)}
            onPointerCancel={drop(true)}
          />
        </div>
      ) : null}
    </div>
  )
}
