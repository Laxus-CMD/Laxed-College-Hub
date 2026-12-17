import { useState } from 'react'
import { Card } from '@/components/ui/Card'
import { addDays, dateKey, plural, startOfDay, WEEKDAY_SHORT } from '@/lib/time'
import { cn } from '@/lib/cn'
import { getUrgency } from '@/features/assignments/urgency'
import { useCourseMap } from '@/store/selectors'
import { useScheduleStore, useTaskStore } from '@/store/scoped'
import '@/features/grades/grades.css'

/** How many tasks fill a day's track, until a day holds more. */
const ROOM = 4

/** What is due on each of the next 7 days, one block a task, in the color of its course. */
export function WeekLoadCard({ now }: { now: Date }) {
  const tasks = useTaskStore((s) => s.tasks)
  const order = useScheduleStore((s) => s.courses)
  const courses = useCourseMap()
  const [active, setActive] = useState<number | null>(null)
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(startOfDay(now), i)
    return { date, key: dateKey(date), due: [] as (string | undefined)[] }
  })
  let overdue = 0
  for (const t of tasks) {
    if (t.done || !t.due) continue
    if (getUrgency(t, now) === 'overdue') overdue++
    else days.find((d) => d.key === t.due!.slice(0, 10))?.due.push(t.courseId)
  }
  const rank = (id: string | undefined) => order.findIndex((c) => c.id === id)
  for (const d of days) d.due.sort((a, b) => rank(b) - rank(a))
  const total = days.reduce((sum, d) => sum + d.due.length, 0)
  const room = Math.max(ROOM, ...days.map((d) => d.due.length))
  const name = (d: (typeof days)[number], i: number) => (i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : d.date.toLocaleDateString('en-US', { weekday: 'long' }))
  const said = active === null ? `${plural(total, 'task')} due` : `${name(days[active]!, active)}, ${days[active]!.due.length ? plural(days[active]!.due.length, 'task') : 'nothing due'}`

  return (
    <Card aria-label="Next 7 days" className="flex flex-col">
      <div className="mb-4 flex min-h-8 items-center justify-between gap-3">
        <h3 className="text-[15px] font-semibold tracking-[-0.01em]">Next 7 days</h3>
        <span className="text-[13px] text-muted tabular-nums">
          {overdue > 0 && active === null ? <span className="font-medium text-bad">{overdue} overdue, </span> : null}
          {said}
        </span>
      </div>
      <div
        className="grid min-h-36 grow grid-cols-7"
        role="img"
        aria-label={`Tasks due per day for the next seven days: ${days.map((d, i) => `${name(d, i)} ${d.due.length}`).join(', ')}`}
        onPointerLeave={() => setActive(null)}
      >
        {days.map((d, i) => (
          <div key={d.key} onPointerEnter={() => setActive(i)} className={cn('flex flex-col items-center gap-2 transition-opacity duration-200', active !== null && active !== i && 'opacity-40')}>
            <div className="flex w-full max-w-8 grow flex-col justify-end overflow-hidden rounded-[8px] bg-fill/70">
              <div className="rise flex w-full flex-col gap-0.5" style={{ height: `${(d.due.length / room) * 100}%`, ['--i' as string]: i }}>
                {d.due.map((id, n) => (
                  <i key={n} className="block min-h-0.5 w-full grow" style={{ background: courses.get(id ?? '')?.color ?? 'var(--color-line-strong)' }} />
                ))}
              </div>
            </div>
            <span className={cn('text-center text-[11px] leading-tight tabular-nums', i === 0 ? 'font-semibold text-accent' : 'text-muted')}>
              {i === 0 ? 'Today' : WEEKDAY_SHORT[d.date.getDay()]}
              <br />
              {d.date.getDate()}
            </span>
          </div>
        ))}
      </div>
    </Card>
  )
}
