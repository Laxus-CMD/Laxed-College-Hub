import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Button, IconButton } from '@/components/ui/Button'
import { Popover } from '@/components/ui/Popover'
import { cn } from '@/lib/cn'
import { addDays, dateKey, parseDateKey, startOfWeek } from '@/lib/time'

const DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
const long = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
/** "Fri, Nov 27", with the year only when it is another one. */
const short = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) })
/** A month along, on the same day or the last one it has. */
const addMonths = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate()))

/** Picks a day, with the app's own calendar instead of the browser's. Values are "YYYY-MM-DD", or empty for none. */
export function DateField({
  label,
  value,
  onChange,
  min,
  required = false,
  disabled,
  placeholder = 'No date',
  className,
  autoFocus = false,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  /** The first day that can be picked. */
  min?: string
  /** There is always a day: no way to clear it. */
  required?: boolean
  disabled?: boolean
  placeholder?: string
  className?: string
  /** Where focus starts in a panel or dialog. */
  autoFocus?: boolean
}) {
  const button = useRef<HTMLButtonElement>(null)
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null)
  const pick = (next: string) => {
    setAnchor(null)
    if (next !== value) onChange(next)
  }
  return (
    <>
      <button
        ref={button}
        type="button"
        data-autofocus={autoFocus || undefined}
        aria-haspopup="dialog"
        aria-expanded={anchor !== null}
        aria-label={`${label}: ${value ? long(parseDateKey(value)) : placeholder}`}
        disabled={disabled}
        onClick={() => setAnchor((a) => (a ? null : button.current))}
        className={cn('inline-flex h-8 cursor-pointer items-center gap-2 rounded-xl bg-fill px-3 text-[13px] whitespace-nowrap hover:bg-fill-strong disabled:cursor-default disabled:opacity-50 pointer-coarse:h-11', value ? 'text-ink' : 'text-muted', className)}
      >
        <CalendarDays className="size-3.5 shrink-0 text-muted" aria-hidden="true" />
        <span className="truncate tabular-nums">{value ? short(parseDateKey(value)) : placeholder}</span>
      </button>
      {anchor ? (
        <Popover anchor={anchor} label={label} onClose={() => setAnchor(null)} toggleOnAnchor className="z-[82]! w-[17.5rem]! p-3!">
          <Calendar value={value} min={min} onPick={pick} clearable={!required && value !== ''} />
        </Popover>
      ) : null}
    </>
  )
}

function Calendar({ value, min, onPick, clearable }: { value: string; min?: string; onPick: (value: string) => void; clearable: boolean }) {
  const [today] = useState(() => new Date())
  /** The day the keyboard is on. Its month is the one shown. */
  const within = (d: Date) => (min && dateKey(d) < min ? parseDateKey(min) : d)
  const [at, setAt] = useState(() => within(value ? parseDateKey(value) : today))
  const grid = useRef<HTMLDivElement>(null)
  const follow = useRef(false)
  const atKey = dateKey(at)
  const todayKey = dateKey(today)
  const off = (key: string) => min !== undefined && key < min

  useLayoutEffect(() => {
    if (!follow.current) return
    follow.current = false
    grid.current?.querySelector<HTMLElement>(`[data-date="${atKey}"]`)?.focus()
  }, [atKey])

  const onKeyDown = (e: KeyboardEvent) => {
    const next =
      e.key === 'ArrowRight' ? addDays(at, 1)
      : e.key === 'ArrowLeft' ? addDays(at, -1)
      : e.key === 'ArrowDown' ? addDays(at, 7)
      : e.key === 'ArrowUp' ? addDays(at, -7)
      : e.key === 'PageDown' ? addMonths(at, 1)
      : e.key === 'PageUp' ? addMonths(at, -1)
      : e.key === 'Home' ? startOfWeek(at)
      : e.key === 'End' ? addDays(startOfWeek(at), 6)
      : null
    if (!next) return
    e.preventDefault()
    e.stopPropagation()
    follow.current = true
    setAt(within(next))
  }

  // Not `disabled`: that would drop the focus of whoever just pressed it, and Escape with it.
  const earliest = off(dateKey(new Date(at.getFullYear(), at.getMonth(), 0)))
  const first = startOfWeek(new Date(at.getFullYear(), at.getMonth(), 1))
  // Always six weeks, so the panel never changes height under the pointer.
  const days = Array.from({ length: 42 }, (_, i) => addDays(first, i))
  const tomorrow = dateKey(addDays(today, 1))
  return (
    <div>
      <div className="mb-1.5 flex items-center">
        <p aria-live="polite" className="flex-1 pl-2 text-[14px] font-semibold tracking-[-0.01em]">
          {at.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
        </p>
        <IconButton label="Previous month" aria-disabled={earliest || undefined} className="aria-disabled:opacity-40" onClick={() => !earliest && setAt(within(addMonths(at, -1)))}>
          <ChevronLeft className="size-4" aria-hidden="true" />
        </IconButton>
        <IconButton label="Next month" onClick={() => setAt(addMonths(at, 1))}>
          <ChevronRight className="size-4" aria-hidden="true" />
        </IconButton>
      </div>
      <div className="grid grid-cols-7 text-center text-[11px] text-faint" aria-hidden="true">
        {DAYS.map((d, i) => (
          <span key={i} className="py-1">
            {d}
          </span>
        ))}
      </div>
      <div ref={grid} role="group" aria-label="Days" onKeyDown={onKeyDown} className="grid grid-cols-7 justify-items-center">
        {days.map((d) => {
          const key = dateKey(d)
          const on = key === value
          return (
            <button
              key={key}
              type="button"
              data-date={key}
              data-autofocus={key === atKey || undefined}
              tabIndex={key === atKey ? 0 : -1}
              aria-label={long(d)}
              aria-pressed={on}
              aria-current={key === todayKey ? 'date' : undefined}
              disabled={off(key)}
              onClick={() => onPick(key)}
              className={cn(
                'motion-press grid size-9 cursor-pointer place-items-center rounded-full text-[13px] tabular-nums transition-[background-color,color,transform] duration-150 active:scale-90 disabled:cursor-default disabled:opacity-30',
                on ? 'bg-accent-fill font-semibold text-on-accent' : 'hover:bg-fill-strong',
                !on && (key === todayKey ? 'font-semibold text-accent shadow-[inset_0_0_0_1.5px_var(--color-line-strong)]' : d.getMonth() === at.getMonth() ? 'text-ink' : 'text-faint'),
              )}
            >
              {d.getDate()}
            </button>
          )
        })}
      </div>
      <div className="mt-2 flex items-center gap-1 border-t border-line pt-2">
        <Button size="sm" variant="subtle" disabled={off(todayKey)} onClick={() => onPick(todayKey)}>
          Today
        </Button>
        <Button size="sm" variant="subtle" disabled={off(tomorrow)} onClick={() => onPick(tomorrow)}>
          Tomorrow
        </Button>
        <span className="flex-1" />
        {clearable ? (
          <Button size="sm" variant="subtle" onClick={() => onPick('')}>
            Clear
          </Button>
        ) : null}
      </div>
    </div>
  )
}
