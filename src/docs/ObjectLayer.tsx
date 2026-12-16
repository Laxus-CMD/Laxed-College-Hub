import { useRef, useState } from 'react'
import { cn } from '@/lib/cn'
import { MAX_TEXT, MIN_BOX, keepOnPage, type PageObject } from './objects'

type Mode = 'move' | 'resize'

/**
 * Text boxes and pictures for one page, laid out in page units and shown as percentages so they follow the page's size.
 * Passive (under the ink) unless the Text & pictures tool is on; then they can be selected, moved, resized and edited.
 */
export function ObjectLayer({
  objects,
  urls,
  w,
  h,
  active,
  selectedId,
  onSelect,
  onPlace,
  onChange,
}: {
  objects: readonly PageObject[]
  urls: Record<string, string>
  w: number
  h: number
  active: boolean
  selectedId: string | null
  onSelect: (id: string | null) => void
  /** One finished change: a move, a resize or edited text. */
  onPlace?:(x:number,y:number)=>void
  onChange: (next: PageObject) => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: string; mode: Mode; start: [number, number]; orig: PageObject; pointer: number } | null>(null)
  const [preview, setPreview] = useState<PageObject | null>(null)

  const pt = (e: React.PointerEvent): [number, number] => {
    const r = root.current!.getBoundingClientRect()
    return [((e.clientX - r.left) / r.width) * w, ((e.clientY - r.top) / r.height) * h]
  }

  const grab = (o: PageObject, mode: Mode) => (e: React.PointerEvent<HTMLElement>) => {
    if (!active || drag.current || (e.pointerType === 'mouse' && e.button !== 0)) return
    e.stopPropagation()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    onSelect(o.id)
    drag.current = { id: o.id, mode, start: pt(e), orig: o, pointer: e.pointerId }
  }

  const compute = (e: React.PointerEvent): PageObject | null => {
    const d = drag.current
    if (!d || e.pointerId !== d.pointer) return null
    const [x, y] = pt(e)
    const dx = x - d.start[0]
    const dy = y - d.start[1]
    const o = d.orig
    if (d.mode === 'move') return { ...o, x: o.x + dx, y: o.y + dy }
    if (o.kind === 'text') return { ...o, w: Math.max(MIN_BOX, o.w + dx) }
    // A picture keeps its shape: the larger of the two pulls decides the size.
    const k = Math.max(MIN_BOX / o.w, MIN_BOX / o.h, Math.max((o.w + dx) / o.w, (o.h + dy) / o.h))
    return { ...o, w: o.w * k, h: o.h * k }
  }

  const drop = (cancelled: boolean) => (e: React.PointerEvent<HTMLElement>) => {
    const d = drag.current
    if (!d || e.pointerId !== d.pointer) return
    const next = cancelled ? null : compute(e)
    drag.current = null
    setPreview(null)
    // Keep the centre on the page so a box can never be lost off the edge.
    if (next) onChange(keepOnPage(next, w, h))
  }

  return (
    <div
      ref={root}
      className={cn('absolute inset-0 overflow-hidden', active ? 'pointer-events-auto' : 'pointer-events-none')}
      style={{ containerType: 'inline-size' }}
      onPointerDown={e=>{if(active&&e.target===e.currentTarget&&e.button===0){if(selectedId)onSelect(null);else onPlace?.(...pt(e))}}}
    >
      {objects.map((base) => {
        const o = preview?.id === base.id ? preview : base
        const selected = active && selectedId === o.id
        const box: React.CSSProperties = { ...(o.kind==='text'?{fontWeight:o.bold?700:400,fontStyle:o.italic?'italic':'normal',textDecoration:o.underline?'underline':'none',textAlign:o.align}:{}), left: `${(o.x / w) * 100}%`, top: `${(o.y / h) * 100}%`, width: `${(o.w / w) * 100}%` }
        return (
          <div
            key={o.id}
            data-object={o.kind}
            className={cn('absolute', selected && 'outline-[1.5px] outline-dashed outline-accent-fill')}
            style={o.kind === 'image' ? { ...box, height: `${(o.h / h) * 100}%` } : box}
            onPointerDown={grab(o, 'move')}
            onPointerMove={(e) => {
              const next = compute(e)
              if (next) setPreview(next)
            }}
            onPointerUp={drop(false)}
            onPointerCancel={drop(true)}
          >
            {o.kind === 'image' ? (
              urls[o.asset] ? (
                <img src={urls[o.asset]} alt={o.alt} draggable={false} className="block size-full object-fill select-none" />
              ) : (
                <div role="img" aria-label={o.alt || 'Picture loading'} className="size-full bg-fill" />
              )
            ) : active ? (
              <textarea
                data-text-id={o.id} autoFocus={selected&&o.text===''} onFocus={()=>onSelect(o.id)}
                aria-label="Text box"
                value={o.text}
                maxLength={MAX_TEXT}
                spellCheck
                className="block w-full resize-none overflow-hidden bg-transparent p-0.5 leading-[1.25] outline-none focus:ring-2 focus:ring-accent-fill [field-sizing:content]"
                style={{ fontSize: `${(o.size / w) * 100}cqw`, color: o.color, minHeight: `${((o.size * 1.4) / w) * 100}cqw` }}
                onPointerDown={(e) => {
                  // Typing, not dragging: only the frame around the box moves it.
                  e.stopPropagation()
                  onSelect(o.id)
                }}
                onChange={(e) => {
                  if (e.target.value !== o.text) onChange({ ...o, text: e.target.value })
                }}
              />
            ) : (
              <p className="p-0.5 leading-[1.25] break-words whitespace-pre-wrap" style={{ fontSize: `${(o.size / w) * 100}cqw`, color: o.color }}>
                {o.text}
              </p>
            )}
            {selected ? (
              <>
                <span
                  aria-hidden="true"
                  title="Drag to move"
                  className="absolute -top-3 left-1/2 h-3 w-10 -translate-x-1/2 cursor-move rounded-t bg-accent-fill/80 pointer-coarse:-top-5 pointer-coarse:h-5"
                  onPointerDown={grab(o, 'move')}
                />
                <button
                  type="button"
                  aria-label={o.kind === 'image' ? 'Resize picture' : 'Resize text box'}
                  className="absolute -right-2.5 -bottom-2.5 size-5 cursor-nwse-resize touch-none rounded-[4px] border-2 border-accent-fill bg-surface pointer-coarse:size-8"
                  onKeyDown={e=>{
 const step=e.shiftKey?10:2
 const dx=e.key==='ArrowRight'?step:e.key==='ArrowLeft'?-step:0
 const dy=e.key==='ArrowDown'?step:e.key==='ArrowUp'?-step:0
 if(!dx&&!dy)return
 e.preventDefault()
 const width=Math.max(MIN_BOX,o.w+dx+dy)
 onChange(keepOnPage(e.altKey?{...o,w:width,...(o.kind==='image'?{h:o.h*width/o.w}:{})}:{...o,x:o.x+dx,y:o.y+dy},w,h))
 }}
 title="Arrows move · Alt + arrows resize"
 onPointerDown={grab(o, 'resize')}
                />
              </>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}
