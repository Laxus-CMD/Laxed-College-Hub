import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Input } from '@/components/ui/Field'
import { placeNear } from '@/components/ui/placeNear'
import { cn } from '@/lib/cn'
import { parseTime } from '@/lib/parseTime'
import { formatClock, fromMinutes, toMinutes } from '@/lib/time'

const STEP = 15
const TIMES = Array.from({ length: (24 * 60) / STEP }, (_, i) => fromMinutes(i * STEP))
const say = (time: string) => formatClock(toMinutes(time))

/**
 * A time, typed the way people say it ("9", "3:30p", "1530") or picked from a list. Any minute can be typed; the list
 * goes by quarter hours. Values are "HH:mm", or empty for none.
 */
export function TimeField({
  label,
  value,
  onChange,
  required = false,
  disabled,
  placeholder = 'Any time',
  className,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  /** There is always a time: leaving it blank puts the last one back. */
  required?: boolean
  disabled?: boolean
  placeholder?: string
  className?: string
}) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  /** What is being typed, while it is. */
  const [draft, setDraft] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState(0)
  /** The keyboard or typing moved the choice, so the list follows. Under the pointer it stays still. */
  const follow = useRef(true)
  /** The arrow keys chose a row. Until then the highlight only shows where in the day this is. */
  const [chose, setChose] = useState(false)
  const typed = draft === null ? value : parseTime(draft)
  const wrong = draft !== null && draft.trim() !== '' && typed === null

  const show = (time: string | null) => {
    setChose(false)
    follow.current = true
    setAt(Math.round(toMinutes(time || value || '09:00') / STEP) % TIMES.length)
    setOpen(true)
  }
  const pick = (time: string) => {
    setDraft(null)
    setOpen(false)
    if (time !== value) onChange(time)
  }
  /** Good typing is kept, and anything else goes back to the last good time. */
  const settle = () => {
    if (draft !== null && draft.trim() === '' && !required) pick('')
    else pick(typed || value)
  }

  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      if (!list.current || !input.current) return
      list.current.style.minWidth = `${input.current.offsetWidth}px`
      placeNear(list.current, input.current)
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open])
  useLayoutEffect(() => {
    const el = list.current
    const row = el?.children[at] as HTMLElement | undefined
    if (open && follow.current && el && row) el.scrollTop = row.offsetTop - el.clientHeight / 2 + row.offsetHeight / 2
  }, [open, at])

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      follow.current = true
      if (open) setChose(true)
      if (open) setAt((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + TIMES.length) % TIMES.length)
      else show(typed)
    } else if (e.key === 'Enter' && (open || draft !== null)) {
      // Takes the time, and leaves sending the form to the next Enter.
      e.preventDefault()
      if (open && chose) pick(TIMES[at]!)
      else settle()
    } else if (e.key === 'Escape' && (open || draft !== null)) {
      e.stopPropagation()
      setDraft(null)
      setOpen(false)
    }
  }

  return (
    <>
      <Input
        ref={input}
        type="text"
        role="combobox"
        autoComplete="off"
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open && chose ? `${id}-${at}` : undefined}
        aria-invalid={wrong || undefined}
        disabled={disabled}
        placeholder={placeholder}
        value={draft ?? (value ? say(value) : '')}
        onClick={() => show(typed)}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          setDraft(e.target.value)
          show(parseTime(e.target.value))
        }}
        onBlur={settle}
        onKeyDown={onKeyDown}
        className={cn('tabular-nums aria-invalid:border-bad aria-invalid:focus:ring-bad/15', className)}
      />
      {open
        ? createPortal(
            <ul
              ref={list}
              id={id}
              role="listbox"
              aria-label={label}
              data-layer=""
              style={{ visibility: 'hidden' }}
              // The box keeps the focus, so typing can go on.
              onMouseDown={(e) => e.preventDefault()}
              className="fixed top-0 left-0 z-[82] max-h-56 overflow-y-auto overscroll-contain rounded-2xl border border-line bg-raised p-1.5 text-ink shadow-pop motion-safe:animate-[pop-in_120ms_var(--ease-apple)] dark:border-line-strong"
            >
              {TIMES.map((time, i) => (
                <li
                  key={time}
                  id={`${id}-${i}`}
                  role="option"
                  aria-selected={time === value}
                  onPointerMove={(e) => {
                    if (e.pointerType !== 'mouse' || i === at) return
                    follow.current = false
                    setAt(i)
                  }}
                  onClick={() => pick(time)}
                  className={cn('cursor-pointer rounded-[10px] px-2.5 py-1.5 text-sm tabular-nums pointer-coarse:py-2.5', i === at && 'bg-fill-strong', time === value && 'font-semibold text-accent')}
                >
                  {say(time)}
                </li>
              ))}
            </ul>,
            document.body,
          )
        : null}
    </>
  )
}
