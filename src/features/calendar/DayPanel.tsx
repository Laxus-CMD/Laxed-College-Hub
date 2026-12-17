import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import type { Course } from '@/types'
import { Button, IconButton } from '@/components/ui/Button'
import { CheckButton } from '@/components/ui/CheckButton'
import { cn } from '@/lib/cn'
import { dateKey, formatClock, formatDuration, formatRange } from '@/lib/time'
import { useTaskStore } from '@/store/scoped'
import { conflictsOn, freePeriods, longDay, type DayItems, type Span } from './calendarModel'

const span = (s: Span) => `${formatClock(s.start)} to ${formatClock(s.end)}`

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-1">
      <h3 className="mb-0.5 text-[13px] text-muted">{title}</h3>
      {children}
    </section>
  )
}

/** Whose it is, with the calendar's diamond for an exam. */
function TaskDot({ exam, course }: { exam: boolean; course: Course | undefined }) {
  return <i className={cn('size-2 shrink-0', exam ? 'rotate-45 rounded-[1.5px]' : 'rounded-full')} style={{ background: course?.color ?? 'var(--color-ink)' }} aria-hidden="true" />
}

/**
 * One day in detail, beside the calendar: its classes, what is due, the free time between
 * classes, and anything that clashes. Closes with its button or Escape.
 */
export function DayPanel({
  day,
  now,
  items,
  courses,
  onClose,
  onTask,
  onClass,
  onAdd,
  onWeek,
  embedded = false,
}: {
  day: Date
  now: Date
  items: DayItems
  courses: Map<string, Course>
  onClose: () => void
  onTask: (id: string, el: HTMLElement) => void
  onClass: (id: string, el: HTMLElement) => void
  onAdd: (el: HTMLElement) => void
  /** In the month view: show this day's week. */
  onWeek?: () => void
  /** On a phone the panel is the page itself: no close button, no sticky box, and picking a day does not move focus. */
  embedded?: boolean
}) {
  const toggleTask = useTaskStore((s) => s.toggleTask)
  const heading = useRef<HTMLHeadingElement>(null)
  const key = dateKey(day)
  // Focus follows the day that was picked, so keyboard and screen reader users land on it.
  useEffect(() => {
    if (!embedded) heading.current?.focus()
  }, [key, embedded])

  const tasks = [...items.deadlines.map((task) => ({ task, time: null as number | null })), ...items.timed.map(({ task, minutes }) => ({ task, time: minutes as number | null }))]
  const free = freePeriods(items)
  const clashes = conflictsOn(items)
  const nameOf = (id: string) => {
    const s = items.classes.find((c) => c.id === id)
    if (s) return courses.get(s.courseId)?.code ?? 'A class'
    return items.timed.find((t) => t.task.id === id)?.task.title ?? 'An exam'
  }
  const relative = key === dateKey(now) ? 'Today' : null
  const row = 'flex min-h-10 w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-[15px] transition-colors duration-150 hover:bg-fill/60 active:bg-fill pointer-coarse:min-h-11'

  return (
    <aside
      aria-labelledby="day-panel-title"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onClose()
        }
      }}
      className={cn('flex flex-col gap-5 rounded-2xl border border-line bg-surface p-5 shadow-card', !embedded && 'panel-in xl:sticky xl:top-4 xl:max-h-[calc(100svh-2rem)] xl:overflow-y-auto')}
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          {relative ? <p className="text-[13px] font-semibold text-accent">{relative}</p> : null}
          <h2 id="day-panel-title" ref={heading} tabIndex={-1} className="text-[19px] leading-tight font-semibold tracking-[-0.02em] outline-none">
            {longDay(day)}
          </h2>
        </div>
        {embedded ? null : (
          <IconButton label="Close day details" onClick={onClose} className="-mt-1 -mr-1.5">
            <X className="size-4" aria-hidden="true" />
          </IconButton>
        )}
      </div>

      {clashes.length > 0 ? (
        <Section title="Clashes">
          {clashes.map((c) => (
            <p key={`${c.a}-${c.b}`} className="text-[13px] text-warn">
              {nameOf(c.a)} and {nameOf(c.b)} overlap, {span(c.span)}
            </p>
          ))}
        </Section>
      ) : null}

      <Section title="Classes">
        {items.classes.length === 0 ? (
          <p className="text-[15px] text-muted">No classes</p>
        ) : (
          <ul className="-mx-2 flex flex-col">
            {items.classes.map((s) => {
              const course = courses.get(s.courseId)
              return (
                <li key={s.id}>
                  <button type="button" className={row} onClick={(e) => onClass(s.id, e.currentTarget)}>
                    <i className="size-2.5 shrink-0 rounded-full" style={{ background: course?.color }} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{course?.code ?? 'Class'}</span>
                      <span className="block truncate text-[13px] text-muted tabular-nums">
                        {formatRange(s.start, s.end)}
                        {s.room ? ` · ${s.room}` : ''}
                      </span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </Section>

      {free.length > 0 ? (
        <Section title="Free between classes">
          {free.map((f) => (
            <p key={f.start} className="flex justify-between gap-3 py-0.5 text-[13px]">
              <span className="tabular-nums">{span(f)}</span>
              <span className="text-muted">{formatDuration(f.end - f.start)}</span>
            </p>
          ))}
        </Section>
      ) : null}

      <Section title="Due">
        {tasks.length === 0 ? (
          <p className="text-[15px] text-muted">Nothing due</p>
        ) : (
          <ul className="-mx-2 flex flex-col">
            {tasks.map(({ task, time }) => {
              const course = task.courseId ? courses.get(task.courseId) : undefined
              return (
                <li key={task.id} className="flex items-center gap-1 pl-2">
                  <CheckButton checked={task.done} onChange={() => toggleTask(task.id)} label={task.done ? `Mark not done: ${task.title}` : `Mark done: ${task.title}`} />
                  <button type="button" className={cn(row, task.done && 'text-muted')} onClick={(e) => onTask(task.id, e.currentTarget)}>
                    <span className="min-w-0 flex-1 truncate">
                      <span className={cn('strike', task.done && 'text-faint')} data-done={task.done || undefined}>
                        {task.title}
                      </span>
                    </span>
                    {time !== null ? <span className="shrink-0 text-[13px] text-muted tabular-nums">{formatClock(time)}</span> : null}
                    {task.category === 'exam' || course ? <TaskDot exam={task.category === 'exam'} course={course} /> : null}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </Section>

      <div className="mt-auto flex flex-wrap gap-2">
        <Button size="sm" variant={embedded ? 'primary' : 'ghost'} className="pointer-coarse:min-h-11" onClick={(e) => onAdd(e.currentTarget)}>
          Add task
        </Button>
        {onWeek ? (
          <Button size="sm" variant="subtle" onClick={onWeek}>
            Show week
          </Button>
        ) : null}
      </div>
    </aside>
  )
}

