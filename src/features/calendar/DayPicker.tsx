import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { ClassSession, Task } from '@/types'
import { IconButton } from '@/components/ui/Button'
import { cn } from '@/lib/cn'
import { addDays, dateKey, startOfWeek } from '@/lib/time'
import { dayItems, itemCount } from '@/features/calendar/calendarModel'

const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'short' })
const LONG = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
const MONTH = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' })

/**
 * The phone's way around the Schedule: one week as seven day buttons, and the day you pick
 * shown in full below. Seven equal columns, so it never needs sideways scrolling, even at 320 px.
 * A dot marks a day that has classes or tasks.
 */
export function DayPicker({
  day,
  now,
  sessions,
  byDate,
  onPick,
}: {
  day: Date
  now: Date
  sessions: ClassSession[]
  byDate: Map<string, Task[]>
  onPick: (day: Date) => void
}) {
  const monday = startOfWeek(day)
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i))
  const today = dateKey(now)
  const picked = dateKey(day)
  const sameWeek = dateKey(startOfWeek(now)) === dateKey(monday)

  return (
    <div className="mb-4 flex flex-col gap-2.5">
      <div className="flex items-center gap-1">
        <h2 aria-live="polite" className="min-w-0 flex-1 truncate text-[17px] font-semibold tracking-[-0.015em]">
          {MONTH.format(day)}
        </h2>
        <button
          type="button"
          disabled={sameWeek && picked === today}
          onClick={() => onPick(new Date(now))}
          className="motion-press h-10 cursor-pointer rounded-full px-3.5 text-[13px] font-medium text-accent transition-[background-color,transform] active:scale-[0.98] disabled:cursor-default disabled:text-faint"
        >
          Today
        </button>
        <IconButton label="Previous week" onClick={() => onPick(addDays(day, -7))}>
          <ChevronLeft className="size-[18px]" aria-hidden="true" />
        </IconButton>
        <IconButton label="Next week" onClick={() => onPick(addDays(day, 7))}>
          <ChevronRight className="size-[18px]" aria-hidden="true" />
        </IconButton>
      </div>
      <div role="group" aria-label="Pick a day" className="grid grid-cols-7 gap-1">
        {days.map((d) => {
          const key = dateKey(d)
          const busy = itemCount(dayItems(d, sessions, byDate)) > 0
          const isPicked = key === picked
          return (
            <button
              key={key}
              type="button"
              aria-pressed={isPicked}
              aria-current={key === today ? 'date' : undefined}
              aria-label={`${LONG.format(d)}${busy ? ', has items' : ''}`}
              onClick={() => onPick(d)}
              className={cn(
                'motion-press relative flex min-h-14 min-w-0 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-medium transition-[background-color,color,transform] duration-150 active:scale-[0.97]',
                isPicked ? 'bg-accent-fill text-on-accent' : 'bg-surface text-muted ring-1 ring-line ring-inset',
              )}
            >
              <span aria-hidden="true">{WEEKDAY.format(d)}</span>
              <span aria-hidden="true" className={cn('text-[16px] leading-none font-semibold tabular-nums', !isPicked && (key === today ? 'text-accent' : 'text-ink'))}>
                {d.getDate()}
              </span>
              <i aria-hidden="true" className={cn('size-1 rounded-full', busy ? (isPicked ? 'bg-on-accent' : 'bg-accent-fill') : 'bg-transparent')} />
            </button>
          )
        })}
      </div>
    </div>
  )
}
