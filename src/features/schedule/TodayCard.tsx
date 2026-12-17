import { Card } from '@/components/ui/Card'
import { formatClock, formatDuration, toMinutes } from '@/lib/time'
import { cn } from '@/lib/cn'
import { meetsOn } from '@/features/schedule/scheduleUtils'
import { useCourseMap } from '@/store/selectors'
import { useScheduleStore } from '@/store/scoped'
import { useUiStore } from '@/store/useUiStore'

/** Today's classes in order. The one being held fills with its course's color as it goes by. */
export function TodayCard({ now }: { now: Date }) {
  const sessions = useScheduleStore((s) => s.sessions)
  const courses = useCourseMap()
  const openDrawer = useUiStore((s) => s.openDrawer)
  const nowMin = now.getHours() * 60 + now.getMinutes()
  const today = sessions
    .filter((s) => meetsOn(s, now))
    .sort((a, b) => toMinutes(a.start) - toMinutes(b.start))
  const left = today.filter((s) => toMinutes(s.end) > nowMin).length

  return (
    <Card aria-label="Today">
      <div className="mb-2 flex min-h-8 items-center justify-between gap-3">
        <h3 className="text-[15px] font-semibold tracking-[-0.01em]">Today</h3>
        {today.length ? <span className="text-[13px] text-muted tabular-nums">{left === 0 ? 'All done' : `${left} ${left === 1 ? 'class' : 'classes'} left`}</span> : null}
      </div>
      {today.length === 0 ? (
        <p className="py-1 text-[15px] text-muted">No classes today</p>
      ) : (
        <ul className="-mx-3 -mb-2">
          {today.map((s) => {
            const course = courses.get(s.courseId)
            const start = toMinutes(s.start)
            const end = toMinutes(s.end)
            const state = end <= nowMin ? 'done' : start <= nowMin ? 'now' : 'next'
            return (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => openDrawer(s.id)}
                  className={cn('today-row relative grid w-full cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 overflow-hidden rounded-2xl px-3 py-2.5 text-left transition-colors duration-150 hover:bg-fill/60 active:bg-fill', state === 'done' && 'text-muted')}
                  data-state={state}
                  style={{ ['--c' as string]: course?.color ?? 'var(--color-faint)', ...(state === 'now' ? { ['--done' as string]: `${(((nowMin - start) / Math.max(1, end - start)) * 100).toFixed(1)}%` } : {}) }}
                >
                  <i className={cn('relative size-2.5 rounded-full', state === 'done' && 'opacity-45')} style={{ background: course?.color }} aria-hidden="true" />
                  <span className="relative min-w-0">
                    <b className="block truncate text-[15px] font-medium">{course?.code ?? 'Class'}</b>
                    {s.room ? <span className="block truncate text-[13px] text-muted">{s.room}</span> : null}
                  </span>
                  <span className="relative text-right tabular-nums">
                    <span className={cn('block text-[15px]', state === 'next' && 'font-medium')}>{formatClock(start)}</span>
                    <span className="block text-[13px] text-muted">{state === 'now' ? `${formatDuration(end - nowMin)} left` : state === 'done' ? 'Done' : `to ${formatClock(end)}`}</span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}
