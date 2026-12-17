import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { navigate } from '@/lib/route'
import { compareTasks } from '@/features/assignments/urgency'
import { TaskRow } from '@/features/assignments/TaskRow'
import { useSettled, useSettling } from '@/features/assignments/useSettling'
import { TaskComposer } from '@/features/assignments/workspace/TaskComposer'
import { useCourseMap } from '@/store/selectors'
import { useTaskStore } from '@/store/scoped'

const LIMIT = 7

/** What is due next. A task checked off folds away and the one after it moves up. */
export function UpcomingTasksCard({ now }: { now: Date }) {
  const tasks = useTaskStore((s) => s.tasks)
  const courses = useCourseMap()
  const { place, leaving, toggle } = useSettling()
  const settled = useSettled()
  const real = new Map(tasks.map((t) => [t.id, t]))
  const shown = place(tasks).filter((t) => !t.done).sort(compareTasks).slice(0, LIMIT)
  const open = tasks.filter((t) => !t.done).length

  return (
    <Card aria-label="Tasks">
      <div className="mb-2 flex min-h-8 items-center gap-2">
        <h3 className="text-[15px] font-semibold tracking-[-0.01em]">Tasks</h3>
        <span className="text-[13px] text-muted tabular-nums">{open} open</span>
        <span className="flex-1" />
        <Button size="sm" variant="text" className="-mr-3" onClick={() => navigate('assignments')}>
          {open > LIMIT ? 'See all' : 'Open tasks'}
        </Button>
      </div>
      {shown.length > 0 ? (
        <ul className="@container -mx-3">
          {shown.map((t) => {
            const task = real.get(t.id) ?? t
            return <TaskRow key={t.id} task={task} now={now} course={courses.get(t.courseId ?? '')} fresh={settled} leaving={leaving(t.id)} onToggle={() => toggle(task)} />
          })}
        </ul>
      ) : (
        <p className="py-1 text-[15px] text-muted motion-safe:animate-[fade-in_.4s_var(--ease-apple)]">All clear</p>
      )}
      <TaskComposer className="-mx-3 -mb-2" />
    </Card>
  )
}
