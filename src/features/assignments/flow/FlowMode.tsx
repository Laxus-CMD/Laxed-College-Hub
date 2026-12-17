import { memo, useMemo, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
} from '@dnd-kit/core'
import { Check, Play, RotateCcw, Undo2 } from 'lucide-react'
import type { Course, Task } from '@/types'
import { cn } from '@/lib/cn'
import { morph } from '@/lib/morph'
import { IconButton } from '@/components/ui/Button'
import { compareTasks, DUE_TONE_CLASS, dueLabel, dueShort } from '@/features/assignments/urgency'
import { STAGES, stageLabel, stageOf, type Stage } from '@/lib/stage'
import { TaskComposer } from '@/features/assignments/workspace/TaskComposer'
import { useWorkspace } from '@/features/assignments/workspace/useWorkspace'
import { moveTaskToStage } from '@/store/actions'
import { useTaskStore } from '@/store/scoped'
import { useUiStore } from '@/store/useUiStore'

/** Completed work grows without end; the board shows the most recent until asked. */
const COMPLETED_SHOWN = 12
/** Not started can hold the whole term; the most pressing come first. */
const WAITING_SHOWN = 40
const LIMIT: Partial<Record<Stage, number>> = { 'not-started': WAITING_SHOWN, completed: COMPLETED_SHOWN }

const isStage = (v: unknown): v is Stage => STAGES.some((s) => s.id === v)

/** Latest due first, with undated work after everything dated. */
const byRecentDue = (a: Task, b: Task) => (!a.due !== !b.due ? (a.due ? -1 : 1) : compareTasks(b, a))

/** Buckets and orders the board. Depends only on the tasks, not the clock, so a minute tick reuses it. */
function bucket(tasks: Task[]): Record<Stage, Task[]> {
  const columns: Record<Stage, Task[]> = { 'not-started': [], 'in-progress': [], completed: [] }
  for (const t of tasks) columns[stageOf(t)].push(t)
  columns['not-started'].sort(compareTasks)
  columns['in-progress'].sort(compareTasks)
  columns.completed.sort(byRecentDue)
  return columns
}

/**
 * Moves a task and keeps the keyboard where it was: on the same card, now in its new column.
 * The card is a new element there, so focus follows it after the board has re-rendered.
 */
function moveAndFollow(taskId: string, stage: Stage) {
  const face = () => document.querySelector(`[data-task-id="${CSS.escape(taskId)}"] > [data-face]`)
  // The card travels to its new column instead of vanishing from one and appearing in the other.
  morph([['card', face()]], () => flushSync(() => move(taskId, stage)), () => [['card', face()]])
}
function move(taskId: string, stage: Stage) {
  moveTaskToStage(taskId, stage)
  // A task can land past a column's cap (Completed, Not started); showing it the way search does reveals it.
  if (stage !== 'in-progress') useUiStore.getState().flashTask(taskId)
  requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-task-id="${CSS.escape(taskId)}"] [data-card-title]`)?.focus({ preventScroll: true }))
}
const titleOf = (id: unknown) => useTaskStore.getState().tasks.find((t) => t.id === id)?.title ?? 'Task'

const announcements: Announcements = {
  onDragStart: ({ active }) => `Picked up ${titleOf(active.id)}.`,
  onDragOver: ({ active, over }) => (over && isStage(over.id) ? `${titleOf(active.id)} is over ${stageLabel(over.id)}.` : `${titleOf(active.id)} is not over a column.`),
  onDragEnd: ({ active, over }) => (over && isStage(over.id) ? `${titleOf(active.id)} was moved to ${stageLabel(over.id)}.` : `${titleOf(active.id)} was not moved.`),
  onDragCancel: ({ active }) => `Moving ${titleOf(active.id)} was cancelled.`,
}

/**
 * Work that takes more than one sitting: start it, keep it in view while it is in progress, and
 * finish it. Drag a card between columns, or use its buttons, which also work from the keyboard.
 */
export default function FlowMode() {
  const { now: tick, tasks, courseOf, courseId } = useWorkspace()
  // The cards only need the minute.
  const minute = Math.floor(tick.getTime() / 60_000)
  const now = useMemo(() => new Date(minute * 60_000), [minute])
  const flashId = useUiStore((s) => s.flashTaskId)
  const [expanded, setExpanded] = useState<Stage[]>([])
  const expand = (s: Stage) => setExpanded((e) => (e.includes(s) ? e : [...e, s]))
  const [dragging, setDragging] = useState<string | null>(null)
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 6 } }),
  )

  const columns = useMemo(() => bucket(tasks), [tasks])

  // A completed task opened from elsewhere is shown even if it is past the first few.
  const [revealed, setRevealed] = useState<string | null>(null)
  if (flashId !== revealed) {
    setRevealed(flashId)
    for (const s of STAGES) {
      const cap = LIMIT[s.id]
      if (cap !== undefined && columns[s.id].findIndex((t) => t.id === flashId) >= cap && !expanded.includes(s.id)) setExpanded([...expanded, s.id])
    }
  }

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragging(null)
    if (over && isStage(over.id)) moveTaskToStage(String(active.id), over.id)
  }
  const draggingTask = dragging ? tasks.find((t) => t.id === dragging) : undefined

  return (
    <div>
      <div className="rounded-2xl border border-line bg-surface p-1.5 shadow-card">
        <TaskComposer courseId={courseId} />
      </div>
      <DndContext
        sensors={sensors}
        onDragStart={({ active }) => setDragging(String(active.id))}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragging(null)}
        accessibility={{ announcements }}
      >
        <p className="sr-only">Drag a task to another column, or use the Start, Complete and Reopen buttons on each task.</p>
        <div className="mt-5 grid items-start gap-4 md:grid-cols-3 md:items-stretch lg:gap-5">
          {STAGES.map(({ id, label }) => {
            const cap = LIMIT[id]
            const list = cap !== undefined && !expanded.includes(id) ? columns[id].slice(0, cap) : columns[id]
            const hidden = columns[id].length - list.length
            return (
              <Column key={id} stage={id} label={label} count={columns[id].length}>
                {list.map((t) => (
                  <Card key={t.id} task={t} now={now} course={courseOf(t)} dragging={dragging === t.id} />
                ))}
                {hidden > 0 ? (
                  <li>
                    <button
                      type="button"
                      onClick={() => expand(id)}
                      className="h-9 w-full cursor-pointer rounded-xl text-[13px] font-medium text-muted transition-colors hover:bg-fill hover:text-ink pointer-coarse:h-11"
                    >
                      Show {hidden} more
                    </button>
                  </li>
                ) : null}
              </Column>
            )
          })}
        </div>
        {/* Portalled: an @container ancestor would otherwise become the containing block for the fixed overlay and offset it from the pointer. */}
        {createPortal(
          <DragOverlay dropAnimation={window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? null : DROP}>{draggingTask ? <CardBody task={draggingTask} now={now} course={courseOf(draggingTask)} lifted /> : null}</DragOverlay>,
          document.body,
        )}
      </DndContext>
    </div>
  )
}

/** Let go, a card glides the rest of the way to its place. */
const DROP = { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }

const EMPTY: Record<Stage, string> = {
  'not-started': 'Nothing waiting',
  'in-progress': 'Drop what you are working on here',
  completed: 'Nothing finished yet',
}

function Column({ stage, label, count, children }: { stage: Stage; label: string; count: number; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: stage })
  return (
    <section aria-label={label} ref={setNodeRef} className={cn('min-w-0 rounded-2xl p-2 transition-[background-color,box-shadow] duration-200', isOver ? 'bg-accent/8 shadow-[inset_0_0_0_1.5px_var(--color-accent-fill)]' : 'bg-fill/60')}>
      <h2 className="flex h-9 items-center gap-2 px-2 text-[13px] font-semibold tracking-[-0.005em]">
        {label}
        <span className="font-normal text-muted tabular-nums">{count}</span>
      </h2>
      <ul className="flex min-h-20 flex-col gap-2">
        {children}
        {count === 0 ? <li className="grid min-h-20 place-items-center px-4 text-center text-[13px] text-muted">{EMPTY[stage]}</li> : null}
      </ul>
    </section>
  )
}

const Card = memo(function Card({ task, now, course, dragging }: { task: Task; now: Date; course?: Course; dragging: boolean }) {
  const { setNodeRef, listeners } = useDraggable({ id: task.id })
  const flash = useUiStore((s) => s.flashTaskId === task.id)
  return (
    <li ref={setNodeRef} {...listeners} data-task-id={task.id} className={cn('touch-manipulation rounded-xl', dragging && 'opacity-35', flash && 'animate-[flash_1.6s_ease-out]')}>
      <CardBody task={task} now={now} course={course} />
    </li>
  )
})

/** The card's face, shared by the board and the copy that follows the pointer while dragging. */
function CardBody({ task, now, course, lifted = false }: { task: Task; now: Date; course?: Course; lifted?: boolean }) {
  const openDialog = useUiStore((s) => s.openDialog)
  const stage = stageOf(task)
  const due = dueLabel(task, now)
  const meta = [task.category === 'exam' ? 'Exam' : null, task.weight ? `${task.weight}%` : null].filter(Boolean).join(' · ')
  return (
    <div
      data-face=""
      className={cn(
        'group relative cursor-grab rounded-xl border border-line bg-surface p-3.5 shadow-card transition-[border-color,box-shadow,transform] duration-200 ease-(--ease-apple) active:cursor-grabbing',
        lifted ? 'flow-lifted cursor-grabbing shadow-pop' : 'hover:-translate-y-px hover:border-line-strong hover:shadow-thumb',
      )}
    >
      <button
        type="button"
        data-card-title
        onClick={() => openDialog({ type: 'task', id: task.id })}
        className={cn(
          'block w-full cursor-pointer text-left text-[15px] leading-snug font-medium break-words text-ink outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-accent',
        )}
      >
        <span className={cn('strike', stage === 'completed' && 'text-faint')} data-done={stage === 'completed' || undefined}>
          {task.title}
        </span>
      </button>
      <div className="mt-2 flex min-h-8 items-center gap-x-3 text-[13px]">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0.5">
          {course ? (
            <span className="inline-flex items-center gap-2 whitespace-nowrap text-muted">
              <i className="size-2 shrink-0 rounded-full" style={{ background: course.color }} aria-hidden="true" />
              {course.code}
            </span>
          ) : null}
          {stage !== 'completed' ? <span className={cn('whitespace-nowrap tabular-nums', DUE_TONE_CLASS[due.tone])}>{dueShort(due.text)}</span> : null}
          {meta ? <span className="whitespace-nowrap text-muted">{meta}</span> : null}
        </div>
        {lifted ? null : <Actions task={task} stage={stage} />}
      </div>
    </div>
  )
}

/** Contextual moves: quiet until the card is hovered or focused, always reachable by keyboard. */
function Actions({ task, stage }: { task: Task; stage: Stage }) {
  const move = (to: Stage) => moveAndFollow(task.id, to)
  // Quiet until hovered; always full strength where there is no hover (touch screens).
  const quiet = 'opacity-0 transition-[opacity,background-color,color,transform] group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100'
  return (
    // Pressing a button never starts a drag.
    <span className="relative z-1 -mr-1.5 flex shrink-0 items-center gap-0.5" onMouseDown={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()}>
      {stage === 'not-started' ? (
        <IconButton label={`Start ${task.title}`} onClick={() => move('in-progress')} className={quiet}>
          <Play className="size-4" aria-hidden="true" />
        </IconButton>
      ) : null}
      {stage === 'in-progress' ? (
        <>
          <IconButton label={`Move ${task.title} back to Not started`} onClick={() => move('not-started')} className={quiet}>
            <Undo2 className="size-4" aria-hidden="true" />
          </IconButton>
          <IconButton label={`Complete ${task.title}`} onClick={() => move('completed')} className={quiet}>
            <Check className="size-4" aria-hidden="true" />
          </IconButton>
        </>
      ) : null}
      {stage === 'completed' ? (
        <IconButton label={`Reopen ${task.title}`} onClick={() => move(task.progress === 'started' ? 'in-progress' : 'not-started')} className={quiet}>
          <RotateCcw className="size-4" aria-hidden="true" />
        </IconButton>
      ) : null}
    </span>
  )
}
