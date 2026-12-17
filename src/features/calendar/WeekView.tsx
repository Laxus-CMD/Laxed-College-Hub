import { useLayoutEffect, useRef, type MouseEvent, type PointerEvent } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { Plus } from 'lucide-react'
import type { ClassSession, Course, Task } from '@/types'
import type { PopoverAnchor } from '@/components/ui/Popover'
import { cn } from '@/lib/cn'
import { dateKey, formatClock, formatRange, fromMinutes, toMinutes } from '@/lib/time'
import { dayItems, layoutLanes, longDay, timedSpan, type DayItems } from './calendarModel'
import { ClassInfo, DraggableTask, TaskMarker } from './events'
import { taskLabel, taskLook, useHoverDetails } from './eventStyle'

export const PX_PER_HOUR = 60
/** Deadlines shown in a day before "N more". */
const DEADLINES_SHOWN = 3
const TODAY_TINT = 'bg-accent-fill/[0.05]'
/** New things start on a quarter hour. */
const SNAP = 15

export interface ViewHandlers {
  onTask: (id: string, anchor: HTMLElement) => void
  onClass: (id: string, day: Date, anchor: HTMLElement) => void
  onNew: (date: string, time: string | null, anchor: PopoverAnchor) => void
  /** Opens the day panel. */
  onDay: (day: Date) => void
}

type Block = { kind: 'class'; session: ClassSession } | { kind: 'task'; task: Task; due: number }

const hourLabel = (h: number) => `${h % 12 || 12} ${h >= 12 && h < 24 ? 'PM' : 'AM'}`

/** A week: days across, a row for each day's deadlines, then classes and timed tasks by the hour. */
export function WeekView({
  days,
  now,
  sessions,
  byDate,
  courses,
  hours,
  selected,
  adding,
  handlers,
}: {
  days: Date[]
  now: Date
  sessions: ClassSession[]
  byDate: Map<string, Task[]>
  courses: Map<string, Course>
  /** First and last hour shown, fitted to the schedule. */
  hours: { start: number; end: number }
  /** The day open in the side panel. */
  selected: string | null
  /** The time something new is being made for, kept marked while its panel is open. */
  adding: { date: string; time: string } | null
  handlers: ViewHandlers
}) {
  const perDay = days.map((day) => ({ day, items: dayItems(day, sessions, byDate) }))
  const { start: startHour, end: endHour } = hours
  const height = (endHour - startHour) * PX_PER_HOUR
  const todayKey = dateKey(now)
  const nowMin = now.getHours() * 60 + now.getMinutes()
  const cols = { gridTemplateColumns: `3.75rem repeat(${days.length}, minmax(7.5rem, 1fr))` }
  const showsNow = perDay.some(({ day }) => dateKey(day) === todayKey) && nowMin >= startHour * 60 && nowMin <= endHour * 60

  // Opens on the part of the day that matters: now, with a little of what came before it. Only when
  // the calendar opens. After that, where it is scrolled is the student's business.
  const scroller = useRef<HTMLDivElement>(null)
  const opening = useRef(showsNow ? Math.max(0, ((nowMin - startHour * 60) / 60 - 1.5) * PX_PER_HOUR) : 0)
  useLayoutEffect(() => {
    if (scroller.current && opening.current) scroller.current.scrollTop = opening.current
  }, [])

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
      <div ref={scroller} className="max-h-[calc(100svh-13rem)] min-h-[28rem] overflow-auto overscroll-contain" data-calendar-scroll>
        <div style={{ minWidth: `calc(3.75rem + ${days.length} * 7.5rem)` }}>
          {/* Days and deadlines stay in view while the hours scroll. */}
          <div className="sticky top-0 z-[3] bg-surface">
            <div className="grid border-b border-line" style={cols}>
              <div />
              {perDay.map(({ day }) => {
                const key = dateKey(day)
                const today = key === todayKey
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handlers.onDay(day)}
                    aria-label={`${longDay(day)}, details`}
                    aria-current={today ? 'date' : undefined}
                    aria-pressed={selected === key}
                    className={cn(
                      'flex cursor-pointer items-center gap-2 px-3 py-3 text-left transition-colors duration-150 hover:bg-fill/60 focus-visible:-outline-offset-2',
                      today && TODAY_TINT,
                      selected === key && 'bg-fill',
                    )}
                  >
                    <span
                      className={cn(
                        'evt-in grid h-8 min-w-8 place-items-center rounded-full text-[19px] leading-none font-semibold tracking-[-0.02em] tabular-nums transition-colors',
                        today ? 'bg-accent-fill text-on-accent' : key < todayKey ? 'text-muted' : 'text-ink',
                      )}
                    >
                      {day.getDate()}
                    </span>
                    <span className={cn('text-[13px]', today ? 'font-semibold text-accent' : 'text-muted')}>{day.toLocaleDateString('en-US', { weekday: 'short' })}</span>
                  </button>
                )
              })}
            </div>
            <div className="grid border-b border-line" style={cols}>
              <div className="self-start pt-3 pr-2.5 text-right text-[11px] text-muted">Due</div>
              {perDay.map(({ day, items }) => (
                <DeadlineCell key={dateKey(day)} day={day} today={dateKey(day) === todayKey} items={items} courses={courses} handlers={handlers} />
              ))}
            </div>
          </div>

          <div className="relative grid" style={{ ...cols, height }}>
            <div className="relative">
              {Array.from({ length: endHour - startHour - 1 }, (_, i) => (
                <span
                  key={i}
                  // The time now takes the place of an hour it would sit on.
                  className={cn('absolute right-2.5 -translate-y-1/2 text-[11px] whitespace-nowrap text-muted tabular-nums transition-opacity', showsNow && Math.abs((startHour + i + 1) * 60 - nowMin) < 14 && 'opacity-0')}
                  style={{ top: (i + 1) * PX_PER_HOUR }}
                >
                  {hourLabel(startHour + i + 1)}
                </span>
              ))}
              {showsNow ? (
                <span className="absolute right-2.5 -translate-y-1/2 text-[11px] font-semibold whitespace-nowrap text-bad tabular-nums transition-[top] duration-500" style={{ top: ((nowMin - startHour * 60) / 60) * PX_PER_HOUR }} aria-hidden="true">
                  {formatClock(nowMin).slice(0, -3)}
                </span>
              ) : null}
            </div>
            {perDay.map(({ day, items }) => (
              <DayColumn key={dateKey(day)} day={day} items={items} courses={courses} startHour={startHour} today={dateKey(day) === todayKey} nowMin={nowMin} past={dateKey(day) < todayKey} endHour={endHour} adding={adding?.date === dateKey(day) ? adding.time : null} handlers={handlers} />
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

function DayColumn({
  day,
  items,
  courses,
  startHour,
  endHour,
  today,
  past,
  nowMin,
  adding,
  handlers,
}: {
  day: Date
  items: DayItems
  courses: Map<string, Course>
  startHour: number
  endHour: number
  today: boolean
  past: boolean
  nowMin: number
  adding: string | null
  handlers: ViewHandlers
}) {
  const key = dateKey(day)
  const ghost = useRef<HTMLSpanElement>(null)
  const { setNodeRef, isOver } = useDroppable({ id: `grid:${key}`, data: { date: key, kind: 'grid' } })
  const blocks = layoutLanes<Block>([
    ...items.classes.map((session) => ({ item: { kind: 'class' as const, session }, start: toMinutes(session.start), end: toMinutes(session.end) })),
    ...items.timed.map(({ task, minutes }) => ({ item: { kind: 'task' as const, task, due: minutes }, ...(task.study?.parent ? {start:minutes,end:minutes+(task.estimate??30)} : timedSpan(minutes, startHour)) })),
  ])

  /** A press on an empty part of the day: something new at that time. */
  const addAt = (e: MouseEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return
    const at = { top: e.clientY, bottom: e.clientY, left: e.clientX, right: e.clientX }
    handlers.onNew(key, fromMinutes(minutesAt(e)), { getBoundingClientRect: () => at })
  }
  const minutesAt = (e: MouseEvent<HTMLDivElement>) => {
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top
    const minutes = Math.round((startHour * 60 + (y / PX_PER_HOUR) * 60) / SNAP) * SNAP
    return Math.max(0, Math.min(minutes, 23 * 60 + 45))
  }
  const yOf = (minutes: number) => ((minutes - startHour * 60) / 60) * PX_PER_HOUR
  /** Shows where a press would land. Moved by hand: the pointer is too quick to render for. */
  const follow = (e: PointerEvent<HTMLDivElement>) => {
    const el = ghost.current
    if (!el || e.pointerType !== 'mouse') return
    const empty = e.target === e.currentTarget && e.buttons === 0
    el.style.opacity = empty ? '1' : '0'
    if (!empty) return
    const minutes = minutesAt(e)
    el.style.transform = `translateY(${yOf(minutes)}px)`
    el.textContent = formatClock(minutes)
  }

  return (
    <div
      ref={setNodeRef}
      role="presentation"
      data-day={key}
      onClick={addAt}
      onPointerMove={follow}
      onPointerLeave={() => {
        if (ghost.current) ghost.current.style.opacity = '0'
      }}
      className={cn('relative cursor-cell border-l border-line/70 transition-colors', today && TODAY_TINT, isOver && 'bg-accent-fill/[0.08]')}
      style={{
        backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${PX_PER_HOUR - 1}px, color-mix(in srgb, var(--color-line) 55%, transparent) ${PX_PER_HOUR - 1}px, color-mix(in srgb, var(--color-line) 55%, transparent) ${PX_PER_HOUR}px)`,
      }}
    >
      <span ref={ghost} aria-hidden="true" className={cn(GHOST, 'bg-fill text-muted opacity-0 transition-opacity duration-150')} />
      {adding ? (
        <span aria-hidden="true" className={cn(GHOST, 'bg-accent-fill/15 text-accent')} style={{ transform: `translateY(${yOf(toMinutes(adding))}px)` }}>
          {formatClock(toMinutes(adding))}
        </span>
      ) : null}
      {blocks.map((b) => {
        // Always inside its own time slot, so back-to-back events never overlap: 1 px above, 2 px below.
        const top = ((b.start - startHour * 60) / 60) * PX_PER_HOUR + 1
        const h = Math.max(1, ((b.end - b.start) / 60) * PX_PER_HOUR - 3)
        /** Too short for stacked lines: one line, tighter padding. */
        const compact = h < 46
        const box = { top, height: h, left: `calc(${(b.lane / b.lanes) * 100}% + 3px)`, width: `calc(${100 / b.lanes}% - 6px)` }
        if (b.item.kind === 'class') return <ClassBlock key={b.item.session.id} session={b.item.session} course={courses.get(b.item.session.courseId)} day={day} box={box} h={h} compact={compact} past={past || (today && b.end <= nowMin)} live={today && b.start <= nowMin && nowMin < b.end} handlers={handlers} />
        const t = b.item.task
        const course = t.courseId ? courses.get(t.courseId) : undefined
        const at = formatClock(b.item.due)
        const look = taskLook(t, course?.color)
        return (
          <DraggableTask
            key={t.id}
            task={t}
            course={course}
            label={taskLabel(t, ` ${longDay(day)} at ${at}`)}
            onOpen={(el) => handlers.onTask(t.id, el)}
            className={cn('evt-in absolute z-[2] flex items-center gap-1.5 overflow-hidden rounded-lg px-2 text-left text-[12px] leading-none', look.className, t.done && 'opacity-70')}
            style={{ ...box, ...look.style, ...(t.category === 'exam' || t.done ? {} : { boxShadow: 'inset 0 0 0 1px var(--color-line)' }) }}
          >
            <TaskMarker task={t} color={course?.color} />
            <span className={cn('min-w-0 flex-1 truncate', t.done && 'line-through')}>{t.title}</span>
            <span className={cn('shrink-0 text-[11px] font-normal tabular-nums', t.done ? 'text-muted' : 'text-ink/80')}>{at}</span>
          </DraggableTask>
        )
      })}
      {today && nowMin >= startHour * 60 && nowMin <= endHour * 60 ? (
        <div
          data-testid="now-line"
          className="pointer-events-none absolute inset-x-0 z-[3] h-[1.5px] bg-bad transition-[top] duration-500 before:absolute before:-top-[3px] before:-left-[4px] before:size-[7.5px] before:rounded-full before:bg-bad before:content-['']"
          style={{ top: ((nowMin - startHour * 60) / 60) * PX_PER_HOUR }}
        />
      ) : null}
    </div>
  )
}

const GHOST = 'pointer-events-none absolute inset-x-[3px] top-0 flex h-[27px] items-center rounded-lg px-2 text-[11px] font-medium tabular-nums'

function ClassBlock({
  session: s,
  course,
  day,
  box,
  h,
  compact,
  past,
  live,
  handlers,
}: {
  session: ClassSession
  course: Course | undefined
  day: Date
  box: { top: number; height: number; left: string; width: string }
  h: number
  compact: boolean
  /** Over already, so it steps back. */
  past: boolean
  /** Being held right now. */
  live: boolean
  handlers: ViewHandlers
}) {
  const range = formatRange(s.start, s.end)
  const hover = useHoverDetails(() => <ClassInfo session={s} course={course} />)
  return (
    <button
      type="button"
      data-compact={compact || undefined}
      {...hover}
      onClick={(e) => handlers.onClass(s.id, day, e.currentTarget)}
      aria-label={`${course?.code ?? 'Class'}, ${longDay(day)}, ${range}${s.room ? `, ${s.room}` : ''}`}
      className={cn(
        'evt evt-in absolute z-[1] flex cursor-pointer overflow-hidden text-left',
        compact ? 'items-center gap-1.5 rounded-lg pr-2 pl-2.5 leading-none' : 'flex-col gap-0.5 rounded-[10px] pr-2.5 pl-3 py-2 leading-snug',
      )}
      data-past={past || undefined}
      data-live={live || undefined}
      style={{ ...box, ['--c' as string]: course?.color ?? 'var(--color-faint)' }}
    >
      <span className={cn('truncate font-semibold tracking-[-0.005em]', compact ? 'shrink-0 text-[12px]' : 'text-[13px]')}>{course?.code ?? 'Class'}</span>
      {compact ? (
        h >= 14 ? <span className="min-w-0 evt-sub truncate text-[11px] tabular-nums">{formatClock(toMinutes(s.start))}</span> : null
      ) : (
        <>
          <span className="evt-sub truncate text-[12px] tabular-nums">{range}</span>
          {h >= 64 && s.room ? <span className="evt-sub truncate text-[12px]">{s.room}</span> : null}
        </>
      )}
    </button>
  )
}

/** Deadlines: tasks due that day with no particular time. A drop here makes a task due that day. */
function DeadlineCell({ day, today, items, courses, handlers }: { day: Date; today: boolean; items: DayItems; courses: Map<string, Course>; handlers: ViewHandlers }) {
  const key = dateKey(day)
  const { setNodeRef, isOver } = useDroppable({ id: `due:${key}`, data: { date: key, kind: 'due' } })
  const all = items.deadlines
  const shown = all.length > DEADLINES_SHOWN ? all.slice(0, DEADLINES_SHOWN - 1) : all
  const hidden = all.length - shown.length
  const addHere = (e: MouseEvent<HTMLElement>) => {
    if (e.target === e.currentTarget) handlers.onNew(key, null, e.currentTarget)
  }
  return (
    // Deadlines on the left, + in a column of its own: the two never share a spot.
    // On touch screens there is no +; a tap on the empty part of the day does the same.
    <div
      ref={setNodeRef}
      role="presentation"
      onClick={addHere}
      className={cn(
        'group grid min-h-10 cursor-cell grid-cols-[minmax(0,1fr)_1.5rem] items-start gap-1 border-l border-line/70 py-1.5 pr-1 pl-1.5 transition-colors pointer-coarse:grid-cols-[minmax(0,1fr)] pointer-coarse:pr-1.5',
        today && TODAY_TINT,
        isOver && 'bg-accent-fill/[0.08]',
      )}
    >
      <div role="presentation" onClick={addHere} className="flex min-h-7 min-w-0 flex-col gap-1 self-stretch">
        {shown.map((task) => {
          const course = task.courseId ? courses.get(task.courseId) : undefined
          const look = taskLook(task, course?.color)
          return (
            <DraggableTask
              key={task.id}
              task={task}
              course={course}
              label={taskLabel(task, ` ${longDay(day)}`)}
              onOpen={(el) => handlers.onTask(task.id, el)}
              className={cn('evt-in flex min-h-7 w-full min-w-0 items-center gap-1.5 rounded-lg px-2 py-1 text-left text-[12px] leading-tight', look.className)}
              style={look.style}
            >
              <TaskMarker task={task} color={course?.color} />
              <span className={cn('min-w-0 flex-1 truncate', task.done && 'line-through')}>{task.title}</span>
            </DraggableTask>
          )
        })}
        {hidden > 0 ? (
          <button
            type="button"
            onClick={() => handlers.onDay(day)}
            aria-label={`${hidden} more due ${longDay(day)}`}
            className="cursor-pointer self-start rounded-lg px-2 py-1 text-[12px] font-medium text-muted transition-colors hover:bg-fill hover:text-ink"
          >
            {hidden} more
          </button>
        ) : null}
      </div>
      <button
        type="button"
        aria-label={`Add a task due ${longDay(day)}`}
        onClick={(e) => handlers.onNew(key, null, e.currentTarget)}
        className="mt-0.5 grid size-6 cursor-pointer place-items-center rounded-full text-muted opacity-0 transition-opacity group-hover:opacity-100 hover:bg-fill hover:text-ink focus-visible:opacity-100 pointer-coarse:hidden"
      >
        <Plus className="size-3.5" aria-hidden="true" />
      </button>
    </div>
  )
}
