import { Minus, Plus } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Input } from '@/components/ui/Field'
import { decimal } from '@/features/grades/format'
import { cn } from '@/lib/cn'
import './grades.css'

/** A number that counts to its new value. The real value is always what React renders, so nothing waits for it. */
export function Rolling({ value, digits, suffix = '', className }: { value: number; digits: number; suffix?: string; className?: string }) {
  const el = useRef<HTMLSpanElement>(null)
  const shown = useRef(value)
  useLayoutEffect(() => {
    const from = shown.current
    const still = typeof window.matchMedia !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (still || from === value || !el.current) {
      shown.current = value
      return
    }
    let frame = 0
    let start = 0
    const step = (now: number) => {
      start ||= now
      const t = Math.min(1, (now - start) / 320)
      shown.current = t === 1 ? value : from + (value - from) * (1 - (1 - t) ** 3)
      if (el.current) el.current.textContent = shown.current.toFixed(digits) + suffix
      if (t < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [value, digits, suffix])
  return (
    <span ref={el} className={cn('tabular-nums', className)}>
      {value.toFixed(digits) + suffix}
    </span>
  )
}

/** Opens and closes smoothly. What is closing can no longer be reached, and is gone a moment later. */
export function Reveal({ open, id, children }: { open: boolean; id?: string; children: ReactNode }) {
  const [kept, setKept] = useState(open)
  if (open && !kept) setKept(true)
  useEffect(() => {
    if (open) return
    const t = window.setTimeout(() => setKept(false), 300)
    return () => window.clearTimeout(t)
  }, [open])
  if (!open && !kept) return null
  return (
    <div id={id} className="reveal" data-open={open || undefined} aria-hidden={!open || undefined} inert={!open}>
      <div className="min-h-0 min-w-0 overflow-hidden">{children}</div>
    </div>
  )
}

/** Why a number cannot be used, or null. Blank, or a lone point on the way to .5, is not a mistake. */
function numberProblem(text: string, max?: number): string | null {
  const t = text.trim()
  if (t === '' || t === '.') return null
  const n = decimal(t)
  if (Number.isNaN(n)) return 'Enter a number.'
  if (n < 0) return 'Cannot be negative.'
  return max !== undefined && n > max ? `Up to ${max}.` : null
}

/**
 * What is being typed into a number box. Good values are saved as they are typed. When the typing turns into a mistake
 * (3.42, then 3, then 34), the value from before it comes back, so half a number is never what stays. A value that
 * changes from elsewhere, such as another device or a reset, replaces what was typed.
 */
function useNumberDraft(value: number | null, onValue: (n: number | null) => void, max: number | undefined, blank: 'clear' | 'keep', /** A saved value already over the limit may stay, or be typed again. */ keepsOver = false) {
  const [draft, setDraft] = useState<string | null>(null)
  const [seen, setSeen] = useState(value)
  /** The value before this round of typing, while there is one. */
  const [before, setBefore] = useState<{ value: number | null } | null>(null)
  if (seen !== value) {
    setSeen(value)
    setDraft(null)
    setBefore(null)
  }
  const limit = max !== undefined && keepsOver ? Math.max(max, (before ? before.value : value) ?? 0) : max
  const save = (n: number | null) => {
    if (n === value) return
    setSeen(n)
    onValue(n)
  }
  return {
    text: draft ?? (value === null ? '' : String(value)),
    error: draft === null ? null : numberProblem(draft, limit),
    type: (text: string) => {
      const from = before ?? { value }
      setBefore(from)
      setDraft(text)
      const t = text.trim()
      if (numberProblem(text, limit)) save(from.value)
      else if (t === '') {
        if (blank === 'clear') save(null)
      } else if (t !== '.') save(decimal(t))
    },
    /** Leaving the box. A mistake stays to be fixed, unless told to let it go. */
    leave: (always = false) => {
      setBefore(null)
      if (always || draft === null || !numberProblem(draft, limit)) setDraft(null)
    },
  }
}

/**
 * A number box in the app's own look. It can be blank or wrong while someone is typing: only a good value is
 * passed on, and a mistake is explained under the box until it is fixed.
 */
export function NumberBox({
  label,
  name,
  value,
  onValue,
  max,
  blank = 'keep',
  placeholder,
  suffix,
  className,
}: {
  /** Shown above the box. Without it, `name` is only spoken. */
  label?: string
  name?: string
  value: number | null
  onValue: (n: number | null) => void
  max?: number
  /** What an empty box means: no value, or a pause before the next one. */
  blank?: 'clear' | 'keep'
  placeholder?: string
  suffix?: string
  className?: string
}) {
  const id = useId()
  const box = useNumberDraft(value, onValue, max, blank)
  const error = box.error
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      {label ? (
        <label htmlFor={id} className="text-[13px] text-muted">
          {label}
        </label>
      ) : null}
      <div className="relative">
        <Input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          aria-label={label ? undefined : name}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          placeholder={placeholder}
          className={cn('h-11 w-full text-[15px] font-medium tabular-nums aria-invalid:border-bad aria-invalid:focus:ring-bad/15', suffix && 'pr-8')}
          value={box.text}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => box.type(e.target.value)}
          onBlur={() => box.leave()}
        />
        {suffix ? (
          <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-muted" aria-hidden="true">
            {suffix}
          </span>
        ) : null}
      </div>
      {error ? (
        <p id={`${id}-error`} className="text-xs text-bad">
          {error}
        </p>
      ) : null}
    </div>
  )
}

/** Units: a press for whole ones, or type a half. */
export function Stepper({ label, value, onValue, max = 12 }: { label: string; value: number; onValue: (n: number) => void; max?: number }) {
  const id = useId()
  const limit = Math.max(max, value)
  const box = useNumberDraft(value, (n) => onValue(n ?? 0), max, 'keep', true)
  const set = (n: number) => {
    box.leave(true)
    onValue(Math.min(Math.max(n, 0), limit))
  }
  const said = label.charAt(0).toLowerCase() + label.slice(1)
  const up = () => set(Math.floor(value) + 1)
  const down = () => set(Math.ceil(value) - 1)
  const button = 'motion-press grid h-full w-8 shrink-0 cursor-pointer place-items-center rounded-full text-muted transition-[color,background-color,transform] duration-150 hover:bg-fill-strong hover:text-ink active:scale-90 disabled:pointer-events-none disabled:opacity-30 pointer-coarse:w-11'
  return (
    <div role="group" aria-label={label} className="relative flex h-9 items-center rounded-full bg-fill transition-shadow duration-150 focus-within:ring-2 focus-within:ring-accent/40 pointer-coarse:h-11">
      <button type="button" className={button} aria-label={`Fewer ${said}`} disabled={value <= 0} onClick={down}>
        <Minus className="size-3.5" aria-hidden="true" />
      </button>
      <input
        type="text"
        inputMode="decimal"
        autoComplete="off"
        aria-label={label}
        aria-invalid={box.error ? true : undefined}
        aria-describedby={box.error ? id : undefined}
        className="h-full w-8 bg-transparent text-center text-sm font-semibold text-ink tabular-nums outline-none aria-invalid:text-bad"
        value={box.text}
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
          e.preventDefault()
          if (e.key === 'ArrowUp') up()
          else down()
        }}
        onChange={(e) => box.type(e.target.value)}
        onBlur={() => box.leave(true)}
      />
      <button type="button" className={button} aria-label={`More ${said}`} disabled={value >= max} onClick={up}>
        <Plus className="size-3.5" aria-hidden="true" />
      </button>
      {box.error ? (
        <p id={id} role="alert" className="absolute top-full left-1/2 z-10 mt-1.5 -translate-x-1/2 rounded-lg border border-line bg-surface px-2.5 py-1 text-xs whitespace-nowrap text-bad shadow-pop">
          {box.error}
        </p>
      ) : null}
    </div>
  )
}

const R = 15
const AROUND = 2 * Math.PI * R

/** How a score went, as a ring that fills. Not graded yet is a dashed one. */
export function ScoreRing({ percent }: { percent: number | null }) {
  const part = percent === null ? 0 : Math.min(1, Math.max(0, percent / 100))
  return (
    <svg viewBox="0 0 36 36" className="size-9 -rotate-90" aria-hidden="true">
      <circle cx="18" cy="18" r={R} fill="none" strokeWidth="3.5" className={percent === null ? 'stroke-line-strong' : 'stroke-fill-strong'} strokeDasharray={percent === null ? '2.2 4.08' : undefined} />
      {part > 0 ? <circle cx="18" cy="18" r={R} fill="none" strokeWidth="3.5" strokeLinecap="round" className="glide stroke-accent-fill" strokeDasharray={AROUND} strokeDashoffset={AROUND * (1 - part)} /> : null}
    </svg>
  )
}
