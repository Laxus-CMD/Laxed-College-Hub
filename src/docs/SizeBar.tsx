import { useEffect, useEffectEvent, useRef, useState, type CSSProperties } from 'react'
import { sizeAt, spotOf, toRange, type Range } from './penDefaults'

/**
 * How wide a pen, marker or eraser is, in pixels. The bar is drawn as what it does, thin to thick, and a sample in the
 * real size follows the thumb while it is held.
 */
export function SizeBar({ label, value, range, color, kind = 'pen', onChange }: { label: string; value: number; range: Range; color?: string; kind?: 'pen' | 'highlighter' | 'eraser'; onChange: (px: number) => void }) {
  const track = useRef<HTMLDivElement>(null)
  // Only this bar follows the finger; everyone else hears the size once it is let go.
  const [held, setHeld] = useState<number | null>(null)
  const px = held ?? toRange(value, range)
  const read = (x: number) => {
    const r = track.current!.getBoundingClientRect()
    return sizeAt((x - r.left) / Math.max(1, r.width), range)
  }
  const let_go = (keep: boolean) => {
    if (held === null) return
    setHeld(null)
    if (keep && held !== value) onChange(held)
  }
  return (
    <div className="szb" data-kind={kind} data-held={held !== null || undefined} style={{ '--at': spotOf(px, range), '--px': `${px}px`, '--ink': color ?? 'currentColor' } as CSSProperties}>
      <div
        ref={track}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={range.min}
        aria-valuemax={range.max}
        aria-valuenow={px}
        aria-valuetext={`${px} pixels`}
        className="szb-track"
        onPointerDown={(e) => {
          if (e.button > 0) return
          e.currentTarget.setPointerCapture?.(e.pointerId)
          setHeld(read(e.clientX))
        }}
        onPointerMove={(e) => {
          if (held !== null) setHeld(read(e.clientX))
        }}
        onPointerUp={() => let_go(true)}
        onPointerCancel={() => let_go(false)}
        onKeyDown={(e) => {
          const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 8, PageDown: -8 }[e.key]
          const next = e.key === 'Home' ? range.min : e.key === 'End' ? range.max : by ? toRange(px + by * range.step, range) : null
          if (next === null) return
          e.preventDefault()
          e.stopPropagation()
          onChange(next)
        }}
      >
        <i className="szb-wedge" />
        <i className="szb-wedge szb-done" />
        <i className="szb-thumb" />
        <span className="szb-sample" aria-hidden="true">
          <i />
        </span>
      </div>
      <output className="szb-px">
        {px}
        <small> px</small>
      </output>
    </div>
  )
}

export function Swatch({ color, name, on, onPick }: { color: string; name: string; on: boolean; onPick: () => void }) {
  return (
    <button type="button" className="brd-swatch" aria-label={name} title={name} aria-pressed={on} onClick={onPick}>
      <i style={{ background: color }} />
    </button>
  )
}

/** Any color at all, from the device's own picker. It counts once, when the picker is left, and not for every color passed on the way.
 * `grab` is asked as the first color is tried, for what the color is meant for: the press that closes the picker may also clear the selection. */
export function AnyColor({ value, on, onPick, grab }: { value: string; on?: boolean; onPick: (color: string) => void; grab?: () => (color: string) => void }) {
  const field = useRef<HTMLInputElement>(null)
  const start = useEffectEvent(() => grab?.() ?? onPick)
  useEffect(() => {
    const el = field.current
    if (!el) return
    let pick: ((color: string) => void) | null = null
    // React's onChange is the browser's "input", which comes with every move.
    const trying = () => {
      pick ??= start()
    }
    const done = () => {
      const to = pick
      pick = null
      to?.(el.value)
    }
    el.addEventListener('input', trying)
    el.addEventListener('change', done)
    return () => {
      el.removeEventListener('input', trying)
      el.removeEventListener('change', done)
      // Gone before the picker said it was done.
      done()
    }
  }, [])
  useEffect(() => {
    if (field.current) field.current.value = value
  }, [value])
  return (
    <label className="brd-custom" title="Any color" data-on={on || undefined}>
      <input ref={field} type="color" aria-label="Any color" defaultValue={value} onMouseDown={(e) => e.stopPropagation()} />
    </label>
  )
}
