import { owner } from './terms'
import { pruneSources, sourceOwner } from '@/terms/sources'
import {MAX_NOTE_CHARS,readStores,writeStores} from '@/sync/doc'
import {withoutUntouchedSample} from '@/sync/deviceData'
import { fieldsForStage, stageLabel, stageOf, type Stage } from '@/lib/stage'
import { makeDemoData } from '@/data/demo'
import type { GradeComponent } from '@/types'
import { useGradeStore } from '@/store/useGradeStore'
import { useNoteStore } from '@/store/useNoteStore'
import { useScheduleStore } from '@/store/useScheduleStore'
import { useSettingsStore } from '@/store/useSettingsStore'
import { useTaskStore } from '@/store/useTaskStore'
import { useUiStore } from '@/store/useUiStore'
import { canStore, useSyncStore } from '@/sync/useSyncStore'

/** Everything the app saves, captured so a delete can be undone. */
export interface Snapshot {
  schedule: Pick<ReturnType<typeof useScheduleStore.getState>, 'courses' | 'sessions'>
  tasks: ReturnType<typeof useTaskStore.getState>['tasks']
  notes: ReturnType<typeof useNoteStore.getState>['notes']
  grades: Pick<
    ReturnType<typeof useGradeStore.getState>,
    'components' | 'scale' | 'overrides' | 'targets' | 'prior'
  >
  settings: Pick<ReturnType<typeof useSettingsStore.getState>, 'isDemo' | 'bannerDismissed'>
}

export function takeSnapshot(): Snapshot {
  const sc = useScheduleStore.getState()
  const gr = useGradeStore.getState()
  const se = useSettingsStore.getState()
  return {
    schedule: { courses: sc.courses, sessions: sc.sessions },
    tasks: useTaskStore.getState().tasks,
    notes: useNoteStore.getState().notes,
    grades: {
      components: gr.components,
      scale: gr.scale,
      overrides: gr.overrides,
      targets: gr.targets,
      prior: gr.prior,
    },
    settings: { isDemo: se.isDemo, bannerDismissed: se.bannerDismissed },
  }
}

export function restoreSnapshot(snap: Snapshot): void {
  useScheduleStore.setState(snap.schedule)
  useTaskStore.setState({ tasks: snap.tasks })
  useNoteStore.setState({ notes: snap.notes })
  useGradeStore.setState(snap.grades)
  useSettingsStore.setState(snap.settings)
}

/** Shows a toast with an Undo button that puts everything back as it was. */
export function toastWithUndo(message: string, before: Snapshot): void {
  const account = sourceOwner()
  const courses = before.schedule.courses
  const undo = () => restoreSnapshot(before)
  useUiStore.getState().showToast({ message, undo })
  if (!courses.some((c) => c.syllabus) || courses === useScheduleStore.getState().courses) return
  // The local PDF of a deleted course goes once Undo is no longer on offer.
  const stop = useUiStore.subscribe(({ toast }) => {
    if (toast?.undo === undo) return
    stop()
    if (account !== sourceOwner()) return
    void pruneSources(account, courses, useScheduleStore.getState().courses).catch(() =>
      useUiStore.getState().showToast({ message: 'Could not remove the local PDF.' }),
    )
  })
}

/** A grade component that was just removed, with where it was, so Undo can put it back exactly. */
export interface RemovedComponent {
  component: GradeComponent
  index: number
}

/** Removes one grade component and hands back everything needed to undo it. */
export function deleteComponent(id: string): RemovedComponent | null {
  const { components } = useGradeStore.getState()
  const index = components.findIndex((c) => c.id === id)
  const component = components[index]
  if (!component) return null
  useGradeStore.getState().removeComponent(id)
  return { component, index }
}

/** Puts a removed component back in its place, with its score, total and weight, without touching anything edited since. */
export function restoreComponent({ component, index }: RemovedComponent): void {
  useGradeStore.setState((s) => {
    if (s.components.some((c) => c.id === component.id)) return s
    const next = [...s.components]
    next.splice(Math.min(index, next.length), 0, component)
    return { components: next }
  })
}

export function deleteCourse(courseId: string): void {
  const before = takeSnapshot()
  useScheduleStore.getState().removeCourse(courseId)
  useTaskStore.getState().unlinkCourse(courseId)
  useNoteStore.getState().unlinkCourse(courseId)
  useGradeStore.getState().removeCourse(courseId)
  const ui = useUiStore.getState()
  if (ui.taskCourse === courseId) ui.setTaskCourse('')
  toastWithUndo('Course deleted.', before)
}

export function deleteSession(sessionId: string): void {
  const before = takeSnapshot()
  useScheduleStore.getState().removeSession(sessionId)
  useNoteStore.getState().unlinkSession(sessionId)
  const ui = useUiStore.getState()
  if (ui.drawerSessionId === sessionId) ui.closeDrawer()
  toastWithUndo('Class deleted.', before)
}

/**
 * Ends the term on `lastDay` ("YYYY-MM-DD"): every class meeting then stops after it, and keeps
 * its past meetings on the calendar. Classes of a later term are left alone. Returns how many ended.
 */
export function endTerm(lastDay: string): number {
  const { sessions, courses, updateSession } = useScheduleStore.getState()
  const term = owner()
  const ids = new Set(courses.filter(c => (c.termId ?? 'first') === term).map(c => c.id))
  const running = sessions.filter((s) => ids.has(s.courseId) && (!s.endsOn || s.endsOn > lastDay) && (!s.startsOn || s.startsOn <= lastDay))
  const was = new Map(running.map((s) => [s.id, s.endsOn ?? null]))
  for (const s of running) updateSession(s.id, { endsOn: lastDay })
  if (running.length > 0) {
    useUiStore.getState().showToast({
      message: `Class dates updated. ${running.length === 1 ? 'Its class stays' : 'Its classes stay'} on the calendar for the weeks ${running.length === 1 ? 'it' : 'they'} met.`,
      // Puts back only the end dates this changed, on classes that still exist; anything edited since stays.
      undo: () => {
        const { sessions: now, updateSession: update } = useScheduleStore.getState()
        for (const s of now) if (was.has(s.id) && s.endsOn === lastDay) update(s.id, { endsOn: was.get(s.id) })
      },
    })
  }
  return running.length
}

/**
 * Moves a task to a new due date or time, as a drag on the calendar does. Undo puts back only
 * that task's previous due value, so anything done in between (another task finished, a note
 * written) stays as it is. If the task was deleted or moved again meanwhile, Undo leaves it.
 */
export function rescheduleTask(taskId: string, due: string, message: string): void {
  const { tasks, updateTask } = useTaskStore.getState()
  const task = tasks.find((t) => t.id === taskId)
  if (!task || task.due === due) return
  const previous = task.due
  updateTask(taskId, { due })
  useUiStore.getState().showToast({
    message,
    undo: () => {
      const now = useTaskStore.getState().tasks.find((t) => t.id === taskId)
      if (now && now.due === due) useTaskStore.getState().updateTask(taskId, { due: previous })
    },
  })
}

/** Moves a task to another Flow stage, with Undo. Nothing happens if it is already there. */
export function moveTaskToStage(taskId: string, stage: Stage): void {
  const { tasks, updateTask } = useTaskStore.getState()
  const task = tasks.find((t) => t.id === taskId)
  if (!task || stageOf(task) === stage) return
  const before = { done: task.done, progress: task.progress ?? null }
  updateTask(taskId, fieldsForStage(stage))
  useUiStore.getState().showToast({
    message: `Moved to ${stageLabel(stage)}.`,
    undo: () => {
      // Only if nothing else has moved it since.
      const now = useTaskStore.getState().tasks.find((t) => t.id === taskId)
      if (now && stageOf(now) === stage) useTaskStore.getState().updateTask(taskId, before)
    },
  })
}

export function deleteTask(taskId: string): void {
  const before = takeSnapshot()
  useTaskStore.getState().removeTask(taskId)
  toastWithUndo('Task deleted.', before)
}

export function deleteNote(noteId: string): void {
  const before = takeSnapshot()
  useNoteStore.getState().removeNote(noteId)
  const ui = useUiStore.getState()
  if (ui.selectedNoteId === noteId) ui.selectNote(null)
  toastWithUndo('Note deleted.', before)
}

/** Days a note or notebook stays in Trash. */
export const TRASH_DAYS = 30

/**
 * Into Trash, with Undo. An account whose server cannot remember Trash yet would bring the note back on
 * the next load, so there it is deleted as before, also with Undo.
 */
export function trashNote(noteId: string): void {
  if (!canStore(useSyncStore.getState(), 'noteDetails')) return deleteNote(noteId)
  const { updateNote } = useNoteStore.getState()
  updateNote(noteId, { deletedAt: new Date().toISOString() })
  const ui = useUiStore.getState()
  if (ui.selectedNoteId === noteId) ui.selectNote(null)
  ui.showToast({ message: 'Moved to Trash.', undo: () => useNoteStore.getState().updateNote(noteId, { deletedAt: null }) })
}

/**
 * Files a note under another course. Its class belongs to the old course, and so does its task unless the task
 * is in the new one. Says so, with an Undo, when asked to or when something had to go.
 */
export function moveNote(noteId: string, courseId: string | undefined, say = false): void {
  const note = useNoteStore.getState().notes.find((n) => n.id === noteId)
  if (!note || note.courseId === courseId) return
  const keepsTask = !note.taskId || useTaskStore.getState().tasks.find((t) => t.id === note.taskId)?.courseId === courseId
  const before = { courseId: note.courseId, sessionId: note.sessionId, sessionDate: note.sessionDate, ...(keepsTask ? {} : { taskId: note.taskId }) }
  useNoteStore.getState().updateNote(noteId, { courseId, sessionId: undefined, sessionDate: undefined, ...(keepsTask ? {} : { taskId: null }) })
  if (!say && !note.sessionId && keepsTask) return
  const code = useScheduleStore.getState().courses.find((c) => c.id === courseId)?.code
  useUiStore.getState().showToast({ message: code ? `Moved to ${code}.` : 'Moved out of its course.', undo: () => useNoteStore.getState().updateNote(noteId, before) })
}

export function archiveNote(noteId: string, archive: boolean): void {
  const { updateNote } = useNoteStore.getState()
  updateNote(noteId, { archivedAt: archive ? new Date().toISOString() : null })
  useUiStore.getState().showToast({
    message: archive ? 'Archived.' : 'Moved back to your notes.',
    undo: () => useNoteStore.getState().updateNote(noteId, { archivedAt: archive ? null : new Date().toISOString() }),
  })
}

/** Deletes notes that have been in Trash, and not written in, for `TRASH_DAYS`. Only once everything is saved, so an edit on the way from this device is never lost to it. */
export function emptyOldTrash(now: Date): void {
  const { accountId, phase, status } = useSyncStore.getState()
  if (accountId !== null && (phase !== 'ready' || status !== 'saved')) return
  const before = now.getTime() - TRASH_DAYS * 86_400_000
  const old = new Set(useNoteStore.getState().notes.filter((n) => n.deletedAt && Math.max(Date.parse(n.deletedAt), Date.parse(n.updatedAt) || 0) < before).map((n) => n.id))
  if (old.size) useNoteStore.setState((s) => ({ notes: s.notes.filter((n) => !old.has(n.id)) }))
}

/**
 * Points [[links]] at a note's new name. Only when the old name was this note's alone, and without
 * marking the other notes as edited: the student did not touch them.
 */
export function followRename(noteId: string, from: string, to: string): void {
  const old = from.trim()
  const next = to.trim().replace(/[[\]\n]/g, '')
  if (!old || !next || old === next) return
  const { notes } = useNoteStore.getState()
  if (notes.some((n) => n.id !== noteId && n.title.trim().toLowerCase() === old.toLowerCase())) return
  const link = new RegExp(`\\[\\[${old.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]\\]`, 'gi')
  const changed = notes.map((n) => {
    const body = n.body.replace(link, () => `[[${next}]]`)
    // A note with no room for the longer name keeps the old link, never loses its last words.
    return body === n.body || body.length > MAX_NOTE_CHARS ? n : { ...n, body }
  })
  if (changed.some((n, i) => n !== notes[i])) useNoteStore.setState({ notes: changed })
}

/** Empties every store. Name and grading scale stay. */
export function clearAllData(firstOnly=false): void {
  const before = takeSnapshot()
  if(firstOnly){
    const kept=withoutUntouchedSample(readStores(),true)
    writeStores({...kept,profile:{...kept.profile,isDemo:false,bannerDismissed:false}})
    toastWithUndo('Sample data cleared.',before)
    return
  }
  useScheduleStore.setState({ courses: [], sessions: [] })
  useTaskStore.setState({ tasks: [] })
  useNoteStore.setState({ notes: [] })
  useGradeStore.setState({ components: [], overrides: {}, targets: {}, prior: { cgpa: null, units: null } })
  useSettingsStore.getState().setDemo(false)
  const ui = useUiStore.getState()
  ui.setTaskCourse('')
  ui.selectNote(null)
  ui.closeDrawer()
  toastWithUndo('Data cleared.', before)
}

export function loadDemoData(): void {
  const before = takeSnapshot()
  const demo = makeDemoData(new Date())
  useScheduleStore.setState({ courses: demo.courses, sessions: demo.sessions })
  useTaskStore.setState({ tasks: demo.tasks })
  useNoteStore.setState({ notes: demo.notes })
  useGradeStore.setState({ components: demo.components, overrides: {}, targets: {} })
  useSettingsStore.getState().setDemo(true)
  toastWithUndo('Sample data restored.', before)
}
