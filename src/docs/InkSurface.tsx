import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react'
import { eraseHits, pickMost, recognise, snapPoints, stretch, type Snap } from './board'
import { HOLD_MS, along, PALM_MS, calm, glide, settling, shake, tick, type Trail } from './feel'
import {
  History,
  boundsOf,
  pageSize,
  compose,
  keepCentreOn,
  move,
  rotateAbout,
  scaleAbout,
  transformStroke,
  type Affine,
  type Page,
  type Stroke,
  type Tool,
} from './ink'
import { cn } from '@/lib/cn'
import type { Db } from './db'
import { MAX_OBJECTS, MAX_TEXT_SIZE, fitImage, type ImageObject, type TextObject } from './objects'
import { ObjectLayer } from './ObjectLayer'
import { useAssetUrls } from './useAssetUrls'
import { PaperCanvas } from './PaperCanvas'
import { PdfPageCanvas } from './PdfPageCanvas'
import { Capture, aheadOf, eventsOf, finished, keepPencil } from './capture'
import { LiveStroke, cachedPath, paintAll, paintStroke, strokePath } from './render'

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
  /** Ends what the hand is doing, because the page is about to go. Handwriting is kept as far as it got. */
  finish: () => void
  /** Removes the selected strokes as one undo step. */
  deleteSelection: () => void
  duplicateSelection: () => void
  /** The strokes selected now, to recolor later whatever has become of the selection. */
  selection: () => ReadonlySet<string>
  recolorSelection: (color: string, ids?: ReadonlySet<string>) => void
  clearSelection: () => void
  /** Puts a new text box on the page and returns whether there was room. */
  addText: (x?:number,y?:number) => boolean
  format:(patch:Partial<Omit<TextObject,"kind"|"id">>)=>void
  /** Puts a stored picture on the page, scaled to fit. */
  addImage: (img: { asset: string; width: number; height: number; alt: string }) => boolean
}

export const ERASER_RADIUS = 10
/** A marker's size is kept as a quarter of its width. */
export const HIGHLIGHTER_FACTOR = 4
/** Canvases bigger than this are slower to draw on than they are sharper to look at. */
const MAX_PIXELS = 14e6
const MIN_SCALE = 0.1
const MAX_SCALE = 10

/** Tools with a tip that is shown instead of the pointer. */
const TIPPED: Tool[] = ['pen', 'highlighter', 'eraser']
const boxFrom = (a: [number, number], b: [number, number]) => ({ x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) })

const uid = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`
const EMPTY: ReadonlySet<string> = new Set()
type Pt = [number, number]

type Gesture =
  /** `rest` is the wait for the pen to be held still; `from` is where, on screen, it last was not. */
  | { kind: 'draw'; pointer: number; stroke: Stroke; hand: Capture; live: LiveStroke; ahead: number[]; rest: number; from: Pt; snap: { to: Snap; at: Pt; since: number } | null }
  | { kind: 'erase'; pointer: number; last: Pt }
  | { kind: 'select'; pointer: number; a: Pt; b: Pt; found: ReadonlySet<string>; also: ReadonlySet<string> }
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
  onPen,
  controls,
  onBusy,
}: {
  page: Page
  /** Where pictures are read from. */
  db: Db | null
  history: History
  pen: Pen
  /** Receives a new page object after a stroke, an erase, a transform, an undo or a redo. `drawn` when it is only a new
   * stroke, which is on the canvas already: showing it anywhere else can wait until the pen rests. */
  onCommit: (page: Page, drawn: boolean) => void
  /** How many strokes are selected, whenever that changes. */
  onText?:(obj:TextObject|undefined)=>void
  onSelect?: (count: number) => void
  /** A real pen touched the page. */
  onPen?: () => void
  /** Says when a hand is on the page and when it has left, so nothing slow begins under it. */
  onBusy?: (busy: boolean) => void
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
  const root = useRef<HTMLDivElement>(null)
  const nib = useRef<HTMLDivElement>(null)
  const frameEl = useRef<HTMLDivElement>(null)
  /** The page the ink layer shows, so a stroke just drawn on it is not drawn again with all the others. */
  const painted = useRef<Page | null>(null)
  /** Canvas pixels for each unit of the page. */
  const [scale, setScale] = useState(() => Math.min(3, window.devicePixelRatio || 1))
  const pan = useRef<{ id: number; x: number; y: number; left: number; top: number; trail: Trail } | null>(null)
  const coasting = useRef(0)
  /** What kind of pointer the gesture belongs to, and when a pen last touched or left the page. */
  const owner = useRef('')
  const penAt = useRef(-Infinity)
  /** Touches taken for the hand that holds the pen, until they lift. */
  const palms = useRef(new Set<number>())
  const [chosen, setChosen] = useState<ReadonlySet<string>>(EMPTY)
  const [objectId, setObjectId] = useState<string | null>(null)
  const objectsOn = pen.tool === 'objects'
  const urls = useAssetUrls(db, page.objects)
  // Only an object still on the page, and only while the tool that shows them is on.
  const pickedObject = objectsOn ? (page.objects ?? []).find((o) => o.id === objectId) : undefined

  // The page prop is the truth between gestures. A commit updates `latest` at once so two quick strokes never clash.
  // One it made itself and has drawn on since is old news: taking it back would lose what came after.
  const made = useRef(new WeakSet<Page>())
  useLayoutEffect(() => {
    if (!made.current.has(page)) latest.current = page
  }, [page])

  // Only the select tool shows a selection, and only strokes still on the page can be in it.
  const selection = useMemo(
    () => (pen.tool === 'select' ? page.strokes.filter((s) => chosen.has(s.id)) : []),
    [pen.tool, page.strokes, chosen],
  )
  const box = useMemo(() => boundsOf(selection), [selection])
  const selectedCount = selection.length + (pickedObject ? 1 : 0)
  useEffect(() => onSelect?.(selectedCount), [selectedCount, onSelect])

  useEffect(()=>onText?.(pickedObject?.kind==='text'?pickedObject:undefined),[pickedObject,onText])
  const redraw = useCallback(() => {
    const ctx = ink.current?.getContext('2d')
    if (ctx) paintAll(ctx, latest.current.strokes, PAGE_W, PAGE_H, hidden.current)
    painted.current = latest.current
  }, [PAGE_W, PAGE_H])

  // As sharp as it is shown: zoomed in, the canvases get more pixels once the zoom has come to rest.
  useEffect(() => {
    const el = root.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let timer = 0
    const fit = () => {
      if (!el.clientWidth) return
      const wanted = (el.clientWidth / PAGE_W) * Math.min(3, window.devicePixelRatio || 1)
      const next = Math.min(Math.max(1, wanted), Math.sqrt(MAX_PIXELS / (PAGE_W * PAGE_H)))
      // One canvas pixel to one of the screen's: anything else is drawn a little soft.
      setScale((s) => (Math.abs(next / s - 1) < 0.001 ? s : next))
    }
    const watch = new ResizeObserver(() => {
      window.clearTimeout(timer)
      timer = window.setTimeout(fit, 140)
    })
    fit()
    watch.observe(el)
    // Another screen, or the browser's own zoom, can change how many pixels there are and not the size.
    const later = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(fit, 140)
    }
    window.addEventListener('resize', later)
    return () => {
      window.removeEventListener('resize', later)
      watch.disconnect()
      window.clearTimeout(timer)
    }
  }, [PAGE_W, PAGE_H])
  useLayoutEffect(() => {
    for (const c of [ink.current, live.current]) {
      if (!c) continue
      c.width = Math.round(PAGE_W * scale)
      c.height = Math.round(PAGE_H * scale)
    }
    redraw()
  }, [redraw, scale, PAGE_W, PAGE_H])

  useEffect(() => {
    if (painted.current !== latest.current) redraw()
  }, [page, redraw])

  const point = (e: PointerEvent | React.PointerEvent, rect: DOMRect): Pt => {
    const x = ((e.clientX - rect.left) / rect.width) * PAGE_W
    const y = ((e.clientY - rect.top) / rect.height) * PAGE_H
    return [x, y]
  }

  const again = useRef(() => {})
  const paintLive = useCallback(() => {
    frame.current = 0
    const g = gesture.current
    const c = live.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx || !g) return
    if (g.kind === 'draw' && !g.snap) {
      ctx.setTransform(c.width / PAGE_W, 0, 0, c.height / PAGE_H, 0, 0)
      // The few points the browser expects next close the gap between the tip and the ink. They are never kept.
      return g.live.paint(ctx, g.stroke, g.hand.settled, g.ahead)
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, c.width, c.height)
    ctx.setTransform(c.width / PAGE_W, 0, 0, c.height / PAGE_H, 0, 0)
    if (g.kind === 'draw') {
      const wide = g.snap ? settling(g.snap.since) : 1
      const s = { ...g.stroke, size: g.stroke.size * wide }
      paintStroke(ctx, s, strokePath(s))
      if (wide > 1) frame.current = requestAnimationFrame(() => again.current())
    } else if (g.kind === 'select') {
      const accent = getComputedStyle(c).getPropertyValue('--color-accent-fill').trim() || '#2563eb'
      const [x, y, w, h] = [Math.min(g.a[0], g.b[0]), Math.min(g.a[1], g.b[1]), Math.abs(g.a[0] - g.b[0]), Math.abs(g.a[1] - g.b[1])]
      ctx.save()
      ctx.strokeStyle = ctx.fillStyle = accent
      ctx.lineJoin = 'round'
      // What would be chosen glows already, before letting go.
      ctx.globalAlpha = 0.35
      ctx.lineWidth = 5
      for (const s of latest.current.strokes) if (g.found.has(s.id)) ctx.stroke(cachedPath(s))
      ctx.globalAlpha = 0.09
      ctx.beginPath()
      ctx.roundRect(x, y, w, h, Math.min(5, w / 2, h / 2))
      ctx.fill()
      ctx.globalAlpha = 0.9
      ctx.lineWidth = 1.5
      ctx.stroke()
      ctx.restore()
    } else if (g.kind === 'transform' && g.matrix) {
      ctx.transform(...g.matrix)
      for (const s of latest.current.strokes) if (hidden.current.has(s.id)) paintStroke(ctx, s)
    }
  }, [PAGE_W, PAGE_H])
  useLayoutEffect(() => {
    again.current = paintLive
    // A resized canvas is empty; what is being drawn goes back on it.
    if (gesture.current?.kind === 'draw') gesture.current.live.again()
    if (gesture.current) paintLive()
  }, [paintLive, scale])

  const schedule = () => {
    if (!frame.current) frame.current = requestAnimationFrame(paintLive)
  }

  const clearLive = () => {
    cancelAnimationFrame(frame.current)
    frame.current = 0
    const lc = live.current
    lc?.getContext('2d')?.clearRect(0, 0, lc.width, lc.height)
  }

  const radius = pen.radius ?? ERASER_RADIUS
  /** The frame that will show what the eraser took, however many times it was moved before then. */
  const wiping = useRef(0)
  const erase = (from: Pt, to: Pt) => {
    const before = hidden.current.size
    along(from, to, radius * 0.7, (x, y) => {
      for (const id of eraseHits(latest.current.strokes, x, y, radius)) hidden.current.add(id)
    })
    if (hidden.current.size !== before && !wiping.current) {
      wiping.current = requestAnimationFrame(() => {
        wiping.current = 0
        redraw()
      })
    }
  }

  /** The tip of the tool in its real size, under the pointer. */
  const showNib = (e: React.PointerEvent, rect: DOMRect) => {
    const el = nib.current
    if (!el) return
    if (e.pointerType === 'pen' && !e.buttons) penAt.current = e.timeStamp
    const wide = pen.tool === 'eraser' ? radius * 2 : pen.tool === 'highlighter' ? pen.size * HIGHLIGHTER_FACTOR : pen.size
    const on = TIPPED.includes(pen.tool) && e.pointerType !== 'touch' && !(e.pointerType === 'pen' && e.buttons && pen.tool !== 'eraser')
    el.style.opacity = on ? '1' : '0'
    if (!on) return
    const px = Math.max(3, (wide * rect.width) / PAGE_W)
    // Written only when it changes: it makes the browser lay the page out again before the next point.
    if (el.style.width !== `${px}px`) el.style.width = el.style.height = `${px}px`
    el.style.transform = `translate(${e.clientX - rect.left - px / 2}px, ${e.clientY - rect.top - px / 2}px)`
    if (e.buttons) el.dataset.down = ''
    else delete el.dataset.down
  }
  const hideNib = () => {
    if (nib.current) nib.current.style.opacity = '0'
  }

  /** Held still, a stroke that was meant to be straight, round or square becomes it, and then follows the pen. */
  const rest = (g: Extract<Gesture, { kind: 'draw' }>) =>
    window.setTimeout(() => {
      if (gesture.current !== g || g.snap) return
      const to = recognise(g.stroke.pts)
      if (!to) return
      const n = g.stroke.pts.length
      g.snap = { to, at: [g.stroke.pts[n - 3]!, g.stroke.pts[n - 2]!], since: performance.now() }
      g.stroke = { ...g.stroke, pts: snapPoints(to) }
      g.ahead = []
      tick()
      schedule()
    }, HOLD_MS)
  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current)
      cancelAnimationFrame(coasting.current)
      cancelAnimationFrame(wiping.current)
      if (gesture.current?.kind === 'draw') window.clearTimeout(gesture.current.rest)
    },
    [],
  )

  /** `added` is the only thing that is new, and goes on top without drawing the rest again. */
  const commit = (change: (draft: Page) => boolean, added?: Stroke) => {
    // Work on a copy: the page in React state is never edited in place.
    const draft: Page = { ...latest.current, strokes: latest.current.strokes.slice() }
    if (!change(draft)) return false
    const same = painted.current === latest.current && !hidden.current.size
    latest.current = draft
    made.current.add(draft)
    const ctx = added && same ? ink.current?.getContext('2d') : null
    if (ctx && added) {
      paintStroke(ctx, added)
      painted.current = draft
    } else redraw()
    onCommit(draft, !!added)
    return true
  }

  const free = () => onBusy?.(false)

  /** Forgets what is being drawn, erased or boxed, as if it never began. */
  const forget = () => {
    const g = gesture.current
    if (!g || g.kind === 'transform') return
    if (g.kind === 'draw') window.clearTimeout(g.rest)
    gesture.current = null
    free()
    hidden.current.clear()
    clearLive()
    redraw()
  }

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'touch') {
      // While a pen is writing, and just after, anything else on the glass is the hand that holds it.
      if (e.isPrimary) palms.current.clear()
      if ((gesture.current && owner.current === 'pen') || e.timeStamp - penAt.current < PALM_MS) {
        palms.current.add(e.pointerId)
        return
      }
      // A second finger makes it a pinch, whatever the first had begun.
      if (!e.isPrimary && gesture.current) return forget()
    } else if (e.pointerType === 'pen') {
      // A pen always gets to write: a palm that was there first gives way.
      penAt.current = e.timeStamp
      pan.current = null
      if (owner.current === 'touch') forget()
      // The lift of the last stroke never came. It is kept as it was, and this one is not lost to it.
      else if (gesture.current?.kind === 'draw') keepStroke(gesture.current)
      else if (gesture.current && gesture.current.kind !== 'transform') forget()
    }
    cancelAnimationFrame(coasting.current)
    // With a pen for writing, fingers move the page. The browser cannot do it: it would take the pen for a finger.
    const finger = e.pointerType === 'touch'
    if (finger ? pen.stylusOnly && pen.tool !== 'move' && pen.tool !== 'objects' : pen.tool === 'move') {
      const scroll = e.currentTarget.closest('main')
      // A second finger is a pinch.
      if (pan.current || !scroll || (finger && !e.isPrimary)) pan.current = null
      else if (!gesture.current) {
        pan.current = { id: e.pointerId, x: e.clientX, y: e.clientY, left: scroll.scrollLeft, top: scroll.scrollTop, trail: [] }
        e.currentTarget.setPointerCapture?.(e.pointerId)
      }
      return
    }
    if (gesture.current || pen.tool === 'objects'||pen.tool==='move') return
    // Beside a resting hand, or as the second finger of a pinch begun too soon, a touch makes no mark.
    if (finger && palms.current.size) return
    if (e.pointerType === 'pen') onPen?.()
    if (e.pointerType === 'mouse' && e.button !== 0) return
    const rect = e.currentTarget.getBoundingClientRect()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    owner.current = e.pointerType
    onBusy?.(true)
    const [x, y] = point(e, rect)
    showNib(e, rect)
    // The other end of a pen that has one always erases.
    if (pen.tool === 'eraser' || (e.pointerType === 'pen' && e.button === 5)) {
      gesture.current = { kind: 'erase', pointer: e.pointerId, last: [x, y] }
      return erase([x, y], [x, y])
    }
    if (pen.tool === 'select') {
      gesture.current = { kind: 'select', pointer: e.pointerId, a: [x, y], b: [x, y], found: EMPTY, also: e.shiftKey ? chosen : EMPTY }
      if (!e.shiftKey) setChosen(EMPTY)
      return
    }
    const highlighter = pen.tool === 'highlighter'
    const hand = new Capture(PAGE_W / rect.width, e.pointerType === 'pen')
    hand.add({ x, y, pressure: e.pressure, at: e.timeStamp })
    // A last use of the layer may have left something on it.
    clearLive()
    gesture.current = {
      kind: 'draw',
      pointer: e.pointerId,
      hand,
      live: new LiveStroke(),
      ahead: [],
      rest: 0,
      from: [e.clientX, e.clientY],
      snap: null,
      stroke: { id: uid(), tool: highlighter ? 'highlighter' : 'pen', color: pen.color, size: highlighter ? pen.size * HIGHLIGHTER_FACTOR : pen.size, pts: hand.pts },
    }
    schedule()
  }

  const move_ = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const start=pan.current
    if (start) {
      if (start.id !== e.pointerId) return showNib(e, e.currentTarget.getBoundingClientRect())
      const scroll = e.currentTarget.closest('main')
      if (!scroll) return
      scroll.scrollLeft = start.left + start.x - e.clientX
      scroll.scrollTop = start.top + start.y - e.clientY
      start.trail = [...start.trail.slice(-12), { t: e.timeStamp, x: e.clientX, y: e.clientY }]
      return
    }
    const g = gesture.current
    const rect = e.currentTarget.getBoundingClientRect()
    showNib(e, rect)
    if (!g || g.kind === 'transform' || e.pointerId !== g.pointer) return
    // A fast pen reports several points per event; skipping them would make strokes polygonal.
    const points = eventsOf(e.nativeEvent)
    if (g.kind === 'erase') {
      for (const ev of points) {
        const [x, y] = point(ev, rect)
        erase(g.last, [x, y])
        g.last = [x, y]
      }
      return
    }
    const [x, y] = point(e, rect)
    if (g.kind === 'select') {
      g.b = [x, y]
      const found = new Set([...g.also, ...pickMost(latest.current.strokes, boxFrom(g.a, g.b))])
      if (found.size > g.found.size) tick()
      g.found = found
      return schedule()
    }
    if (g.snap) {
      g.stroke = { ...g.stroke, pts: snapPoints(stretch(g.snap.to, g.snap.at, [x, y])) }
      return schedule()
    }
    for (const ev of points) {
      const [px, py] = point(ev, rect)
      g.hand.add({ x: px, y: py, pressure: ev.pressure, at: ev.timeStamp })
    }
    g.ahead = aheadOf(e.nativeEvent, g.stroke.pts, (ev) => point(ev, rect))
    if (!g.rest || Math.hypot(e.clientX - g.from[0], e.clientY - g.from[1]) > shake(e.pointerType)) {
      g.from = [e.clientX, e.clientY]
      window.clearTimeout(g.rest)
      g.rest = rest(g)
    }
    schedule()
  }

  /** The stroke joins the page. */
  const keepStroke = (g: Extract<Gesture, { kind: 'draw' }>) => {
    window.clearTimeout(g.rest)
    gesture.current = null
    free()
    // Fewer points to store and draw, with no visible change.
    const done = g.snap ? g.stroke : { ...g.stroke, pts: finished(g.stroke.pts, g.stroke.size, PAGE_W / (live.current?.getBoundingClientRect().width || PAGE_W)) }
    // On the page before it leaves the layer above, so it never blinks.
    commit((p) => {
      history.add(p, done)
      return true
    }, done)
    clearLive()
  }

  const finish = () => {
    const g = gesture.current
    if (g?.kind === 'draw' && owner.current === 'pen' && g.stroke.pts.length >= 9) keepStroke(g)
    else forget()
    free()
  }
  const finishLater = useRef(finish)
  useLayoutEffect(() => {
    finishLater.current = finish
  })
  useLayoutEffect(() => () => finishLater.current(), [])

  const up = (e: React.PointerEvent<HTMLCanvasElement>, cancelled: boolean) => {
    if (e.pointerType === 'pen') penAt.current = e.timeStamp
    palms.current.delete(e.pointerId)
    const let_go = pan.current
    if (let_go?.id === e.pointerId) {
      pan.current = null
      const scroll = e.currentTarget.closest('main')
      if (scroll && !cancelled) glide(scroll, let_go.trail, e.timeStamp, coasting)
      return
    }
    const g = gesture.current
    if (!g || g.kind === 'transform' || e.pointerId !== g.pointer) return
    if (nib.current) delete nib.current.dataset.down
    if (g.kind === 'draw') {
      // The system can take a pen away in the middle of a letter. What it wrote is writing, and stays.
      if (cancelled && (e.pointerType !== 'pen' || g.stroke.pts.length < 9)) return forget()
      if (!cancelled && !g.snap) {
        const [x, y] = point(e, e.currentTarget.getBoundingClientRect())
        g.hand.add({ x, y, pressure: 0, at: e.timeStamp })
      }
      return keepStroke(g)
    }
    gesture.current = null
    free()
    cancelAnimationFrame(wiping.current)
    wiping.current = 0
    const touched = new Set(hidden.current)
    hidden.current.clear()
    if (cancelled) {
      clearLive()
      return redraw()
    }
    if (g.kind === 'select') {
      clearLive()
      // A tap takes the stroke under it.
      const tap = Math.hypot(g.b[0] - g.a[0], g.b[1] - g.a[1]) < 5
      const under = tap ? [...eraseHits(latest.current.strokes, g.a[0], g.a[1], 8)].at(-1) : undefined
      setChosen(tap ? new Set([...g.also, ...(under ? [under] : [])]) : new Set([...g.also, ...pickMost(latest.current.strokes, boxFrom(g.a, g.b))]))
      return
    }
    commit((p) => history.erase(p, touched) > 0)
    redraw()
  }

  // --- moving, scaling and rotating the selection ---------------------------------------------
  const grab = (mode: 'move' | 'scale' | 'rotate') => (e: React.PointerEvent<HTMLElement>) => {
    if (gesture.current || !box) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    const rect = live.current!.getBoundingClientRect()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    e.stopPropagation()
    const [x, y] = point(e, rect)
    gesture.current = { kind: 'transform', pointer: e.pointerId, mode, from: [x, y], matrix: [1, 0, 0, 1, 0, 0] }
    hidden.current = new Set(selection.map((s) => s.id))
    redraw()
    schedule()
  }

  /** The frame goes along with what is in it. */
  const holdFrame = (m: Affine | null) => {
    const el = frameEl.current
    if (!el) return
    if (!m || !box) return void (el.style.transform = '')
    const k = live.current!.getBoundingClientRect().width / PAGE_W
    const [a, b, c, d, x, y] = m
    el.style.transform = `matrix(${a}, ${b}, ${c}, ${d}, ${(a * box.x + c * box.y + x - box.x) * k}, ${(b * box.x + d * box.y + y - box.y) * k})`
  }
  // Let go, the frame is where the strokes now are.
  useLayoutEffect(() => {
    if (frameEl.current && !gesture.current) frameEl.current.style.transform = ''
  }, [box])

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
    holdFrame(g.matrix)
    schedule()
  }

  const drop = (cancelled: boolean) => (e: React.PointerEvent<HTMLElement>) => {
    const g = gesture.current
    if (!g || g.kind !== 'transform' || e.pointerId !== g.pointer) return
    if (!cancelled) drag(e) // the lift position counts, not only the last move
    gesture.current = null
    const ids = hidden.current
    hidden.current = new Set()
    const m = g.matrix
    if (cancelled || !m || m.every((v, i) => Math.abs(v - [1, 0, 0, 1, 0, 0][i]!) < 1e-9)) {
      holdFrame(null)
      redraw()
      return clearLive()
    }
    // The picture can be dropped partly off the page, but its centre stays on it.
    const moved = selection.map((s) => transformStroke(s, m))
    const b = boundsOf(moved)
    const fixed = b ? compose(m, keepCentreOn(b, PAGE_W, PAGE_H)) : m
    if (!commit((p) => history.transform(p, ids, fixed) > 0)) {
      holdFrame(null)
      redraw()
    }
    clearLive()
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
    finish,
    deleteSelection: () => {
      if (pickedObject) {
        if (commit((p) => history.removeObject(p, pickedObject.id))) setObjectId(null)
        return
      }
      const ids = new Set(selection.map((s) => s.id))
      if (ids.size && commit((p) => history.erase(p, ids) > 0)) setChosen(EMPTY)
    },
    duplicateSelection: () => {
      const copies = selection.map((s) => ({ ...transformStroke(s, move(18, 18)), id: uid() }))
      if (!copies.length) return
      commit((p) => {
        history.addAll(p, copies)
        return true
      })
      setChosen(new Set(copies.map((s) => s.id)))
    },
    selection: () => new Set(selection.map((s) => s.id)),
    recolorSelection: (color, ids) => void commit((p) => history.recolor(p, ids ?? new Set(selection.map((s) => s.id)), color) > 0),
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

  useEffect(() => (live.current ? keepPencil(live.current, () => true, () => gesture.current !== null) : undefined), [])

  const pct = (v: number, of: number) => `${(v / of) * 100}%`

  return (
    <div ref={root} className="ink-root relative w-full" data-tool={pen.tool} style={{ aspectRatio: `${PAGE_W} / ${PAGE_H}` }}>
      {page.background ? (
        <PdfPageCanvas db={db} bg={page.background} className="absolute inset-0 block h-full w-full" />
      ) : (
        <PaperCanvas page={page} dark={false} width={(PAGE_W * scale) / Math.min(3, window.devicePixelRatio || 1)} className="absolute inset-0 block h-full w-full" />
      )}
      {objectsOn ? null : objectLayer(false)}
      <canvas ref={ink} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />
      <canvas
        ref={live}
        role="img"
        aria-label={`Page ${page.strokes.length ? `with ${page.strokes.length} strokes` : 'is empty'}. Draw here with a pen, finger or mouse.`}
        className="absolute inset-0 h-full w-full"
        style={{ touchAction: pen.tool==='move' ? 'pan-x pan-y pinch-zoom' : 'none', cursor: pen.tool==='move'?'grab':TIPPED.includes(pen.tool) ? 'none' : 'crosshair', pointerEvents: objectsOn ? 'none' : 'auto' }}
        onPointerDown={down}
        onPointerMove={move_}
        onPointerUp={(e) => up(e, false)}
        onPointerCancel={(e) => up(e, true)}
        onLostPointerCapture={(e) => up(e, true)}
        onPointerLeave={hideNib}
      />
      <div ref={nib} aria-hidden="true" className="ink-nib" data-kind={pen.tool} style={{ color: pen.color }} />
      {objectsOn ? objectLayer(true) : null}
      {box && selection.length ? (
        <div
          ref={frameEl}
          data-selection
          className={cn('ink-frame', !calm() && 'ink-frame-in')}
          style={{ left: pct(box.x, PAGE_W), top: pct(box.y, PAGE_H), width: pct(box.w, PAGE_W), height: pct(box.h, PAGE_H) }}
        >
          <div
            role="group"
            aria-label={`${selection.length} ${selection.length === 1 ? 'stroke' : 'strokes'} selected. Drag to move.`}
            className="ink-body"
            onPointerDown={grab('move')}
            onPointerMove={drag}
            onPointerUp={drop(false)}
            onPointerCancel={drop(true)}
          />
          <button
            type="button"
            aria-label="Rotate selection"
            className="ink-grip ink-turn"
            onPointerDown={grab('rotate')}
            onPointerMove={drag}
            onPointerUp={drop(false)}
            onPointerCancel={drop(true)}
          />
          <button
            type="button"
            aria-label="Resize selection"
            className="ink-grip ink-size"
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
