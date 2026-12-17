import { ArrowLeft, ArrowUpRight, Circle, Copy, Download, Ellipsis, Eraser, FileText, Hand, Highlighter, ImagePlus, Maximize, Minus, MousePointer2, PenLine, PenTool, Plus, Redo2, Shapes, Slash, Square, StickyNote, Trash2, Type, Undo2 } from 'lucide-react'
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type MouseEvent as ReactMouse, type PointerEvent as ReactPointer } from 'react'
import { flushSync } from 'react-dom'
import { Button, IconButton } from '@/components/ui/Button'
import { Menu } from '@/components/ui/Menu'
import { closeDocument } from '@/lib/morph'
import { useUiStore } from '@/store/useUiStore'
import { ImageRefused, prepareImage, putAsset } from './assets'
import { BoardHistory, STICKY_COLORS, boxOf, clampZoom, contentBox, dotGrid, eraseHits, fitTo, keepNear, keepObject, pickAt, pickIn, recognise, shapePoints, snapPoints, stretch, strokeBox, touches, transformScene, union, zoomAt, type Camera, type Scene, type Shape, type Snap } from './board'
import { PEN_ONLY, PEN_SEEN, keep, keepView, penOnly, read, readKit, readView, type Kit } from './boardPrefs'
import { BoardThings } from './BoardThings'
import type { Db, DocMeta } from './db'
import { downloadBlob, fileNameFor } from './download'
import { scaleAbout, type Affine, type Box, type Page, type Stroke } from './ink'
import { MAX_OBJECTS, MAX_TEXT, fitImage, type PageObject } from './objects'
import { uid } from './pages'
import { COLORS, ERASER, MARKER, PEN, toRange } from './penDefaults'
import { HOLD_MS, PALM_MS, along, settling, shake, tick } from './feel'
import { AnyColor, SizeBar, Swatch } from './SizeBar'
import { Capture, aheadOf, eventsOf, finished, keepPencil } from './capture'
import { LiveStroke, cachedPath, paintStroke, strokePath } from './render'
import { useAssetUrls } from './useAssetUrls'
import { useBoardDoc } from './useBoardDoc'
import { useStorageHealth } from './useStorageHealth'
import './board.css'

type BoardTool = 'select' | 'hand' | 'pen' | 'highlighter' | 'eraser' | 'sticky' | 'text' | 'shape'
type Icon = ComponentType<{ className?: string }>

const TOOLS: { tool: BoardTool; label: string; key: string; icon: Icon }[] = [
  { tool: 'select', label: 'Select', key: 'v', icon: MousePointer2 },
  { tool: 'hand', label: 'Move around', key: 'm', icon: Hand },
  { tool: 'pen', label: 'Pen', key: 'p', icon: PenLine },
  { tool: 'highlighter', label: 'Highlighter', key: 'h', icon: Highlighter },
  { tool: 'eraser', label: 'Eraser', key: 'e', icon: Eraser },
  { tool: 'shape', label: 'Shapes', key: 's', icon: Shapes },
  { tool: 'sticky', label: 'Sticky note', key: 'n', icon: StickyNote },
  { tool: 'text', label: 'Text', key: 't', icon: Type },
]
const SHAPE_TOOLS: { shape: Shape; label: string; icon: Icon }[] = [
  { shape: 'rect', label: 'Rectangle', icon: Square },
  { shape: 'ellipse', label: 'Ellipse', icon: Circle },
  { shape: 'line', label: 'Line', icon: Slash },
  { shape: 'arrow', label: 'Arrow', icon: ArrowUpRight },
]
/** Tools that put something down, which a finger does not do once there is a pen. */
const WRITES: BoardTool[] = ['pen', 'highlighter', 'eraser', 'shape']
const STICKY = 200
/** Tools with a tip that is shown instead of the pointer. */
const TIPPED: BoardTool[] = ['pen', 'highlighter', 'eraser']
const NONE: ReadonlySet<string> = new Set()

const still = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

type Pt = [number, number]
type Trail = { t: number; x: number; y: number }[]
type Gesture = { id: number } & (
  | { kind: 'draw'; stroke: Stroke; hand: Capture; live: LiveStroke; ahead: number[]; rest: number; from: Pt; snap: { to: Snap; at: Pt; since: number } | null }
  | { kind: 'erase'; gone: Set<string>; last: Pt }
  | { kind: 'shape'; stroke: Stroke; a: Pt; b: Pt }
  | { kind: 'pan'; at: Pt; trail: Trail }
  | { kind: 'box'; a: Pt; b: Pt; add: ReadonlySet<string> }
  | { kind: 'place'; a: Pt }
  /** `tap` is what to write in if the pointer never moves. */
  | { kind: 'move'; a: Pt; start: Pt; ids: ReadonlySet<string>; moved: boolean; tap: string | null }
  | { kind: 'scale'; box: Box }
)

/**
 * A whiteboard: ink, sticky notes, text, shapes and pictures on a board with no edge. While a hand is on it nothing in
 * React changes: the view and the stroke in progress are drawn straight to the screen, once per frame.
 */
export default function Whiteboard({ db, owner, initialMeta, initialPage }: { db: Db; owner: string; initialMeta: DocMeta; initialPage: Page }) {
  const showToast = useUiStore((s) => s.showToast)
  const busy = useRef(false)
  const { meta, page, latest, status, problem, writer, readOnly, change, catchUp, write, rename } = useBoardDoc(db, owner, initialMeta, initialPage, busy)
  const storage = useStorageHealth()
  const [history] = useState(() => new BoardHistory())
  const [chosenTool, setTool] = useState<BoardTool>(() => (initialPage.strokes.length || initialPage.objects?.length ? 'select' : 'pen'))
  const tool: BoardTool = readOnly ? 'hand' : chosenTool
  const [kit, setKit] = useState(readKit)
  // A color can arrive late, as the picker closes: it joins the kit as it is by then.
  const latestKit = useRef(kit)
  useLayoutEffect(() => {
    latestKit.current = kit
  }, [kit])
  const setUp = (patch: Partial<Kit>) => {
    const next = { ...latestKit.current, ...patch }
    setKit(next)
    keep('college-hub.board-kit', next)
  }
  const [selected, setSelected] = useState<ReadonlySet<string>>(NONE)
  const [editing, setEditing] = useState<string | null>(null)
  const [lost, setLost] = useState(false)
  const [spaced, setSpaced] = useState(false)
  const [menu, setMenu] = useState<HTMLElement | null>(null)
  const [making, setMaking] = useState(false)
  const objects = useMemo(() => page.objects ?? [], [page.objects])
  const urls = useAssetUrls(db, objects)

  const stage = useRef<HTMLDivElement>(null)
  const dots = useRef<HTMLCanvasElement>(null)
  const ink = useRef<HTMLCanvasElement>(null)
  const live = useRef<HTMLCanvasElement>(null)
  const layer = useRef<HTMLDivElement>(null)
  const frameEl = useRef<HTMLDivElement>(null)
  const barEl = useRef<HTMLDivElement>(null)
  const zoomEl = useRef<HTMLSpanElement>(null)
  const pictures = useRef<HTMLInputElement>(null)

  const cam = useRef<Camera>({ x: 0, y: 0, z: 1 })
  const size = useRef({ w: 0, h: 0, dpr: 1 })
  const gesture = useRef<Gesture | null>(null)
  const pinch = useRef<{ a: number; b: number; d: number; mid: Pt; began: number; far: number; trail: Trail } | null>(null)
  const fingers = useRef(new Map<number, Pt>())
  /** Touches taken for the hand that holds the pen, until they lift. */
  const palms = useRef(new Set<number>())
  /** Not drawn with the rest: being erased, or following the pointer. */
  const hidden = useRef<ReadonlySet<string>>(NONE)
  /** What a drag is doing to the selection, before it is kept. */
  const shift = useRef<Affine | null>(null)
  const hover = useRef<Pt | null>(null)
  const frame = useRef(0)
  const boardChanged = useRef(false)
  /** Only the view changed since the last frame. */
  const looked = useRef(false)
  /** The last full drawing of the ink: from where, when, and how long it took. */
  /** The board the ink layer shows now, all of it and nothing else; null when it is not that simple. */
  const inked = useRef<Page | null>(null)
  const drawn = useRef<{ cam: Camera; at: number; cost: number; later: number }>({ cam: { x: 0, y: 0, z: 1 }, at: 0, cost: 0, later: 0 })
  const motion = useRef(0)
  const goal = useRef<{ z: number; sx: number; sy: number } | null>(null)
  /** Once a pen has touched the board, fingers move it and only the pen writes, unless the student wants both. */
  const [penWrites, setPenWrites] = useState(penOnly)
  const [penKnown, setPenKnown] = useState(() => read<unknown>(PEN_SEEN, false) === true)
  /** When a pen last left the board; infinite while it is on it. */
  const penAt = useRef(-Infinity)
  /** The text box just made, which goes without a trace if nothing is typed in it. */
  const fresh = useRef<{ id: string; before: Scene | null } | null>(null)

  const scene = (): Scene => ({ strokes: latest.current.strokes, objects: latest.current.objects ?? [] })
  const selection = useMemo(() => {
    const strokes = page.strokes.filter((s) => selected.has(s.id))
    const things = objects.filter((o) => selected.has(o.id))
    return { strokes, things, box: union([...strokes.map(strokeBox), ...things.map(boxOf)]) }
  }, [page.strokes, objects, selected])
  const box = useRef<Box | null>(null)

  // --- Drawing the screen -----------------------------------------------------------

  /** Puts the frame around the selection, and its buttons, where the selection is on screen. */
  const place = () => {
    const el = frameEl.current
    const b = box.current
    if (!el || !b) return
    const { x, y, z } = cam.current
    const m = shift.current ?? [1, 0, 0, 1, 0, 0]
    const at = { left: (b.x * m[0] + m[4] - x) * z - 6, top: (b.y * m[0] + m[5] - y) * z - 6, w: b.w * m[0] * z + 12, h: b.h * m[0] * z + 12 }
    el.style.transform = `translate(${at.left}px, ${at.top}px)`
    el.style.width = `${at.w}px`
    el.style.height = `${at.h}px`
    const bar = barEl.current
    if (!bar) return
    const wide = bar.offsetWidth
    const above = at.top - bar.offsetHeight - 14
    const top = above > 64 ? above : Math.min(at.top + at.h + 14, size.current.h - 140)
    bar.style.transform = `translate(${Math.max(8, Math.min(size.current.w - wide - 8, at.left + at.w / 2 - wide / 2))}px, ${Math.max(64, top)}px)`
  }

  const paintDots = (g: CanvasRenderingContext2D) => {
    const { w, h, dpr } = size.current
    const { x, y, z } = cam.current
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, w, h)
    const { step, fade } = dotGrid(z)
    const r = Math.max(1.25, Math.min(1.8, z * 1.6))
    const [i0, j0] = [Math.floor(x / step), Math.floor(y / step)]
    for (const strong of [true, false]) {
      g.fillStyle = `rgba(60, 72, 88, ${0.4 * (strong ? 1 : fade)})`
      g.beginPath()
      for (let i = i0; (i * step - x) * z < w; i++)
        for (let j = j0; (j * step - y) * z < h; j++) if ((i % 2 === 0 && j % 2 === 0) === strong) g.rect((i * step - x) * z - r / 2, (j * step - y) * z - r / 2, r, r)
      g.fill()
    }
  }

  // The next frame draws with what is on the board then, not with what was there when it was asked for.
  const painter = useRef(() => {})
  const paint = () => {
    frame.current = 0
    const { w, h, dpr } = size.current
    const { x, y, z } = cam.current
    const aim = (ctx: CanvasRenderingContext2D) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
      ctx.setTransform(z * dpr, 0, 0, z * dpr, -x * z * dpr, -y * z * dpr)
    }
    if (boardChanged.current) {
      boardChanged.current = false
      const moving = looked.current
      looked.current = false
      const was = inked.current
      inked.current = null
      const all = latest.current.strokes
      const c0 = drawn.current.cam
      // A stroke just drawn goes on top of the ones that are there already.
      const here = !moving && was && c0.x === x && c0.y === y && c0.z === z && !hidden.current.size && !ink.current?.style.transform
      const only = here && was.strokes.length + 1 === all.length && was.strokes.every((s, i) => s === all[i])
      const top = only ? ink.current?.getContext('2d') : null
      if (here && was === latest.current) inked.current = was
      else if (top) {
        top.setTransform(z * dpr, 0, 0, z * dpr, -x * z * dpr, -y * z * dpr)
        paintStroke(top, all.at(-1)!)
        inked.current = latest.current
        setLost(false)
      } else {
      const d = dots.current?.getContext('2d')
      if (d) paintDots(d)
      const d0 = drawn.current
      const started = performance.now()
      const el = ink.current
      window.clearTimeout(d0.later)
      // A very full board takes longer to draw than a frame lasts. While it is moving, the last drawing is moved along
      // instead, and the ink is drawn again a few times a second and as soon as the board is still.
      if (el && moving && d0.cost > 9 && started - d0.at < d0.cost * 7) {
        const k = z / d0.cam.z
        el.style.transform = `translate(${(d0.cam.x - x) * z}px, ${(d0.cam.y - y) * z}px) scale(${k})`
        d0.later = window.setTimeout(() => {
          boardChanged.current = true
          looked.current = false
          painter.current()
        }, 90)
      } else {
        const view = { x, y, w: w / z, h: h / z }
        let seen = latest.current.objects?.some((o) => touches(boxOf(o), view)) ?? false
        const c = el?.getContext('2d')
        if (c) aim(c)
        for (const s of latest.current.strokes) {
          if (!touches(strokeBox(s), view)) continue
          seen = true
          if (c && !hidden.current.has(s.id)) paintStroke(c, s)
        }
        if (el) el.style.transform = ''
        drawn.current = { cam: cam.current, at: performance.now(), cost: performance.now() - started, later: 0 }
        if (!hidden.current.size) inked.current = latest.current
        setLost(!seen && latest.current.strokes.length + (latest.current.objects?.length ?? 0) > 0)
      }
      }
      if (layer.current) layer.current.style.transform = `translate(${-x * z}px, ${-y * z}px) scale(${z})`
      if (zoomEl.current) zoomEl.current.textContent = `${Math.round(z * 100)}%`
    }
    const l = live.current?.getContext('2d')
    const g = gesture.current
    if (l && g?.kind === 'draw' && !g.snap) {
      l.setTransform(z * dpr, 0, 0, z * dpr, -x * z * dpr, -y * z * dpr)
      // The few points the browser expects next close the gap between the tip and the ink. They are never kept.
      g.live.paint(l, g.stroke, g.hand.settled, g.ahead)
    } else if (l) {
      aim(l)
      if (g?.kind === 'draw' || g?.kind === 'shape') {
        const wide = g.kind === 'draw' && g.snap ? settling(g.snap.since) : 1
        const s = { ...g.stroke, size: g.stroke.size * wide }
        if (s.pts.length) paintStroke(l, s, strokePath(s))
        if (wide > 1 && !frame.current) frame.current = requestAnimationFrame(() => painter.current())
      } else if (g?.kind === 'box') {
        const r: [number, number, number, number] = [Math.min(g.a[0], g.b[0]), Math.min(g.a[1], g.b[1]), Math.abs(g.b[0] - g.a[0]), Math.abs(g.b[1] - g.a[1])]
        l.fillStyle = 'rgba(37, 99, 235, 0.07)'
        l.strokeStyle = 'rgba(37, 99, 235, 0.65)'
        l.lineWidth = 1 / z
        l.fillRect(...r)
        l.strokeRect(...r)
      } else if (shift.current) {
        l.transform(...shift.current)
        for (const s of latest.current.strokes) if (hidden.current.has(s.id)) paintStroke(l, s, cachedPath(s))
      }
      // The tip of the tool in its real size, under the pointer.
      if (hover.current && TIPPED.includes(tool) && !(g && g.kind !== 'erase')) {
        const rubber = tool === 'eraser'
        l.beginPath()
        l.arc(hover.current[0], hover.current[1], rubber ? kit.eraser / 2 / z : Math.max(1.5 / z, (tool === 'pen' ? kit.size : kit.marker) / 2), 0, Math.PI * 2)
        l.fillStyle = rubber ? (g ? 'rgba(120, 130, 145, 0.26)' : 'rgba(120, 130, 145, 0.12)') : tool === 'pen' ? kit.pen : `${kit.highlighter}66`
        l.strokeStyle = rubber ? 'rgba(80, 90, 105, 0.6)' : 'rgba(255, 255, 255, 0.9)'
        l.lineWidth = 1.25 / z
        l.fill()
        l.stroke()
      }
    }
    place()
  }
  useLayoutEffect(() => {
    painter.current = paint
  })
  const draw = useCallback((board = false) => {
    if (board) {
      boardChanged.current = true
      looked.current = false
    }
    if (!frame.current) frame.current = requestAnimationFrame(() => painter.current())
  }, [])
  const look = (c: Camera) => {
    cam.current = keepNear(c, size.current.w, size.current.h)
    const only = !boardChanged.current || looked.current
    draw(true)
    looked.current = only
  }

  useLayoutEffect(() => {
    box.current = selection.box
    painter.current()
  }, [selection, editing, tool])
  useEffect(() => draw(true), [page, draw])
  useEffect(() => draw(), [tool, draw])

  // --- Moving the view --------------------------------------------------------------

  const stop = () => {
    cancelAnimationFrame(motion.current)
    motion.current = 0
    goal.current = null
  }
  /** Runs `step` every frame with the milliseconds since the last one, until it says it is done. */
  const animate = (step: (dt: number) => boolean) => {
    cancelAnimationFrame(motion.current)
    let last = performance.now()
    const tick = (now: number) => {
      const dt = Math.max(0, Math.min(48, now - last))
      last = now
      motion.current = step(dt) ? requestAnimationFrame(tick) : 0
    }
    motion.current = requestAnimationFrame(tick)
  }
  /** Glides to a view: the zoom changes evenly and the middle of the screen travels straight there. */
  const flyTo = (to: Camera) => {
    stop()
    if (still()) return look(to)
    const { w, h } = size.current
    const from = cam.current
    const mid = (c: Camera): Pt => [c.x + w / 2 / c.z, c.y + h / 2 / c.z]
    const [a, b] = [mid(from), mid(to)]
    let t = 0
    animate((dt) => {
      t = Math.min(1, t + dt / 420)
      const e = 1 - (1 - t) ** 4
      const z = from.z * (to.z / from.z) ** e
      look({ z, x: a[0] + (b[0] - a[0]) * e - w / 2 / z, y: a[1] + (b[1] - a[1]) * e - h / 2 / z })
      return t < 1
    })
  }
  /** For a mouse wheel's notches and the buttons, which would otherwise jump. */
  const glideZoom = (factor: number, sx = size.current.w / 2, sy = size.current.h / 2) => {
    const z = clampZoom((goal.current?.z ?? cam.current.z) * factor)
    if (still()) return look(zoomAt(cam.current, z, sx, sy))
    const running = goal.current !== null
    goal.current = { z, sx, sy }
    if (running) return
    animate((dt) => {
      const g = goal.current
      if (!g) return false
      const near = Math.abs(Math.log(g.z / cam.current.z)) < 0.002
      look(zoomAt(cam.current, near ? g.z : cam.current.z * (g.z / cam.current.z) ** (1 - Math.exp(-dt / 55)), g.sx, g.sy))
      if (near) goal.current = null
      return !near
    })
  }
  /** Lets go of the board, and it coasts. */
  const coast = (trail: Trail) => {
    const end = trail.at(-1)
    const start = end && trail.find((p) => end.t - p.t < 90)
    if (!end || !start || end.t - start.t < 8 || performance.now() - end.t > 60 || still()) return
    let vx = (end.x - start.x) / (end.t - start.t)
    let vy = (end.y - start.y) / (end.t - start.t)
    animate((dt) => {
      const c = cam.current
      look({ ...c, x: c.x - (vx * dt) / c.z, y: c.y - (vy * dt) / c.z })
      const slow = Math.exp(-dt / 260)
      vx *= slow
      vy *= slow
      return Math.hypot(vx, vy) > 0.02
    })
  }
  const fit = () => flyTo(fitTo(contentBox(scene()), size.current.w, size.current.h, size.current.w < 600 ? 40 : 110))

  const resize = useEffectEvent(() => {
    const el = stage.current
    if (!el) return
    const w = el.clientWidth
    const h = el.clientHeight
    const dpr = Math.min(3, window.devicePixelRatio || 1)
    const first = !size.current.w
    // The middle of the view stays in the middle when the window changes shape.
    if (!first) cam.current = { ...cam.current, x: cam.current.x + (size.current.w - w) / 2 / cam.current.z, y: cam.current.y + (size.current.h - h) / 2 / cam.current.z }
    size.current = { w, h, dpr }
    for (const c of [dots.current, ink.current, live.current]) {
      if (!c) continue
      c.width = Math.round(w * dpr)
      c.height = Math.round(h * dpr)
    }
    if (first) cam.current = readView(initialMeta.id) ?? fitTo(contentBox(scene()), w, h)
    boardChanged.current = true
    inked.current = null
    if (gesture.current?.kind === 'draw') gesture.current.live.again()
    cancelAnimationFrame(frame.current)
    paint()
  })
  useLayoutEffect(() => {
    resize()
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => resize())
    if (stage.current) watch?.observe(stage.current)
    // Another screen, or the browser's own zoom, can change how many pixels there are and not the size.
    const later = () => Math.min(3, window.devicePixelRatio || 1) !== size.current.dpr && resize()
    window.addEventListener('resize', later)
    return () => {
      window.removeEventListener('resize', later)
      watch?.disconnect()
      cancelAnimationFrame(frame.current)
      cancelAnimationFrame(motion.current)
      window.clearTimeout(drawn.current.later)
      frame.current = 0
      if (size.current.w) keepView(initialMeta.id, cam.current)
    }
  }, [initialMeta.id])

  // --- Changing the board -----------------------------------------------------------

  const show = (next: Scene, drawn = false) => change({ ...latest.current, strokes: next.strokes, objects: next.objects, rev: latest.current.rev + 1 }, drawn)
  /** `drawn` when it is only a new stroke: what else shows the board can wait until the pen rests. */
  const commit = (next: Scene, join?: string, drawn = false) => {
    if (readOnly) return
    history.record(scene(), join)
    show(next, drawn)
  }
  const step = (which: 'undo' | 'redo') => {
    if (readOnly) return
    const made = fresh.current?.id
    ;(document.activeElement as HTMLElement | null)?.closest('textarea')?.blur()
    // Leaving an empty new box already took it back.
    if (made && !latest.current.objects?.some((o) => o.id === made)) return
    const from = scene()
    const empty = (s: Scene) => s.objects.filter((o) => o.kind === 'text' && !o.fill && !o.text.trim()).map((o) => o.id)
    const before = new Set(empty(from))
    let next = history[which](from)
    // Never stops at a text box with nothing in it, which nobody could see.
    while (next && empty(next).some((id) => !before.has(id))) {
      const more = history[which](next)
      if (!more) break
      next = more
    }
    if (next) show(next)
  }
  const undo = () => step('undo')
  const redo = () => step('redo')
  const remove = () => {
    if (!selection.box) return
    const s = scene()
    commit({ strokes: s.strokes.filter((k) => !selected.has(k.id)), objects: s.objects.filter((o) => !selected.has(o.id)) })
    setSelected(NONE)
  }
  const full = () => showToast({ message: `A whiteboard holds up to ${MAX_OBJECTS} notes, text boxes and pictures.` })
  const duplicate = () => {
    const s = scene()
    const copy = transformScene({ strokes: s.strokes.filter((k) => selected.has(k.id)), objects: s.objects.filter((o) => selected.has(o.id)) }, selected, [1, 0, 0, 1, 24, 24])
    if (s.objects.length + copy.objects.length > MAX_OBJECTS) return full()
    const strokes = copy.strokes.map((k) => ({ ...k, id: uid() }))
    const things = copy.objects.map((o) => ({ ...o, id: uid() }))
    commit({ strokes: [...s.strokes, ...strokes], objects: [...s.objects, ...things] })
    setSelected(new Set([...strokes, ...things].map((k) => k.id)))
  }
  const recolor = (color: string, sticky: boolean) => {
    const s = scene()
    commit({
      strokes: sticky ? s.strokes : s.strokes.map((k) => (selected.has(k.id) ? { ...k, color } : k)),
      objects: s.objects.map((o) => (!selected.has(o.id) || o.kind !== 'text' ? o : sticky ? { ...o, fill: color } : { ...o, color })),
    })
  }
  const add = (o: PageObject): boolean => {
    const s = scene()
    if (s.objects.length >= MAX_OBJECTS) {
      full()
      return false
    }
    commit({ ...s, objects: [...s.objects, keepObject(o)] })
    setSelected(new Set([o.id]))
    setTool('select')
    return true
  }
  /** Made at a size that can be read now, whatever the zoom. */
  const readable = () => Math.max(0.5, Math.min(3, 1 / cam.current.z))
  const writeAt = ([x, y]: Pt, sticky: boolean) => {
    const k = readable()
    const id = uid()
    const made = sticky
      ? add({ kind: 'text', id, x: x - (STICKY * k) / 2, y: y - (STICKY * k) / 2, w: STICKY * k, size: 20 * k, color: COLORS[0].value, text: '', fill: kit.sticky })
      : add({ kind: 'text', id, x, y: y - 15 * k, w: 280 * k, size: 24 * k, color: kit.pen, text: '' })
    if (!made) return
    fresh.current = { id, before: history.last }
    setEditing(id)
  }
  const typed = (id: string, text: string, h: number) => {
    const s = scene()
    commit({ ...s, objects: s.objects.map((o) => (o.id === id && o.kind === 'text' ? { ...o, text, ...(h ? { h } : {}) } : o)) }, `text ${id}`)
  }
  /** Text nobody typed in goes away by itself. */
  const finish = (id: string) => {
    setEditing((e) => (e === id ? null : e))
    const before = fresh.current?.id === id ? fresh.current.before : null
    fresh.current = null
    const s = scene()
    const o = s.objects.find((x) => x.id === id)
    if (!o || o.kind !== 'text' || o.fill || o.text.trim()) return
    const without = { ...s, objects: s.objects.filter((x) => x.id !== id) }
    // Nothing came of it: the steps that made it, and any typing taken back since, go too.
    if (before && history.forget(before)) show(without)
    else commit(without)
    setSelected(NONE)
  }

  const addPicture = async (file: File, at?: Pt) => {
    try {
      const img = await prepareImage(file)
      const asset = await putAsset(db, img.bytes, img.mime)
      const { w, h } = size.current
      const { x, y, z } = cam.current
      const fitted = fitImage(img.width, img.height, (w * 0.5) / z, (h * 0.5) / z)
      const [cx, cy] = at ?? [x + w / 2 / z, y + h / 2 / z]
      add({ kind: 'image', id: uid(), x: cx - fitted.w / 2, y: cy - fitted.h / 2, ...fitted, asset, alt: file.name.replace(/\.[^.]+$/, '').slice(0, 200) })
    } catch (err) {
      showToast({ message: err instanceof ImageRefused ? err.message : 'That picture could not be added. Nothing was changed.' })
    }
  }

  // --- Hands on the board -----------------------------------------------------------

  const local = (e: { clientX: number; clientY: number }): Pt => {
    const r = stage.current!.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }
  const world = ([sx, sy]: Pt): Pt => [cam.current.x + sx / cam.current.z, cam.current.y + sy / cam.current.z]
  /** The same for many points at once, asking only once where the board is. */
  const placer = () => {
    const r = stage.current!.getBoundingClientRect()
    return (e: { clientX: number; clientY: number }): Pt => world([e.clientX - r.left, e.clientY - r.top])
  }

  const settle = () => {
    shift.current = null
    hidden.current = NONE
    layer.current?.querySelectorAll<HTMLElement>('[data-shift]').forEach((el) => {
      el.style.transform = ''
      delete el.dataset.shift
    })
  }
  /** Forgets a gesture as if it never started. */
  const drop = () => {
    const g = gesture.current
    if (g?.kind === 'draw') window.clearTimeout(g.rest)
    gesture.current = null
    busy.current = false
    stage.current?.removeAttribute('data-panning')
    settle()
    draw(true)
  }
  const lift = (ids: ReadonlySet<string>) => {
    hidden.current = ids
    shift.current = [1, 0, 0, 1, 0, 0]
    draw(true)
  }
  const drag = (m: Affine) => {
    shift.current = m
    for (const o of latest.current.objects ?? []) {
      if (!hidden.current.has(o.id)) continue
      const el = layer.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(o.id)}"]`)
      if (!el) continue
      el.dataset.shift = ''
      el.style.transform = `translate(${o.x * m[0] + m[4] - o.x}px, ${o.y * m[0] + m[5] - o.y}px) scale(${m[0]})`
    }
    draw()
  }
  const rub = (g: Extract<Gesture, { kind: 'erase' }>, to: Pt) => {
    const before = g.gone.size
    const r = kit.eraser / 2 / cam.current.z
    along(g.last, to, r * 0.7, (x, y) => {
      for (const id of eraseHits(latest.current.strokes, x, y, r)) g.gone.add(id)
    })
    g.last = to
    if (g.gone.size === before) return
    hidden.current = g.gone
    draw(true)
  }
  /** Held still, a stroke that was meant to be straight, round or square becomes it, and then follows the pen. */
  const rest = (g: Extract<Gesture, { kind: 'draw' }>) =>
    window.setTimeout(() => {
      if (gesture.current !== g || g.snap) return
      const to = recognise(g.stroke.pts, cam.current.z)
      if (!to) return
      const n = g.stroke.pts.length
      g.snap = { to, at: [g.stroke.pts[n - 3]!, g.stroke.pts[n - 2]!], since: performance.now() }
      g.stroke = { ...g.stroke, pts: snapPoints(to) }
      g.ahead = []
      tick()
      draw()
    }, HOLD_MS)

  const startPinch = () => {
    const [[a, p], [b, q]] = [...fingers.current] as [[number, Pt], [number, Pt]]
    drop()
    pinch.current = { a, b, d: Math.max(1, Math.hypot(p[0] - q[0], p[1] - q[1])), mid: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], began: performance.now(), far: 0, trail: [] }
  }

  /** The stroke joins the board. */
  const keepStroke = (g: Extract<Gesture, { kind: 'draw' }>) => {
    window.clearTimeout(g.rest)
    gesture.current = null
    busy.current = false
    const s = scene()
    commit({ ...s, strokes: [...s.strokes, g.snap ? g.stroke : { ...g.stroke, pts: finished(g.stroke.pts, g.stroke.size, 1 / cam.current.z) }] }, undefined, true)
    draw(true)
  }

  // Closed with the pen still down: what it wrote is kept as far as it got.
  const finishLater = useRef(() => {})
  useLayoutEffect(() => {
    finishLater.current = () => {
      const g = gesture.current
      if (g?.kind === 'draw' && penAt.current === Infinity && g.stroke.pts.length >= 9) keepStroke(g)
    }
  })
  useLayoutEffect(() => () => finishLater.current(), [])

  const down = (e: ReactPointer<HTMLDivElement>) => {
    const target = e.target as HTMLElement
    if (target.closest('textarea')) return
    if (document.activeElement instanceof HTMLElement && document.activeElement.matches('input, textarea')) document.activeElement.blur()
    const s = local(e)
    if (e.pointerType === 'touch') {
      // While a pen is writing, and just after, anything else on the glass is the hand that holds it.
      // The first touch on the glass: whatever was there before has gone.
      if (e.isPrimary) palms.current.clear()
      if (performance.now() - penAt.current < PALM_MS) {
        palms.current.add(e.pointerId)
        return
      }
      fingers.current.set(e.pointerId, s)
      if (pinch.current || fingers.current.size > 2) return
      if (fingers.current.size === 2) return startPinch()
    } else if (fingers.current.size) {
      // A pen or mouse always gets to work: fingers or a palm that were there first give way.
      fingers.current.clear()
      pinch.current = null
      drop()
    }
    stop()
    // The lift of the last stroke never came. It is kept as it was, and this one is not lost to it.
    if (e.pointerType === 'pen' && gesture.current) {
      if (gesture.current.kind === 'draw') keepStroke(gesture.current)
      else drop()
    }
    if (gesture.current || (e.pointerType === 'mouse' && e.button > 1)) return
    if (e.pointerType === 'pen') {
      penAt.current = Infinity
      if (!penKnown) {
        setPenKnown(true)
        keep(PEN_SEEN, true)
        setPenWrites(penOnly())
      }
    }
    const pans = tool === 'hand' || spaced || (e.pointerType === 'mouse' && e.button === 1) || (e.pointerType === 'touch' && penWrites && WRITES.includes(tool))
    // Beside a resting hand, or as the second finger of a pinch begun too soon, a touch may move the board but not mark it.
    if (e.pointerType === 'touch' && palms.current.size && !pans) return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    busy.current = true
    const id = e.pointerId
    const at = world(s)
    const z = cam.current.z
    if (pans) {
      gesture.current = { id, kind: 'pan', at: s, trail: [] }
      stage.current?.setAttribute('data-panning', '')
      return
    }
    if (tool === 'sticky' || tool === 'text') {
      gesture.current = { id, kind: 'place', a: at }
      return
    }
    if (tool !== 'select') setSelected(NONE)
    // The other end of a pen that has one.
    if (tool === 'eraser' || (e.pointerType === 'pen' && e.button === 5)) {
      const g = { id, kind: 'erase' as const, gone: new Set<string>(), last: at }
      gesture.current = g
      hover.current = at
      rub(g, at)
      return draw()
    }
    if (tool !== 'select') {
      const marker = tool === 'highlighter'
      const hand = new Capture(1 / z, e.pointerType === 'pen')
      hand.add({ x: at[0], y: at[1], pressure: e.pressure, at: e.timeStamp })
      const stroke: Stroke = { id: uid(), tool: marker ? 'highlighter' : 'pen', color: marker ? kit.highlighter : kit.pen, size: marker ? kit.marker : kit.size, pts: tool === 'shape' ? [] : hand.pts }
      gesture.current = tool === 'shape' ? { id, kind: 'shape', stroke, a: at, b: at } : { id, kind: 'draw', stroke, hand, live: new LiveStroke(), ahead: [], rest: 0, from: s, snap: null }
      return draw()
    }
    if (target.closest('[data-handle]') && box.current) {
      gesture.current = { id, kind: 'scale', box: box.current }
      return lift(selected)
    }
    const hit = pickAt(scene(), at[0], at[1], (e.pointerType === 'touch' ? 14 : 7) / z)
    if (e.shiftKey && hit) {
      const next = new Set(selected)
      if (!next.delete(hit)) next.add(hit)
      setSelected(next)
      return
    }
    const b = box.current
    const within = !!b && selected.size > 1 && at[0] >= b.x && at[0] <= b.x + b.w && at[1] >= b.y && at[1] <= b.y + b.h
    if (hit || within) {
      const same = within || selected.has(hit!)
      const ids = same ? selected : new Set([hit!])
      if (!same) setSelected(ids)
      const text = latest.current.objects?.some((o) => o.id === hit && o.kind === 'text')
      gesture.current = { id, kind: 'move', a: at, start: s, ids, moved: false, tap: same && selected.size === 1 && text ? hit : null }
      return
    }
    if (!e.shiftKey) setSelected(NONE)
    gesture.current = { id, kind: 'box', a: at, b: at, add: e.shiftKey ? selected : NONE }
  }

  const move = (e: ReactPointer<HTMLDivElement>) => {
    const s = local(e)
    if (fingers.current.has(e.pointerId)) fingers.current.set(e.pointerId, s)
    const p = pinch.current
    if (p) {
      const [a, b] = [fingers.current.get(p.a), fingers.current.get(p.b)]
      if (!a || !b || (e.pointerId !== p.a && e.pointerId !== p.b)) return
      const d = Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1]))
      const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      p.far += Math.hypot(mid[0] - p.mid[0], mid[1] - p.mid[1]) + Math.abs(d - p.d)
      const c = zoomAt(cam.current, cam.current.z * (d / p.d), p.mid[0], p.mid[1])
      look({ ...c, x: c.x - (mid[0] - p.mid[0]) / c.z, y: c.y - (mid[1] - p.mid[1]) / c.z })
      p.d = d
      p.mid = mid
      p.trail = [...p.trail.slice(-12), { t: performance.now(), x: mid[0], y: mid[1] }]
      return
    }
    const at = world(s)
    const g = gesture.current
    if (!g) {
      // A pen held over the glass is about to write, and its hand about to rest.
      if (e.pointerType === 'pen' && !e.buttons) penAt.current = performance.now()
      if (!TIPPED.includes(tool) || e.pointerType === 'touch') return
      hover.current = at
      return draw()
    }
    if (g.id !== e.pointerId) return
    // A fast pen reports several points per event; skipping them would make strokes polygonal.
    const points = eventsOf(e.nativeEvent)
    const place = placer()
    switch (g.kind) {
      case 'pan':
        look({ ...cam.current, x: cam.current.x - (s[0] - g.at[0]) / cam.current.z, y: cam.current.y - (s[1] - g.at[1]) / cam.current.z })
        g.at = s
        g.trail = [...g.trail.slice(-12), { t: performance.now(), x: s[0], y: s[1] }]
        return
      case 'draw':
        if (e.pointerType === 'mouse') hover.current = at
        if (g.snap) {
          g.stroke = { ...g.stroke, pts: snapPoints(stretch(g.snap.to, g.snap.at, at)) }
          return draw()
        }
        for (const q of points) {
          const [x, y] = place(q)
          g.hand.add({ x, y, pressure: q.pressure, at: q.timeStamp })
        }
        g.ahead = aheadOf(e.nativeEvent, g.stroke.pts, place)
        if (!g.rest || Math.hypot(s[0] - g.from[0], s[1] - g.from[1]) > shake(e.pointerType)) {
          g.from = s
          window.clearTimeout(g.rest)
          g.rest = rest(g)
        }
        return draw()
      case 'erase':
        for (const q of points) rub(g, place(q))
        hover.current = at
        return draw()
      case 'shape':
        g.b = at
        g.stroke.pts = shapePoints(kit.shape, g.a, g.b, e.shiftKey)
        return draw()
      case 'box':
        g.b = at
        return draw()
      case 'move':
        if (!g.moved) {
          if (Math.hypot(s[0] - g.start[0], s[1] - g.start[1]) < 4) return
          g.moved = true
          lift(g.ids)
        }
        return drag([1, 0, 0, 1, at[0] - g.a[0], at[1] - g.a[1]])
      case 'scale': {
        const k = Math.max((at[0] - g.box.x) / Math.max(1, g.box.w), (at[1] - g.box.y) / Math.max(1, g.box.h))
        return drag(scaleAbout(Math.max(0.1, Math.min(10, k)), g.box.x, g.box.y))
      }
    }
  }

  const up = (e: ReactPointer<HTMLDivElement>, cancelled: boolean) => {
    if (e.pointerType === 'pen') penAt.current = performance.now()
    fingers.current.delete(e.pointerId)
    palms.current.delete(e.pointerId)
    const p = pinch.current
    if (p && gesture.current?.id !== e.pointerId) {
      if (e.pointerId === p.a || e.pointerId === p.b) {
        // Two fingers, a quick tap: undo, as on every drawing app for a tablet.
        if (!cancelled && p.far < 12 && performance.now() - p.began < 260) undo()
        else if (!cancelled) coast(p.trail)
        p.a = p.b = -1
      }
      if (!fingers.current.size) pinch.current = null
      return
    }
    const g = gesture.current
    if (!g || g.id !== e.pointerId) {
      if (!g) busy.current = false
      return
    }
    // The system can take a pen away in the middle of a letter. What it wrote is writing, and stays.
    if (cancelled && !(g.kind === 'draw' && e.pointerType === 'pen' && g.stroke.pts.length >= 9)) return drop()
    if (g.kind === 'draw') {
      if (!cancelled && !g.snap) {
        const [x, y] = world(local(e))
        g.hand.add({ x, y, pressure: 0, at: e.timeStamp })
      }
      return keepStroke(g)
    }
    gesture.current = null
    busy.current = false
    const s = scene()
    switch (g.kind) {
      case 'pan':
        stage.current?.removeAttribute('data-panning')
        return coast(g.trail)
      case 'erase':
        hidden.current = NONE
        if (g.gone.size) commit({ ...s, strokes: s.strokes.filter((k) => !g.gone.has(k.id)) })
        return draw(true)
      case 'shape':
        // A press that went nowhere is not a shape.
        if (g.stroke.pts.length && Math.hypot(g.b[0] - g.a[0], g.b[1] - g.a[1]) * cam.current.z > 5) commit({ ...s, strokes: [...s.strokes, g.stroke] })
        return draw(true)
      case 'place':
        return writeAt(g.a, tool === 'sticky')
      case 'box': {
        const found = pickIn(s, { x: Math.min(g.a[0], g.b[0]), y: Math.min(g.a[1], g.b[1]), w: Math.abs(g.a[0] - g.b[0]), h: Math.abs(g.a[1] - g.b[1]) })
        if (found.size) setSelected(new Set([...g.add, ...found]))
        return draw()
      }
      case 'move':
      case 'scale': {
        const m = shift.current
        const ids = hidden.current
        // The lifted copies go and the real ones are in their place, before the next frame.
        settle()
        if (m && (m[0] !== 1 || m[4] !== 0 || m[5] !== 0)) commit(transformScene(s, ids, m))
        else if (g.kind === 'move' && !g.moved && g.tap) setEditing(g.tap)
        return draw(true)
      }
    }
  }

  const onWheel = useEffectEvent((e: WheelEvent) => {
    e.preventDefault()
    if (gesture.current) return
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1
    const [dx, dy] = [e.deltaX * unit, e.deltaY * unit]
    const [sx, sy] = local(e)
    if (e.ctrlKey || e.metaKey) {
      // A trackpad pinch sends many small steps and is followed directly; a wheel sends big ones and is smoothed.
      if (Math.abs(dy) >= 40) return glideZoom(dy < 0 ? 1.22 : 1 / 1.22, sx, sy)
      stop()
      return look(zoomAt(cam.current, cam.current.z * Math.exp(-dy * 0.011), sx, sy))
    }
    stop()
    const sideways = e.shiftKey && !dx
    look({ ...cam.current, x: cam.current.x + (sideways ? dy : dx) / cam.current.z, y: cam.current.y + (sideways ? 0 : dy) / cam.current.z })
  })
  useEffect(() => {
    const el = stage.current
    if (!el) return
    const wheel = (e: WheelEvent) => onWheel(e)
    // React listens passively, and then the browser would zoom the whole page.
    el.addEventListener('wheel', wheel, { passive: false })
    const free = keepPencil(el, () => WRITES.includes(el.dataset.tool as BoardTool), () => gesture.current !== null)
    return () => {
      free()
      el.removeEventListener('wheel', wheel)
    }
  }, [])

  // --- Keys, paste and drop ---------------------------------------------------------

  /** Chosen with the keyboard: the button lets go of it, so Enter is free to put the thing on the board. */
  const letGo = (e: ReactMouse) => {
    if (e.detail === 0 && e.currentTarget instanceof HTMLElement) e.currentTarget.blur()
  }
  const choose = (next: BoardTool) => {
    catchUp()
    ;(document.activeElement as HTMLElement | null)?.closest('textarea')?.blur()
    setTool(next)
    hover.current = null
    if (next !== 'select') setSelected(NONE)
  }
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    catchUp()
    const el = e.target as HTMLElement | null
    if (e.defaultPrevented || e.isComposing || document.querySelector('[role=menu], [aria-modal=true]')) return
    if (el?.matches?.('input, textarea')) {
      if (e.key === 'Escape' && el.matches('textarea')) el.blur()
      return
    }
    const key = e.key.toLowerCase()
    const onButton = !!el?.closest?.('button')
    const did = (run: () => void) => {
      e.preventDefault()
      run()
    }
    if (e.key === ' ' && !onButton) return did(() => setSpaced(true))
    if (e.ctrlKey || e.metaKey) {
      if (key === 'z') did(e.shiftKey ? redo : undo)
      else if (key === 'y') did(redo)
      else if (key === 'a' && !readOnly) {
        did(() => {
          choose('select')
          setSelected(new Set([...latest.current.strokes, ...(latest.current.objects ?? [])].map((k) => k.id)))
        })
      } else if (key === 'd' && selection.box) did(duplicate)
      else if (key === '=' || key === '+') did(() => glideZoom(1.25))
      else if (key === '-') did(() => glideZoom(0.8))
      else if (key === '0') did(() => glideZoom(1 / cam.current.z))
      return
    }
    if (e.altKey) return
    if (e.shiftKey && e.code === 'Digit1') return did(fit)
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (way && !onButton) {
      return did(() => {
        const by = e.shiftKey ? 24 : 4
        if (selection.box) commit(transformScene(scene(), selected, [1, 0, 0, 1, way[0]! * by, way[1]! * by]), 'nudge')
        else look({ ...cam.current, x: cam.current.x + (way[0]! * 60) / cam.current.z, y: cam.current.y + (way[1]! * 60) / cam.current.z })
      })
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && selection.box) return did(remove)
    if (e.key === 'Escape') {
      if (selection.box) setSelected(NONE)
      else if (!readOnly) choose('select')
      return
    }
    // With the keyboard alone, Enter puts the thing in the middle of what is seen.
    if (e.key === 'Enter' && !onButton && !el?.closest?.('[role=slider]') && !readOnly && (tool === 'sticky' || tool === 'text' || tool === 'shape')) {
      const [x, y] = world([size.current.w / 2, size.current.h / 2])
      const k = readable()
      return did(() => {
        if (tool !== 'shape') return writeAt([x, y], tool === 'sticky')
        const stroke: Stroke = { id: uid(), tool: 'pen', color: kit.pen, size: kit.size, pts: shapePoints(kit.shape, [x - 90 * k, y - 60 * k], [x + 90 * k, y + 60 * k]) }
        const s = scene()
        commit({ ...s, strokes: [...s.strokes, stroke] })
        setTool('select')
        setSelected(new Set([stroke.id]))
      })
    }
    if ((e.key === '[' || e.key === ']') && !readOnly) {
      const by = e.key === ']' ? 1 : -1
      if (tool === 'eraser') did(() => setUp({ eraser: toRange(kit.eraser + by * 4, ERASER) }))
      else if (tool === 'highlighter') did(() => setUp({ marker: toRange(kit.marker + by * 2, MARKER) }))
      else if (tool === 'pen' || tool === 'shape') did(() => setUp({ size: toRange(kit.size + by * 0.5, PEN) }))
      return
    }
    const next = e.shiftKey || readOnly ? undefined : TOOLS.find((t) => t.key === key)
    if (next) did(() => choose(next.tool))
  })
  const onPaste = useEffectEvent((e: ClipboardEvent) => {
    if (readOnly || (e.target as HTMLElement | null)?.matches?.('input, textarea')) return
    const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'))
    if (file) return void addPicture(file)
    const text = e.clipboardData?.getData('text/plain').trim()
    if (!text) return
    const [x, y] = world([size.current.w / 2, size.current.h / 2])
    const k = readable()
    add({ kind: 'text', id: uid(), x: x - 160 * k, y: y - 20 * k, w: 320 * k, size: 20 * k, color: kit.pen, text: text.slice(0, MAX_TEXT) })
  })
  useEffect(() => {
    const press = (e: KeyboardEvent) => onKey(e)
    const paste = (e: ClipboardEvent) => onPaste(e)
    const release = (e: Event) => {
      if (!(e instanceof KeyboardEvent) || e.key === ' ') setSpaced(false)
    }
    window.addEventListener('keydown', press)
    window.addEventListener('keyup', release)
    window.addEventListener('blur', release)
    window.addEventListener('paste', paste)
    return () => {
      window.removeEventListener('keydown', press)
      window.removeEventListener('keyup', release)
      window.removeEventListener('blur', release)
      window.removeEventListener('paste', paste)
    }
  }, [])

  // --- Leaving and files ------------------------------------------------------------

  const leave = async () => {
    ;(document.activeElement as HTMLElement | null)?.blur()
    if (await write()) closeDocument(meta.id)
  }
  const exportAs = async (kind: 'pdf' | 'backup') => {
    setMaking(true)
    try {
      if (!(await write())) return
      if (kind === 'pdf') {
        const { exportPdf } = await import('./pdfExport')
        const r = await exportPdf(db, meta.id)
        downloadBlob(r.blob, fileNameFor(meta.title, 'pdf'))
        showToast({ message: r.warnings.length ? `PDF downloaded. ${r.warnings.join(' ')}` : 'PDF downloaded.' })
      } else {
        const { exportChdoc } = await import('./chdoc')
        downloadBlob(await exportChdoc(db, meta.id, __APP_VERSION__), fileNameFor(meta.title, 'chdoc'))
        showToast({ message: 'Backup downloaded.' })
      }
    } catch (err) {
      showToast({ message: (err as Error)?.name === 'ChdocError' ? (err as Error).message : 'The file could not be made. Nothing was changed.' })
    } finally {
      setMaking(false)
    }
  }

  const inkColor = tool === 'highlighter' ? kit.highlighter : kit.pen
  const pickInk = (c: string) => setUp(tool === 'highlighter' ? { highlighter: c } : { pen: c })
  const framed = !!selection.box && !editing && tool === 'select'
  const stickies = selection.things.length > 0 && !selection.strokes.length && selection.things.every((o) => o.kind === 'text' && o.fill)
  const canColor = selection.strokes.length > 0 || selection.things.some((o) => o.kind === 'text')
  const isColor = (c: string) => selection.strokes.every((s) => s.color === c) && selection.things.every((o) => o.kind === 'image' || (stickies ? o.fill : o.color) === c)
  const notice = page.locked
    ? 'This whiteboard was made by a newer version of College Hub. Update the app to change it.'
    : writer === 'reader'
      ? 'Open in another tab, so here you can only look.'
      : storage.low
        ? 'This device is almost out of space. Save a backup file and free some space.'
        : problem

  return (
    <div className="brd" onPointerDownCapture={(e) => {
      // A press on a button sees the board as it is, and not as it was before the last word.
      if (!stage.current?.contains(e.target as Node)) flushSync(catchUp)
    }}>
      <div
        ref={stage}
        className="brd-stage"
        data-tool={spaced ? 'hand' : tool}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={(e) => up(e, false)}
        onPointerCancel={(e) => up(e, true)}
        onLostPointerCapture={(e) => {
          if (gesture.current?.id === e.pointerId) up(e, true)
        }}
        onPointerLeave={() => {
          if (gesture.current) return
          hover.current = null
          draw()
        }}
        onDoubleClick={(e) => {
          if (tool !== 'select' || (e.target as Element).closest('textarea')) return
          const at = world(local(e))
          const hit = pickAt(scene(), at[0], at[1], 4 / cam.current.z)
          if (!hit) writeAt(at, false)
          else if (latest.current.objects?.some((o) => o.id === hit && o.kind === 'text')) setEditing(hit)
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          const file = [...e.dataTransfer.files].find((f) => f.type.startsWith('image/'))
          if (file && !readOnly) void addPicture(file, world(local(e)))
        }}
      >
        <canvas ref={dots} aria-hidden="true" />
        <div ref={layer} className="brd-layer">
          <BoardThings objects={objects} urls={urls} editing={editing} onType={typed} onDone={finish} onPick={(id) => {
            setTool('select')
            setSelected(new Set([id]))
          }} onEdit={setEditing} readOnly={readOnly} />
        </div>
        <canvas ref={ink} role="img" aria-label={`Whiteboard with ${page.strokes.length} ${page.strokes.length === 1 ? 'stroke' : 'strokes'}`} />
        <canvas ref={live} aria-hidden="true" />
        {framed ? (
          <div ref={frameEl} className="brd-frame">
            <span data-handle />
          </div>
        ) : null}
      </div>

      {framed ? (
        <div ref={barEl} className="brd-bar brd-glass" role="toolbar" aria-label="Selection">
          {canColor ? (
            <div className="brd-colors" role="group" aria-label="Color">
              {(stickies ? STICKY_COLORS : COLORS).map((c) => (
                <Swatch key={c.value} color={c.value} name={c.name} on={isColor(c.value)} onPick={() => recolor(c.value, stickies)} />
              ))}
            </div>
          ) : null}
          <IconButton label="Duplicate (Ctrl+D)" onClick={duplicate}>
            <Copy className="size-[17px]" />
          </IconButton>
          <IconButton label="Delete" onClick={remove}>
            <Trash2 className="size-[17px]" />
          </IconButton>
        </div>
      ) : null}

      {/* A press here leaves the field being typed in alone, so undo knows what it is taking back. */}
      <header className="brd-top" onMouseDown={(e) => {
        if (!(e.target as Element).closest('input')) e.preventDefault()
      }}>
        <div className="brd-glass brd-title">
          <IconButton label="Back to notebooks" onClick={() => void leave()}>
            <ArrowLeft className="size-[18px]" />
          </IconButton>
          <TitleField title={meta.title} readOnly={readOnly} onRename={(t) => void rename(t)} />
          <span role="status" className="sr-only">
            {status === 'saving' ? 'Saving' : status === 'saved' ? 'Saved on this device' : ''}
          </span>
          <i className="brd-dot" data-status={status} title={status === 'saved' ? 'Saved on this device' : status === 'saving' ? 'Saving…' : 'Not saved'} />
        </div>
        <div className="brd-glass">
          <IconButton label="Undo (Ctrl+Z)" disabled={readOnly || !history.canUndo} onClick={undo}>
            <Undo2 className="size-[18px]" />
          </IconButton>
          <IconButton label="Redo (Ctrl+Shift+Z)" disabled={readOnly || !history.canRedo} onClick={redo}>
            <Redo2 className="size-[18px]" />
          </IconButton>
          <IconButton label="Export and backup" aria-haspopup="menu" disabled={making} onClick={(e) => setMenu(e.currentTarget)}>
            <Ellipsis className="size-[18px]" />
          </IconButton>
        </div>
      </header>

      {status === 'failed' ? (
        <div role="alert" className="brd-notice brd-glass text-bad">
          Not saved: {problem}
          <Button size="sm" variant="danger" onClick={() => void write()}>
            Try again
          </Button>
        </div>
      ) : notice ? (
        <p role="status" className="brd-notice brd-glass">
          {notice}
        </p>
      ) : lost ? (
        <Button size="sm" className="brd-glass brd-lost" onClick={fit}>
          Back to your work
        </Button>
      ) : null}

      {readOnly ? null : (
        // A press here leaves the keyboard where it is, so Space and the letters go on working.
        <div className="brd-foot" onMouseDown={(e) => e.preventDefault()}>
          {['pen', 'highlighter', 'eraser', 'shape', 'sticky', 'text'].includes(tool) ? (
            <div key={tool} className="brd-glass brd-options">
              {tool === 'shape' ? (
                <>
                  {SHAPE_TOOLS.map(({ shape, label, icon: Icon }) => (
                    <IconButton key={shape} label={label} aria-pressed={kit.shape === shape} onClick={(e) => {
                      setUp({ shape })
                      letGo(e)
                    }}>
                      <Icon className="size-[18px]" />
                    </IconButton>
                  ))}
                  <span className="brd-rule" />
                </>
              ) : null}
              {tool === 'eraser' ? null : <div className="brd-colors" role="group" aria-label="Color">
                {tool === 'sticky' ? (
                  STICKY_COLORS.map((c) => <Swatch key={c.value} color={c.value} name={c.name} on={kit.sticky === c.value} onPick={() => setUp({ sticky: c.value })} />)
                ) : (
                  <>
                    {COLORS.map((c) => (
                      <Swatch key={c.value} color={c.value} name={c.name} on={inkColor === c.value} onPick={() => pickInk(c.value)} />
                    ))}
                    <AnyColor value={inkColor} on={COLORS.every((c) => c.value !== inkColor)} onPick={pickInk} />
                  </>
                )}
              </div>}
              {tool === 'eraser' ? (
                <SizeBar label="Eraser size" kind="eraser" range={ERASER} value={kit.eraser} onChange={(eraser) => setUp({ eraser })} />
              ) : tool === 'sticky' || tool === 'text' ? null : (
                <>
                  <span className="brd-rule" />
                  {tool === 'highlighter' ? (
                    <SizeBar label="Highlighter size" kind="highlighter" range={MARKER} color={kit.highlighter} value={kit.marker} onChange={(marker) => setUp({ marker })} />
                  ) : (
                    <SizeBar label="Pen size" range={PEN} color={kit.pen} value={kit.size} onChange={(size) => setUp({ size })} />
                  )}
                </>
              )}
              {penKnown && WRITES.includes(tool) ? (
                <IconButton
                  label="Only the pen writes"
                  title="Only the pen writes, fingers move the board"
                  aria-pressed={penWrites}
                  onClick={() => {
                    setPenWrites(!penWrites)
                    keep(PEN_ONLY, !penWrites)
                  }}
                >
                  <PenTool className="size-[17px]" />
                </IconButton>
              ) : null}
            </div>
          ) : null}
          <div className="brd-glass brd-dock" role="toolbar" aria-label="Whiteboard tools">
            {TOOLS.map(({ tool: t, label, key, icon: Icon }) => (
              <IconButton key={t} label={`${label} (${key.toUpperCase()})`} aria-pressed={tool === t} data-dock={t} onClick={(e) => {
                choose(t)
                if (t === 'sticky' || t === 'text' || t === 'shape') letGo(e)
              }}>
                <Icon className="size-[19px]" />
              </IconButton>
            ))}
            <IconButton label="Add a picture" onClick={() => pictures.current?.click()}>
              <ImagePlus className="size-[19px]" />
            </IconButton>
          </div>
        </div>
      )}
      <div className="brd-glass brd-zoom">
        <IconButton label="Zoom out" onClick={() => glideZoom(0.8)}>
          <Minus className="size-4" />
        </IconButton>
        <button type="button" className="brd-percent" aria-label="Zoom to 100%" title="Zoom to 100%" onClick={() => glideZoom(1 / cam.current.z)}>
          <span ref={zoomEl}>100%</span>
        </button>
        <IconButton label="Zoom in" onClick={() => glideZoom(1.25)}>
          <Plus className="size-4" />
        </IconButton>
        <IconButton label="Show everything (Shift+1)" onClick={fit}>
          <Maximize className="size-4" />
        </IconButton>
      </div>

      <input
        ref={pictures}
        type="file"
        hidden
        aria-label="Picture"
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void addPicture(f)
        }}
      />
      {menu ? (
        <Menu
          anchor={menu}
          label="Export and backup"
          onClose={() => setMenu(null)}
          entries={[
            { label: 'Export PDF', icon: FileText, onSelect: () => void exportAs('pdf') },
            { label: 'Save a backup file', icon: Download, onSelect: () => void exportAs('backup') },
          ]}
        />
      ) : null}
    </div>
  )
}

function TitleField({ title, readOnly, onRename }: { title: string; readOnly: boolean; onRename: (title: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const value = draft ?? title
  return (
    <label className="brd-name" data-value={value}>
      <input
        aria-label="Whiteboard title"
        value={value}
        maxLength={120}
        readOnly={readOnly}
        size={1}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== null && draft.trim() && draft.trim() !== title) onRename(draft)
          setDraft(null)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') setDraft(null)
        }}
      />
    </label>
  )
}
