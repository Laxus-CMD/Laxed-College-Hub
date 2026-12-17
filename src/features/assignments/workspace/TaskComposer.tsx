import { useRef, useState, type FormEvent } from 'react'
import { Plus } from 'lucide-react'
import type { Task } from '@/types'
import { Button } from '@/components/ui/Button'
import { DateField } from '@/components/ui/DateField'
import { Picker } from '@/components/ui/Menu'
import { cn } from '@/lib/cn'
import { useScheduleStore, useTaskStore } from '@/store/scoped'

type Draft = Omit<Task, 'id' | 'done' | 'source'>

/**
 * Add a task where you are: type a title and press Enter. The course and the due date come up once there is something
 * to put them on; the course starts as the one being shown. `defaults` lets a mode say what a task added there starts as.
 */
export function TaskComposer({ courseId = '', defaults, className }: { courseId?: string; defaults?: Partial<Draft>; className?: string }) {
  const addTask = useTaskStore((s) => s.addTask)
  const courses = useScheduleStore((s) => s.courses)
  const [title, setTitle] = useState('')
  // Null follows the course being shown. An empty string is "No course", picked on purpose.
  const [picked, setPicked] = useState<string | null>(null)
  const [due, setDue] = useState('')
  const input = useRef<HTMLInputElement>(null)

  // Showing another course starts the next task there, not in a course picked for the last one.
  const [shownFor, setShownFor] = useState(courseId)
  if (shownFor !== courseId) {
    setShownFor(courseId)
    setPicked(null)
  }
  // A picked course deleted meanwhile (here or on another device) falls back to the one shown.
  const course = picked !== null && (picked === '' || courses.some((c) => c.id === picked)) ? picked : courseId
  const ready = title.trim() !== ''

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    const trimmed = title.trim()
    if (!trimmed) return
    addTask({
      kind: 'todo',
      ...defaults,
      title: trimmed,
      courseId: course || undefined,
      due: due ? `${due}T23:59` : defaults?.due,
    })
    setTitle('')
    setDue('')
    input.current?.focus()
  }

  return (
    <form onSubmit={onSubmit} aria-label="Add a task" data-live={ready || due !== '' || picked !== null || undefined} className={cn('composer group/add @container', className)}>
      <div className="flex min-h-12 flex-wrap items-center gap-x-2 px-3">
        <label className="flex h-12 min-w-52 flex-1 cursor-text items-center gap-3.5">
          <span
            aria-hidden="true"
            className={cn('grid size-[22px] shrink-0 place-items-center rounded-full transition-[background-color,color,transform] duration-200 ease-(--ease-spring) pointer-coarse:size-6', ready ? 'scale-100 bg-accent-fill text-on-accent' : 'text-muted group-focus-within/add:text-accent')}
          >
            <Plus className={cn('transition-[width,height] duration-200', ready ? 'size-3.5' : 'size-[18px]')} strokeWidth={ready ? 3 : 2} />
          </span>
          <input
            ref={input}
            aria-label="Task title"
            placeholder="Add a task"
            maxLength={140}
            autoComplete="off"
            enterKeyHint="done"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Escape' || (!title && !due && picked === null)) return
              setTitle('')
              setDue('')
              setPicked(null)
            }}
            className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-muted max-sm:text-base"
          />
        </label>
        <div
          className="composer-extras flex items-center gap-1.5"
          // The title keeps the focus. Safari gives it to nothing on a press, and these would be gone before the click.
          onMouseDown={(e) => {
            if (e.currentTarget.contains(e.target as Node)) e.preventDefault()
          }}
        >
          {courses.length ? (
            <Picker
              label="Course"
              value={course}
              options={[{ value: '', label: 'No course' }, ...courses.map((c) => ({ value: c.id, label: c.code, dot: c.color }))]}
              onChange={setPicked}
              className={cn('max-w-40', !course && 'text-muted')}
            />
          ) : null}
          <DateField label="Due date" value={due} onChange={setDue} placeholder="Due" />
          <Button type="submit" size="sm" variant="primary" disabled={!ready} className="pointer-coarse:h-11">
            Add
          </Button>
        </div>
      </div>
    </form>
  )
}
