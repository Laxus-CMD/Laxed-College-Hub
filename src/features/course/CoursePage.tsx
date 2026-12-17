import { BookOpen, CalendarPlus, ChevronDown, FileText, Mail, NotebookPen, Pencil, PencilLine, Plus, Presentation } from 'lucide-react'
import { useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Button, IconButton } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Menu, type MenuEntry } from '@/components/ui/Menu'
import type { PopoverAnchor } from '@/components/ui/placeNear'
import { Preview } from '@/docs/Preview'
import type { DocKind } from '@/docs/db'
import { TaskRow } from '@/features/assignments/TaskRow'
import { dueLabel, DUE_TONE_CLASS } from '@/features/assignments/urgency'
import { trim } from '@/features/grades/format'
import { scorePercent } from '@/features/grades/gradeMath'
import { Reveal, Rolling, ScoreRing } from '@/features/grades/parts'
import { useCourseGrades } from '@/features/grades/useCourseGrades'
import { currentClass, nextClass } from '@/features/hero/heroState'
import { newInk, useInk } from '@/features/notebook/ink'
import { noteTitle, shortWhen } from '@/features/notebook/model'
import { FolderGlyph } from '@/features/notebook/ShelfParts'
import { useNotebook } from '@/features/notebook/useNotebook'
import { openNoteForSession } from '@/features/notes/startNote'
import { currentSessions } from '@/features/schedule/scheduleUtils'
import { cn } from '@/lib/cn'
import { CLASSIC_NOTES } from '@/lib/flags'
import { plainPreview } from '@/lib/markdown'
import { navigate, openCourse, openDocument, openNote, useCourseId } from '@/lib/route'
import { dayDiff, describeDay, formatClock, formatRange, formatShortDate, parseLocalIso, plural, WEEK_ORDER, WEEKDAY_SHORT } from '@/lib/time'
import { useNow } from '@/lib/useNow'
import { useNoteStore, useScheduleStore as useTermSchedule, useTaskStore } from '@/store/scoped'
import { useCourseTerm } from '@/store/courseTerm'
import { initial, useTerm } from '@/store/terms'
import { useScheduleStore } from '@/store/useScheduleStore'
import { useSettingsStore } from '@/store/useSettingsStore'
import { useUiStore } from '@/store/useUiStore'
import { useCanStore } from '@/sync/useSyncStore'
import type { ClassSession, Course, Task } from '@/types'
import { planDate, planOf, workOf, type PlanRow } from './courseModel'
import '@/features/notebook/shelf.css'
import './course.css'

/** Everything about one course in one place: where it stands, what is next, and all that is filed under it. */
export default function CoursePage() {
  const id = useCourseId()
  const course = useScheduleStore((s) => s.courses.find((c) => c.id === id))
  const where = useCourseTerm(id)

  // On the way to another page.
  if (id === null || where === 'elsewhere') return null
  if (!course || where === 'missing') {
    return (
      <Card className="flex flex-col items-center gap-4 py-16 text-center">
        <h1 className="text-[22px] font-semibold tracking-[-0.02em]">This course is not here any more</h1>
        <Button variant="primary" onClick={() => navigate('overview')}>
          Go to Overview
        </Button>
      </Card>
    )
  }
  return <Portfolio key={course.id} course={course} />
}

function Portfolio({ course }: { course: Course }) {
  const now = useNow()
  const term = useTerm()
  const past = !!term.past
  const active = useSettingsStore((s) => (s.workspace ?? initial).active === term.id)
  const making = useRef(false)
  const tasks = useTaskStore((s) => s.tasks)
  const allSessions = useTermSchedule((s) => s.sessions)
  const openDialog = useUiStore((s) => s.openDialog)
  const showToast = useUiStore((s) => s.showToast)
  const standing = useCourseGrades().find((g) => g.course.id === course.id)
  const [menu, setMenu] = useState<PopoverAnchor | null>(null)

  const sessions = allSessions.filter((s) => s.courseId === course.id)
  const live = currentSessions(sessions, now)
  const work = workOf(tasks, course.id, now)
  const plan = planOf(course.syllabus, now)

  const newNote = () => openNote(useNoteStore.getState().addNote({ courseId: course.id }))
  const newBook = (kind: DocKind) => {
    if (making.current) return
    making.current = true
    newInk({ subjectId: course.id }, kind)
      .catch(() => showToast({ message: 'It could not be made on this device.' }))
      .finally(() => {
        making.current = false
      })
  }
  const newTask = () => openDialog({ type: 'task', courseId: course.id })
  const newClass = () => openDialog({ type: 'session', preset: { days: [], start: '09:00', end: '10:30', courseId: course.id } })
  const entries: MenuEntry[] = [
    { label: 'Task or exam', icon: PencilLine, onSelect: newTask },
    { label: 'Class time', icon: CalendarPlus, onSelect: newClass },
    ...(past
      ? []
      : [
          'line' as const,
          { label: 'Note', icon: FileText, onSelect: newNote },
          ...(CLASSIC_NOTES
            ? []
            : [
                { label: 'Notebook', icon: NotebookPen, onSelect: () => newBook('notebook') },
                { label: 'Whiteboard', icon: Presentation, onSelect: () => newBook('whiteboard') },
              ]),
        ]),
  ]

  return (
    <div style={{ '--c': course.color } as CSSProperties}>
      <header className="crs-cover mb-5 overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
        <div className="flex flex-wrap items-start gap-x-5 gap-y-5 p-5 sm:p-7">
          <span className="w-[84px] shrink-0 max-sm:w-16">
            <FolderGlyph color={course.color} />
          </span>
          <div className="min-w-0 flex-1 max-sm:basis-[60%]">
            <h1 className="text-[32px] leading-[1.1] font-semibold tracking-[-0.025em] break-words max-sm:text-[26px]">{course.code}</h1>
            {course.name ? <p className="mt-1 text-[17px] text-balance text-muted max-sm:text-[15px]">{course.name}</p> : null}
            <ul className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[13px] text-muted">
              <li>{plural(course.units, 'unit')}</li>
              {course.professor || course.professorEmail ? (
                <li>
                  {course.professorEmail ? (
                    <a href={`mailto:${course.professorEmail}`} aria-label={`Email ${course.professor || course.professorEmail}`} className="inline-flex items-center gap-1.5 font-medium text-ink hover:underline">
                      <Mail className="size-3.5 text-muted" aria-hidden="true" />
                      {course.professor || course.professorEmail}
                    </a>
                  ) : (
                    course.professor
                  )}
                </li>
              ) : null}
              {course.officeHours ? <li>Office hours: {course.officeHours}</li> : null}
              {past ? <li>{term.name}, past term</li> : null}
            </ul>
          </div>
          <div className="flex items-center gap-2 max-sm:w-full">
            <Button variant="primary" aria-haspopup="menu" aria-expanded={menu !== null} onClick={(e) => setMenu(e.currentTarget)}>
              <Plus className="size-4" aria-hidden="true" />
              Add
            </Button>
            <Button onClick={() => openDialog({ type: 'course', id: course.id })}>
              <Pencil className="size-3.5" aria-hidden="true" />
              Edit
            </Button>
          </div>
        </div>
        <Facts course={course} standing={standing} sessions={sessions} off={active ? undefined : past ? 'Term is over' : 'Term has not started'} due={work.due} exam={work.exam} now={now} />
      </header>
      {menu ? <Menu anchor={menu} label={`Add to ${course.code}`} entries={entries} onClose={() => setMenu(null)} /> : null}

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-5">
          <Work work={work} now={now} onAdd={newTask} onAll={() => {
            useUiStore.getState().setTaskCourse(course.id)
            navigate('assignments')
          }} />
          <Written course={course} now={now} session={live.length === 1 ? live[0] : undefined} past={past} onNote={newNote} onBook={newBook} />
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <Classes sessions={[...live, ...sessions.filter((s) => !live.includes(s))]} live={live.length} onAdd={newClass} />
          <Scores course={course} standing={standing} />
          <Plan course={course} rows={plan.rows} current={plan.current} />
        </div>
      </div>
    </div>
  )
}

type Standing = ReturnType<typeof useCourseGrades>[number] | undefined

/** The questions a student opens a course with. Each answer leads to where it comes from. */
function Facts({ course, standing, sessions, off, due, exam, now }: { course: Course; standing: Standing; sessions: ClassSession[]; /** Why there are no classes these days, outside the active term. */ off: string | undefined; due: Task | undefined; exam: Task | undefined; now: Date }) {
  const openDialog = useUiStore((s) => s.openDialog)
  const openDrawer = useUiStore((s) => s.openDrawer)
  const average = standing?.summary.average ?? null
  const grade = standing?.grade ?? null
  const inClass = off ? null : currentClass(now, sessions)
  const next = off || inClass ? null : nextClass(now, sessions)
  const meeting = inClass?.session ?? next?.session
  const dueIs = due ? dueLabel(due, now) : null
  const daysToExam = exam?.due ? dayDiff(parseLocalIso(exam.due), now) : 0
  const clock = (d: Date) => formatClock(d.getHours() * 60 + d.getMinutes())
  return (
    <div className={cn('crs-facts grid border-t border-line', exam ? 'grid-cols-2 lg:grid-cols-4' : 'grid-cols-2 sm:grid-cols-3 max-sm:[&>:last-child]:col-span-2')}>
      <Fact
        label="Grade"
        value={grade === null ? '–' : <Rolling value={grade} digits={1} />}
        note={average === null ? 'No scores yet' : standing?.override != null ? `Picked, ${average.toFixed(1)}% average` : `${average.toFixed(1)}% average`}
        onClick={() => openCourse(course.id, 'grades')}
      />
      <Fact
        label={inClass ? 'In class now' : 'Next class'}
        value={inClass ? `Until ${clock(inClass.end)}` : next ? `${describeDay(next.start, now)}, ${clock(next.start)}` : '–'}
        note={meeting ? [meeting.room, meeting.building].filter(Boolean).join(', ') || 'No room set' : (off ?? 'None this week')}
        onClick={meeting ? () => openDrawer(meeting.id) : undefined}
      />
      <Fact
        label="Next due"
        value={due && dueIs ? <span className={DUE_TONE_CLASS[dueIs.tone].includes('bad') ? 'text-bad' : undefined}>{dueIs.text.replace(/^Due (.)/, (_, c: string) => c.toUpperCase())}</span> : '–'}
        note={due?.title ?? 'Nothing due'}
        onClick={due ? () => openDialog({ type: 'task', id: due.id }) : undefined}
      />
      {exam ? (
        <Fact
          label="Next exam"
          value={daysToExam <= 0 ? 'Today' : daysToExam === 1 ? 'Tomorrow' : `In ${daysToExam} days`}
          note={exam.title}
          onClick={() => openDialog({ type: 'task', id: exam.id })}
        />
      ) : null}
    </div>
  )
}

function Fact({ label, value, note, onClick }: { label: string; value: ReactNode; note: string; onClick?: () => void }) {
  const inside = (
    <>
      <span className="block text-[13px] text-muted">{label}</span>
      <span className="mt-1 block truncate text-[22px] leading-tight max-lg:text-[18px] font-semibold tracking-[-0.02em] tabular-nums">{value}</span>
      <span className="mt-1 block truncate text-[13px] text-muted">{note}</span>
    </>
  )
  const box = 'block min-w-0 px-5 py-4 text-left sm:px-7 sm:py-5'
  return onClick ? (
    <button type="button" onClick={onClick} className={cn(box, 'cursor-pointer transition-colors duration-150 hover:bg-fill/60 active:bg-fill')}>
      {inside}
    </button>
  ) : (
    <div className={box}>{inside}</div>
  )
}

/** A part of the page, with the way to add to it and the way to all of it. */
function Part({ title, count, all, onAll, add, onAdd, children }: { title: string; count?: number; all?: string; onAll?: () => void; add?: string; onAdd?: () => void; children: ReactNode }) {
  return (
    <section aria-label={title} className="min-w-0 rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6">
      <div className="mb-3 flex min-h-8 items-center gap-2">
        <h2 className="text-[15px] font-semibold tracking-[-0.01em]">{title}</h2>
        {count ? <span className="text-[13px] text-muted tabular-nums">{count}</span> : null}
        <span className="flex-1" />
        {all && onAll ? (
          <Button size="sm" variant="text" onClick={onAll} className={add ? undefined : '-mr-3'}>
            {all}
          </Button>
        ) : null}
        {add && onAdd ? (
          <IconButton label={add} onClick={onAdd} className="bg-fill">
            <Plus className="size-4" aria-hidden="true" />
          </IconButton>
        ) : null}
      </div>
      {children}
    </section>
  )
}

const Empty = ({ children }: { children: ReactNode }) => <p className="py-3 text-[14px] text-muted">{children}</p>

const SHOWN = 6

/** Opens and closes a longer list in place. */
function More({ open, label, onToggle }: { open: boolean; label: string; onToggle: () => void }) {
  return (
    <button type="button" aria-expanded={open} onClick={onToggle} className="mt-2 flex h-9 cursor-pointer items-center gap-1.5 rounded-lg text-[13px] font-medium text-muted transition-colors duration-150 hover:text-ink pointer-coarse:h-11">
      {label}
      <ChevronDown className={cn('size-4 transition-transform duration-300', open && 'rotate-180')} aria-hidden="true" />
    </button>
  )
}

function Work({ work, now, onAdd, onAll }: { work: ReturnType<typeof workOf>; now: Date; onAdd: () => void; onAll: () => void }) {
  const [whole, setWhole] = useState(false)
  const [finished, setFinished] = useState(false)
  const rest = work.open.slice(SHOWN)
  const list = (tasks: Task[]) => (
    <ul className="@container divide-y divide-line">
      {tasks.map((t) => (
        <TaskRow key={t.id} task={t} now={now} full removable={false} />
      ))}
    </ul>
  )
  return (
    <Part title="Tasks and exams" count={work.open.length} all="Open tasks" onAll={onAll} add="Add a task" onAdd={onAdd}>
      {work.open.length ? list(work.open.slice(0, SHOWN)) : <Empty>{work.done.length ? 'All done.' : 'Nothing yet.'}</Empty>}
      {rest.length ? (
        <>
          <Reveal open={whole}>
            <div className="border-t border-line">{list(rest)}</div>
          </Reveal>
          <More open={whole} label={whole ? 'Show fewer' : `${rest.length} more`} onToggle={() => setWhole(!whole)} />
        </>
      ) : null}
      {work.done.length ? (
        <>
          <More open={finished} label={`${work.done.length} done`} onToggle={() => setFinished(!finished)} />
          <Reveal open={finished}>{list(work.done)}</Reveal>
        </>
      ) : null}
    </Part>
  )
}

/** Everything written for the course: typed notes, and notebooks and whiteboards as themselves. */
function Written({ course, now, session, past, onNote, onBook }: { course: Course; now: Date; session: ClassSession | undefined; past: boolean; onNote: () => void; onBook: (kind: DocKind) => void }) {
  const every = useNoteStore((s) => s.notes)
  const ink = useInk()
  const notes = every.filter((n) => n.courseId === course.id && !n.archivedAt).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const books = CLASSIC_NOTES ? [] : ink.docs.filter((d) => d.subjectId === course.id && !d.folderId).sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)
  const allNotes = () => {
    useNotebook.getState().setScope(`course:${course.id}`)
    navigate('notes')
  }
  return (
    <>
      {CLASSIC_NOTES ? null : (
        <Part
          title="Notebooks"
          count={books.length}
          all={books.length ? 'Open folder' : undefined}
          onAll={() => {
            window.location.hash = `notebooks/c/${course.id}`
          }}
          add={past ? undefined : 'New notebook'}
          onAdd={() => onBook('notebook')}
        >
          {books.length ? (
            <ul className="crs-books">
              {books.slice(0, 4).map((d) => (
                <li key={d.id} className="tl">
                  <button type="button" className="tl-open" onClick={() => openDocument(d.id)}>
                    <span className="tl-art">
                      <span className="tl-sheet" data-kind={d.kind}>
                        {ink.db ? <Preview key={d.updatedAt} db={ink.db} docId={d.id} pageId={d.pageOrder[d.current] ?? d.pageOrder[0]} sharp /> : null}
                      </span>
                    </span>
                    <span className="shf-name">{d.title}</span>
                    <span className="shf-meta">{d.kind === 'whiteboard' ? 'Whiteboard' : plural(d.pageOrder.length, 'page')}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>{ink.status === 'opening' ? 'Opening…' : ink.status === 'failed' ? 'Notebooks could not be opened on this device.' : 'None yet.'}</Empty>
          )}
        </Part>
      )}
      <Part title="Notes" count={notes.length} all={notes.length ? 'All notes' : undefined} onAll={allNotes} add={past ? undefined : 'New note'} onAdd={onNote}>
        {notes.length ? (
          <ul className="-mx-3">
            {notes.slice(0, 5).map((n) => (
              <li key={n.id}>
                <button type="button" onClick={() => openNote(n.id)} className="grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 rounded-xl px-3 py-2.5 text-left transition-colors duration-150 hover:bg-fill active:bg-fill-strong">
                  <span className="truncate text-[14px] font-medium">{noteTitle(n)}</span>
                  <span className="text-xs text-muted tabular-nums">{shortWhen(Date.parse(n.updatedAt), now)}</span>
                  <span className="truncate text-[13px] text-muted">{plainPreview(n.body, 110, n.title) || 'Empty note'}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>None yet.</Empty>
        )}
        {session && !past ? (
          <Button size="sm" className="mt-2" onClick={() => openNoteForSession(session, now)}>
            <FileText className="size-4" aria-hidden="true" />
            Latest class note
          </Button>
        ) : null}
      </Part>
    </>
  )
}

function Classes({ sessions, live, onAdd }: { sessions: ClassSession[]; /** How many of them, from the first, have not ended. */ live: number; onAdd: () => void }) {
  const openDrawer = useUiStore((s) => s.openDrawer)
  return (
    <Part title="Classes" add="Add a class time" onAdd={onAdd}>
      {sessions.length ? (
        <ul className="-mx-3 flex flex-col gap-1">
          {sessions.map((s, i) => {
            const days = WEEK_ORDER.filter((d) => s.days.includes(d))
            return (
              <li key={s.id}>
                <button type="button" onClick={() => openDrawer(s.id)} className="block w-full cursor-pointer rounded-xl px-3 py-2.5 text-left transition-colors duration-150 hover:bg-fill active:bg-fill-strong">
                  <span className="flex gap-1" aria-hidden="true">
                    {WEEK_ORDER.map((d) => (
                      <i key={d} data-on={days.includes(d) || undefined} className="crs-day">
                        {WEEKDAY_SHORT[d].charAt(0)}
                      </i>
                    ))}
                  </span>
                  <span className="sr-only">{days.map((d) => WEEKDAY_SHORT[d]).join(', ')}, </span>
                  <span className="mt-2.5 block text-[14px] font-medium tabular-nums">{formatRange(s.start, s.end)}
                    {i >= live ? <span className="font-normal text-muted">, ended</span> : null}
                  </span>
                  {s.room || s.building ? <span className="block truncate text-[13px] text-muted">{[s.room, s.building].filter(Boolean).join(', ')}</span> : null}
                </button>
              </li>
            )
          })}
        </ul>
      ) : (
        <Empty>No class times yet.</Empty>
      )}
    </Part>
  )
}

function Scores({ course, standing }: { course: Course; standing: Standing }) {
  const components = standing?.components ?? []
  const go = () => openCourse(course.id, 'grades')
  return (
    <Part title="Scores" all={components.length ? 'Open grades' : undefined} onAll={go} add={components.length ? undefined : 'Add scores'} onAdd={go}>
      {components.length ? (
        <ul className="flex flex-col gap-3.5 pt-1">
          {components.map((c) => {
            const percent = scorePercent(c)
            return (
              <li key={c.id} className="flex items-center gap-3">
                <ScoreRing percent={percent} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium">{c.name.trim() || 'Untitled'}</span>
                  <span className="block text-xs text-muted tabular-nums">{trim(c.weight)}% of grade</span>
                </span>
                <span className={cn('text-[14px] tabular-nums', percent === null ? 'text-muted' : 'font-semibold')}>{percent === null ? 'Pending' : `${trim(percent)}%`}</span>
              </li>
            )
          })}
        </ul>
      ) : (
        <Empty>None yet.</Empty>
      )}
    </Part>
  )
}

/** The syllabus week by week, open at this week. */
function Plan({ course, rows, current }: { course: Course; rows: PlanRow[]; current: number }) {
  const canStore = useCanStore('syllabus')
  const openDialog = useUiStore((s) => s.openDialog)
  const [whole, setWhole] = useState(false)
  if (!canStore) return null
  const open = () => openDialog({ type: 'course', id: course.id, syllabus: true })
  const from = Math.max(0, Math.min(current, rows.length - 4))
  const shown = whole ? rows : rows.slice(from, from + 4)
  return (
    <Part title="Syllabus" all={course.syllabus ? 'Open' : undefined} onAll={open}>
      {rows.length ? (
        <>
          <ol className="-mx-3 flex flex-col gap-0.5">
            {shown.map((r) => {
              const at = planDate(r)
              const here = rows.indexOf(r) === current
              return (
                <li key={r.key} aria-current={here ? 'date' : undefined} className={cn('grid grid-cols-[3.25rem_minmax(0,1fr)] gap-x-2 rounded-xl px-3 py-2 text-[13px]', here && 'crs-week')}>
                  <span className="text-muted tabular-nums">{at ? formatShortDate(at) : r.week ? `Wk ${r.week}` : ''}</span>
                  <span className={cn('min-w-0 break-words', here && 'font-semibold')}>
                    {r.name || r.coverage}
                    {here ? <span className="sr-only">, this week</span> : null}
                  </span>
                </li>
              )
            })}
          </ol>
          {rows.length > 4 ? <More open={whole} label={whole ? 'Show fewer' : `All ${rows.length} weeks`} onToggle={() => setWhole(!whole)} /> : null}
        </>
      ) : course.syllabus ? (
        <Empty>No weekly plan in it.</Empty>
      ) : (
        <Button className="mt-1" onClick={open}>
          <BookOpen className="size-4" aria-hidden="true" />
          Add syllabus
        </Button>
      )}
    </Part>
  )
}
