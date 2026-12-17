import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { Course, Task } from '@/types'
import { CheckButton } from '@/components/ui/CheckButton'
import { IconButton } from '@/components/ui/Button'
import { cn } from '@/lib/cn'
import { dueLabel, dueShort, DUE_TONE_CLASS as TONE } from '@/features/assignments/urgency'
import { deleteTask } from '@/store/actions'
import { useTaskStore } from '@/store/scoped'
import { useUiStore } from '@/store/useUiStore'

interface TaskRowProps {
  task: Task
  now: Date
  course?: Course
  /** The full list view adds a meta line and a delete button. */
  full?: boolean
  /** Whether the full view has its delete button. Opening the task can always delete it. */
  removable?: boolean
  /** Instead of marking it done on the spot. */
  onToggle?: () => void
  /** Folding away, on its way to another group. */
  leaving?: boolean
  /** It has just arrived in a list that was already there, so it unfolds into place. */
  fresh?: boolean
}

/**
 * One task. The whole row opens it. Lay it out inside a list marked `@container`: it puts the
 * course on a second line when the list is narrow, whatever the window size.
 */
export function TaskRow({ task, now, course, full = false, removable = full, onToggle, leaving = false, fresh = false }: TaskRowProps) {
  const toggle = useTaskStore((s) => s.toggleTask)
  const openDialog = useUiStore((s) => s.openDialog)
  const flash = useUiStore((s) => s.flashTaskId === task.id)
  // Only how it came in matters, not what the list is doing later.
  const [arrived] = useState(fresh)
  const due = dueLabel(task, now)
  // Plain work says nothing about itself. Only what sets a task apart is worth a second line.
  const meta = full
    ? [
        task.category === 'exam' ? 'Exam' : null,
        !task.done && task.progress === 'started' ? 'In progress' : null,
        task.weight ? `${task.weight}% of grade` : null,
        task.source === 'ics' ? 'From Canvas' : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : ''

  return (
    <li data-task-id={task.id} data-leaving={leaving || undefined} data-fresh={arrived || undefined} className="row">
      <div
        className={cn(
          'group relative grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3.5 rounded-2xl px-3 transition-colors duration-150 hover:bg-fill/60 has-[[data-open]:active]:bg-fill',
          // Fixed columns, so courses and dates line up from one group to the next.
          full ? 'py-2.5' : 'py-3',
          full && removable ? '@2xl:grid-cols-[auto_minmax(0,1fr)_7.5rem_9.5rem]' : full ? '' : '@lg:grid-cols-[auto_minmax(0,1fr)_auto_minmax(5.5rem,auto)]',
          flash && 'animate-[flash_1.6s_ease-out]',
        )}
      >
        <span className="relative z-1 col-start-1 row-start-1 grid">
          <CheckButton checked={task.done} onChange={onToggle ?? (() => toggle(task.id))} label={`${task.done ? 'Mark not done' : 'Mark done'}: ${task.title}`} />
        </span>
        <button
          type="button"
          data-open=""
          onClick={() => openDialog({ type: 'task', id: task.id })}
          className="col-start-2 row-start-1 min-w-0 cursor-pointer text-left text-[15px] leading-snug font-medium outline-none after:absolute after:inset-0 after:rounded-2xl focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent"
        >
          <span className={cn('block', full ? 'break-words' : 'truncate')}>
            <span className={cn('strike', task.done && 'text-faint')} data-done={task.done || undefined}>
              {task.title}
            </span>
          </span>
          {meta ? <span className="mt-0.5 block text-[13px] font-normal text-muted">{meta}</span> : null}
        </button>
        {/* Every cell has a fixed place, so grid auto-placement can never reorder them. */}
        {course ? (
          <span className={cn('col-start-2 row-start-2 mt-0.5 inline-flex items-center gap-2 justify-self-start text-[13px] whitespace-nowrap text-muted', full ? '@2xl:col-start-3 @2xl:row-start-1 @2xl:mt-0' : '@lg:col-start-3 @lg:row-start-1 @lg:mt-0 @lg:justify-self-end')}>
            <i className="size-2 shrink-0 rounded-full" style={{ background: course.color }} aria-hidden="true" />
            {course.code}
          </span>
        ) : null}
        <span className={cn('col-start-3 row-start-1 text-right text-[13px] whitespace-nowrap tabular-nums', full ? removable && 'transition-transform duration-200 ease-(--ease-apple) @2xl:col-start-4 @2xl:group-hover:-translate-x-10 @2xl:group-has-[[data-trash]:focus-visible]:-translate-x-10' : '@lg:col-start-4', TONE[due.tone])}>
          {task.done ? null : dueShort(due.text)}
        </span>
        {full && removable ? (
          <IconButton
            label={`Delete ${task.title}`}
            data-trash=""
            onClick={() => deleteTask(task.id)}
            // The date makes room for it when the row is pointed at. A touch screen opens the task to delete it.
            className="z-1 col-start-4 row-start-1 -mr-1 justify-self-end opacity-0 transition-[opacity,background-color,color,transform] group-hover:opacity-100 focus-visible:opacity-100 @max-2xl:hidden [@media(hover:none)]:hidden"
          >
            <Trash2 className="size-4" aria-hidden="true" />
          </IconButton>
        ) : null}
      </div>
    </li>
  )
}
