import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { ClassSession, Course, Task } from '@/types'
import { Button, IconButton } from '@/components/ui/Button'
import { Thumb } from '@/components/ui/Thumb'
import { cn } from '@/lib/cn'
import { addDays, dateKey, startOfWeek } from '@/lib/time'
import { dayItems, itemCount, type DayItems } from '@/features/calendar/calendarModel'

const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'short' })
const LONG = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
const MONTH = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' })

/** Up to three courses a day has something for. */
function colorsOf(items: DayItems, courses: Map<string, Course>): string[] {
  const of = (id: string | undefined) => courses.get(id ?? '')?.color ?? 'var(--color-faint)'
  const tasks = [...items.deadlines, ...items.timed.map((t) => t.task)].filter((t) => !t.done)
  return [...new Set([...items.classes, ...tasks].map((x) => of(x.courseId)))].slice(0, 3)
}

/**
 * The phone's way around the Schedule: one week as seven day buttons, and the day you pick
 * shown in full below. Seven equal columns, so it never needs sideways scrolling, even at 320 px.
 * Dots say what a day holds, in the colors of its courses.
 */
export function DayPicker({
  day,
  now,
  sessions,
  byDate,
  courses,
  onPick,
}: {
  day: Date
  now: Date
  sessions: ClassSession[]
  byDate: Map<string, Task[]>
  courses: Map<string, Course>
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
        <h2 aria-live="polite" className="min-w-0 flex-1 truncate text-[19px] font-semibold tracking-[-0.02em]">
          {MONTH.format(day)}
        </h2>
        <Button size="sm" variant="tinted" disabled={sameWeek && picked === today} onClick={() => onPick(new Date(now))} className="transition-[opacity,background-color,transform] disabled:opacity-0!">
          Today
        </Button>
        <IconButton label="Previous week" onClick={() => onPick(addDays(day, -7))}>
          <ChevronLeft className="size-[18px]" aria-hidden="true" />
        </IconButton>
        <IconButton label="Next week" onClick={() => onPick(addDays(day, 7))}>
          <ChevronRight className="size-[18px]" aria-hidden="true" />
        </IconButton>
      </div>
      <div role="group" aria-label="Pick a day" className="relative grid grid-cols-7 gap-1">
        <Thumb at={picked} className="rounded-2xl bg-accent-fill" />
        {days.map((d) => {
          const key = dateKey(d)
          const items = dayItems(d, sessions, byDate)
          const busy = itemCount(items) > 0
          const isPicked = key === picked
          return (
            <button
              key={key}
              type="button"
              aria-pressed={isPicked}
              data-on={isPicked || undefined}
              aria-current={key === today ? 'date' : undefined}
              aria-label={`${LONG.format(d)}${busy ? ', has items' : ''}`}
              onClick={() => onPick(d)}
              className={cn(
                'motion-press relative flex min-h-14 min-w-0 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-2xl text-[12px] transition-[color,transform] duration-200 active:scale-[0.95]',
                isPicked ? 'text-on-accent' : 'text-muted',
              )}
            >
              <span aria-hidden="true">{WEEKDAY.format(d)}</span>
              <span aria-hidden="true" className={cn('text-[18px] leading-none font-semibold tabular-nums', !isPicked && (key === today ? 'text-accent' : 'text-ink'))}>
                {d.getDate()}
              </span>
              <span aria-hidden="true" className="mt-0.5 flex h-[5px] gap-[3px]">
                {colorsOf(items, courses).map((color) => (
                  <i key={color} className="size-[5px] rounded-full transition-colors" style={{ background: isPicked ? 'currentColor' : color }} />
                ))}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
