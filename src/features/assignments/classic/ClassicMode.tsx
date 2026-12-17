import { useId, useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import type { Task, Urgency } from '@/types'
import { cn } from '@/lib/cn'
import { Reveal } from '@/features/grades/parts'
import { TaskRow } from '@/features/assignments/TaskRow'
import { groupByUrgency, URGENCY_LABEL, URGENCY_ORDER } from '@/features/assignments/urgency'
import { useSettled, useSettling } from '@/features/assignments/useSettling'
import { TaskComposer } from '@/features/assignments/workspace/TaskComposer'
import { useWorkspace } from '@/features/assignments/workspace/useWorkspace'
import { useUiStore } from '@/store/useUiStore'
import { readCollapsed, writeCollapsed } from './collapse'

/** Finished tasks read as a record, not as a deadline. */
const LABEL: Record<Urgency, string> = { ...URGENCY_LABEL, done: 'Completed' }

/** The checklist: every task, grouped by when it is due, most pressing first. */
export default function ClassicMode() {
  const { now, all, tasks, courseOf, courseId, courses } = useWorkspace()
  const flashId = useUiStore((s) => s.flashTaskId)
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const { place, leaving, toggle: check } = useSettling()

  const groups = groupByUrgency(place(tasks), now)
  const shown = URGENCY_ORDER.filter((u) => groups[u].length > 0)
  const open = tasks.some((t) => !t.done)
  const real = new Map(tasks.map((t) => [t.id, t]))

  // A task opened from elsewhere unfolds its group, once per opening. The workspace scrolls to
  // it. Not saved: the student's own folding is what this browser remembers.
  const [revealed, setRevealed] = useState<string | null>(null)
  if (flashId !== revealed) {
    setRevealed(flashId)
    const u = flashId ? URGENCY_ORDER.find((g) => groups[g].some((t) => t.id === flashId)) : undefined
    if (u && collapsed.includes(u)) setCollapsed(collapsed.filter((x) => x !== u))
  }

  const toggle = (u: Urgency) => {
    const next = collapsed.includes(u) ? collapsed.filter((x) => x !== u) : [...collapsed, u]
    setCollapsed(next)
    writeCollapsed(next)
  }

  const course = courses.find((c) => c.id === courseId)
  const empty = tasks.length
    ? 'Everything here is done.'
    : course
      ? `No tasks for ${course.code}.${all.length ? ' Choose All courses to see the rest.' : ''}`
      : 'No tasks yet. Add one above, or import your Canvas deadlines.'

  return (
    <div className="rounded-2xl border border-line bg-surface p-2 shadow-card sm:p-3">
      <TaskComposer courseId={courseId} />
      {open || shown.some((u) => u !== 'done') ? null : (
        <p className="px-3 py-8 text-center text-[15px] text-muted motion-safe:animate-[fade-in_.4s_var(--ease-apple)]">{empty}</p>
      )}
      {shown.map((u) => (
        <Group key={u} urgency={u} label={LABEL[u]} count={groups[u].length} folded={collapsed.includes(u)} onToggle={() => toggle(u)}>
          <Rows
            tasks={groups[u]}
            row={(t, fresh) => {
              const task = real.get(t.id) ?? t
              return <TaskRow key={t.id} task={task} now={now} course={courseOf(t)} full fresh={fresh} leaving={leaving(t.id)} onToggle={() => check(task)} />
            }}
          />
        </Group>
      ))}
    </div>
  )
}

function Rows({ tasks, row }: { tasks: Task[]; row: (task: Task, fresh: boolean) => ReactNode }) {
  const settled = useSettled()
  return <ul className="@container">{tasks.map((t) => row(t, settled))}</ul>
}

function Group({ urgency, label, count, folded, onToggle, children }: { urgency: Urgency; label: string; count: number; folded: boolean; onToggle: () => void; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-label={label} className="mt-3 first-of-type:mt-2">
      <h2>
        <button
          type="button"
          aria-expanded={!folded}
          aria-controls={folded ? undefined : id}
          onClick={onToggle}
          className={cn(
            'group/fold flex h-9 cursor-pointer items-center gap-2 rounded-xl px-3 text-[13px] font-semibold tracking-[-0.005em] text-ink transition-colors pointer-coarse:h-11',
            urgency === 'overdue' && 'text-bad',
            urgency === 'today' && 'text-warn',
            urgency === 'done' && 'text-muted hover:text-ink',
          )}
        >
          {label}
          <span className="font-normal text-muted tabular-nums">{count}</span>
          <ChevronRight
            className={cn(
              'size-3.5 text-faint transition-[transform,opacity] duration-300 ease-(--ease-apple)',
              // An open group only shows the way to fold it when pointed at.
              !folded && 'rotate-90 opacity-0 group-hover/fold:opacity-100 group-focus-visible/fold:opacity-100 [@media(hover:none)]:opacity-100',
            )}
            aria-hidden="true"
          />
        </button>
      </h2>
      <Reveal id={id} open={!folded}>
        {children}
      </Reveal>
    </section>
  )
}
