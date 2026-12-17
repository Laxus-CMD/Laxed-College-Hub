import { CalendarClock, NotebookPen, Play } from 'lucide-react'
import { focus } from '@/terms/focus'
import Planner from '@/terms/Planner'
import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { DateField } from '@/components/ui/DateField'
import { Choice, ChoiceGroup, Input, Label, Named, PICKER_FIELD } from '@/components/ui/Field'
import { Picker } from '@/components/ui/Menu'
import { TimeField } from '@/components/ui/TimeField'
import { Dialog } from '@/components/ui/Dialog'
import { ESTIMATES, estimateLabel } from '@/features/assignments/estimate'
import { fieldsOf, TASK_TYPES, typeOf, type TaskType } from '@/features/assignments/taskType'
import { useCanStore } from '@/sync/useSyncStore'
import { deleteTask } from '@/store/actions'
import { CLASSIC_NOTES } from '@/lib/flags'
import { openNote } from '@/lib/route'
import { useNoteStore, useScheduleStore, useTaskStore } from '@/store/scoped'
import { useUiStore } from '@/store/useUiStore'

/** Splits a stored due value into the date and time inputs. 23:59 means "no time". */
function splitDue(due?: string): { date: string; time: string } {
  if (!due) return { date: '', time: '' }
  const [date = '', time = ''] = due.split('T')
  return { date, time: time === '23:59' ? '' : time.slice(0, 5) }
}

export function TaskDialog({ id, courseId }: { id?: string; courseId?: string }) {
  const [planning, plan] = useState(false)
  const enabled = useCanStore('syllabus')
  const close = useUiStore((s) => s.closeDialog)
  const courses = useScheduleStore((s) => s.courses)
  const existing = useTaskStore((s) => s.tasks.find((t) => t.id === id))
  const canLink = useCanStore('noteDetails') && !CLASSIC_NOTES
  const { notes: allNotes, addNote } = useNoteStore()
  const notes = existing && canLink ? allNotes.filter((n) => n.taskId === existing.id) : []
  const addTask = useTaskStore((s) => s.addTask)
  const updateTask = useTaskStore((s) => s.updateTask)

  const initialDue = splitDue(existing?.due)
  const [title, setTitle] = useState(existing?.title ?? '')
  const [type, setType] = useState<TaskType>(existing ? typeOf(existing) : 'assignment')
  const kind = fieldsOf(type).kind
  const [course, setCourse] = useState(existing?.courseId ?? courseId ?? '')
  const [date, setDate] = useState(initialDue.date)
  const [time, setTime] = useState(initialDue.time)
  const [weight, setWeight] = useState(existing?.weight?.toString() ?? '')
  // Shown only where it can be kept: a guest, or an account whose API stores estimates.
  const canEstimate = useCanStore('estimate')
  const [estimate, setEstimate] = useState(existing?.estimate?.toString() ?? '')

  const save = (): boolean => {
    const trimmed = title.trim()
    if (!trimmed) return false
    const parsedWeight = weight === '' ? undefined : Math.max(0, Math.min(100, Number(weight)))
    const data = {
      ...fieldsOf(type),
      title: trimmed,
      courseId: course || undefined,
      due: date ? `${date}T${time || '23:59'}` : undefined,
      weight: kind === 'assignment' && Number.isFinite(parsedWeight) ? parsedWeight : undefined,
      // Left out entirely when it cannot be kept, so a saved estimate is never touched.
      ...(canEstimate ? { estimate: estimate ? Number(estimate) : null } : {}),
    }
    if (existing) updateTask(existing.id, data)
    else addTask(data)
    return true
  }
  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (save()) close()
  }
  /** Leaving for a note keeps what was changed here. */
  const toNote = (noteId?: string) => {
    if (!existing || !save()) return
    close()
    openNote(noteId ?? addNote({ title: title.trim(), courseId: course || undefined, taskId: existing.id }))
  }

  if (planning && existing)
    return (
      <Dialog title="Study checklist" onClose={close}>
        <div className="term-tools">
          <Planner close={close} initial={existing.study?.parent ?? existing.id} />
        </div>
      </Dialog>
    )
  return (
    <Dialog title={existing ? 'Edit task' : 'New task'} onClose={close}>
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <Label label="Task">
          <Input
            data-autofocus
            required
            maxLength={140}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="What needs doing?"
          />
        </Label>
        <ChoiceGroup legend="Type">
          {TASK_TYPES.map((t) => (
            <Choice key={t.id} type="radio" name="kind" value={t.id} checked={type === t.id} onChange={() => setType(t.id)}>
              {t.label}
            </Choice>
          ))}
        </ChoiceGroup>
        <div className="grid gap-3 sm:grid-cols-2">
          <Named label="Course">
            <Picker
              label="Course"
              value={course}
              options={[{ value: '', label: 'No course' }, ...courses.map((c) => ({ value: c.id, label: c.name ? `${c.code}: ${c.name}` : c.code, dot: c.color }))]}
              onChange={setCourse}
              className={PICKER_FIELD}
            />
          </Named>
          <Named label="Due date">
            <DateField label="Due date" value={date} onChange={setDate} className={PICKER_FIELD} />
          </Named>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Named label="Due time (optional)">
            <TimeField label="Due time" value={time} onChange={setTime} disabled={!date} />
          </Named>
          {canEstimate ? (
            <Named label="Time needed (optional)">
              <Picker
                label="Time needed"
                value={estimate}
                options={[
                  { value: '', label: 'Not set' },
                  // A value saved elsewhere that is not in the list still shows as itself.
                  ...(estimate && !ESTIMATES.some((m) => String(m) === estimate) ? [{ value: estimate, label: estimateLabel(Number(estimate)) }] : []),
                  ...ESTIMATES.map((m) => ({ value: String(m), label: estimateLabel(m) })),
                ]}
                onChange={setEstimate}
                className={PICKER_FIELD}
              />
            </Named>
          ) : null}
          {kind === 'assignment' ? (
            <Label label="Worth, percent of grade">
              <Input
                type="number"
                min={0}
                max={100}
                step="any"
                placeholder="10"
                value={weight}
                onChange={(e) => setWeight(e.target.value)}
              />
            </Label>
          ) : null}
        </div>
        {enabled && existing && !existing.done && (
          <div className="flex flex-wrap gap-2">
            <Button variant="tinted" type="button" onClick={() => plan(true)}>
              <CalendarClock size={16} />
              {existing.study?.parent ? 'Open study material' : 'Make a study plan'}
            </Button>
            {existing.study?.parent && (
              <Button
                type="button"
                onClick={() => {
                  close()
                  focus(existing.title)
                }}
              >
                <Play size={16} />
                Focus Space
              </Button>
            )}
          </div>
        )}
        {existing && canLink ? (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Notes for this task">
            {notes.map((n) => (
              <Button key={n.id} type="button" onClick={() => toNote(n.id)}>
                <NotebookPen size={16} />
                <span className="max-w-48 truncate">{n.title.trim() || 'New note'}</span>
              </Button>
            ))}
            {notes.length ? null : (
              <Button type="button" onClick={() => toNote()}>
                <NotebookPen size={16} />
                Start a note
              </Button>
            )}
          </div>
        ) : null}
        <div className="mt-1 flex flex-wrap items-center gap-2.5">
          {existing ? (
            <Button
              variant="danger"
              onClick={() => {
                close()
                deleteTask(existing.id)
              }}
            >
              Delete
            </Button>
          ) : null}
          <span className="flex-1" />
          <Button onClick={close}>Cancel</Button>
          <Button type="submit" variant="primary">
            {existing ? 'Save task' : 'Add task'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
