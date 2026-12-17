import type { EditorView } from '@codemirror/view'
import {
  Archive,
  ArchiveRestore,
  ChevronLeft,
  Copy,
  Download,
  Ellipsis,
  List,
  Maximize2,
  Minimize2,
  PanelLeft,
  PenLine,
  Pin,
  PinOff,
  Printer,
  Search,
  Trash2,
  Type,
} from 'lucide-react'
import { lazy, Suspense, useEffect, useEffectEvent, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button, IconButton } from '@/components/ui/Button'
import { Menu, type MenuEntry } from '@/components/ui/Menu'
import type { PopoverAnchor } from '@/components/ui/placeNear'
import { Markdown } from '@/features/notes/Markdown'
import { downloadBlob, fileNameFor } from '@/docs/download'
import { cn } from '@/lib/cn'
import { openNote } from '@/lib/route'
import { retryDeviceWrites, useStorageHealth } from '@/lib/storage'
import { formatClock, parseDateKey, parseLocalIso, plural, toMinutes } from '@/lib/time'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { useSlow } from '@/lib/useSlow'
import { archiveNote, followRename, moveNote, trashNote } from '@/store/actions'
import { useAuthStore } from '@/store/useAuthStore'
import { useNoteStore } from '@/store/useNoteStore'
import { useUiStore } from '@/store/useUiStore'
import { useSyncStore } from '@/sync/useSyncStore'
import type { ClassSession, Course, Note, Task } from '@/types'
import { Compare } from './Compare'
import type { LinkTarget } from './editor/floating'
import { placeOf } from './editor/session'
import { copyToInk } from './ink'
import { allTags, headingsOf, linkedFrom, noteByTitle, noteTitle, recentMeetings, wordCount } from './model'
import { PlainEditor } from './PlainEditor'

// About 90 KB that only arrives when a note opens. If it cannot (no connection), the note is still there to read and write.
const NoteEditor = lazy(() => import('./editor/NoteEditor').catch(() => ({ default: PlainEditor })))

const PhoneBar = lazy(() => import('./PhoneBar').then((m) => ({ default: m.PhoneBar })))

const PLAIN_KEY = 'college-hub.plain-editor'
const readPlain = () => {
  try {
    return localStorage.getItem(PLAIN_KEY) === '1'
  } catch {
    return false
  }
}

interface Props {
  note: Note
  owner: string
  /** Just made: the cursor starts in the title, or in the text when the note came with a title. */
  fresh: boolean
  /** The student was naming it: the cursor goes back to this place in the title. */
  titleAt?: number
  /** Opened to write: the cursor goes where it was. */
  writing: boolean
  /** One pane at a time. */
  phone: boolean
  readOnly: boolean
  /** Why it is only for reading, and what can be done about it. */
  locked?: { text: string; action?: string; onAction?: () => void }
  courses: Course[]
  course: Course | undefined
  sessions: ClassSession[]
  tasks: Task[]
  canFile: boolean
  now: Date
  listHidden: boolean
  onToggleList: () => void
  onBack: () => void
  onEscape: () => void
  onFindNote: () => void
  onNewNamed: (title: string) => void
  onDuplicate: () => void
}

export function NoteView(p: Props) {
  const { note, readOnly, phone } = p
  const updateNote = useNoteStore((s) => s.updateNote)
  const notes = useNoteStore((s) => s.notes)
  const showToast = useUiStore((s) => s.showToast)
  const quiet = useUiStore((s) => s.quiet)
  const setQuiet = useUiStore((s) => s.setQuiet)
  // Either of two versions offers to compare them. `mine` is the one written on this device.
  const mine = useUiStore((s) => (note.id in s.noteConflicts ? note.id : Object.keys(s.noteConflicts).find((k) => s.noteConflicts[k] === note.id)))
  const theirs = useUiStore((s) => (mine ? s.noteConflicts[mine] : undefined))
  const other = mine === note.id ? theirs : mine
  const [menu, setMenu] = useState<{ kind: 'more' | 'contents' | 'course' | 'class' | 'task'; anchor: PopoverAnchor } | null>(null)
  const [comparing, setComparing] = useState(false)
  const [printing, setPrinting] = useState(false)
  const [plain, setPlain] = useState(readPlain)
  const [view, setView] = useState<EditorView | null>(null)
  const [, moved] = useReducer((n: number) => n + 1, 0)
  const touch = useMediaQuery('(pointer: coarse)')
  const title = useRef<HTMLTextAreaElement>(null)
  const text = useRef<HTMLTextAreaElement | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const wantsText = useRef(p.titleAt === undefined && (p.writing || (p.fresh && !!note.title)))
  const canEdit = !readOnly

  const focusText = () => {
    if (view) {
      view.focus()
      // The cursor may have been left beyond what is on screen.
      view.dispatch({ scrollIntoView: true })
    } else if (text.current) text.current.focus()
    else wantsText.current = true
  }
  const ready = (v: EditorView | null) => {
    setView(v)
    if (!v) return
    if (scroller.current && !wantsText.current) scroller.current.scrollTop = placeOf(note.id)?.s ?? 0
    if (wantsText.current) {
      wantsText.current = false
      v.focus()
      if (p.writing) v.dispatch({ scrollIntoView: true })
    }
  }

  const naming = useEffectEvent(() => {
    if (p.titleAt === undefined) return
    title.current?.focus()
    title.current?.setSelectionRange(p.titleAt, p.titleAt)
  })
  useLayoutEffect(() => naming(), [])

  // A title as tall as its words.
  useLayoutEffect(() => {
    const el = title.current
    if (!el) return
    const fit = () => {
      el.style.height = '0'
      el.style.height = `${el.scrollHeight}px`
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [note.title, phone, p.listHidden, quiet])

  const open = (target: LinkTarget) => {
    if ('href' in target) {
      window.open(target.href, '_blank', 'noopener,noreferrer')
      return
    }
    const found = noteByTitle(notes, target.wiki)
    if (found) openNote(found.id)
    else if (canEdit) p.onNewNamed(target.wiki)
    else showToast({ message: `There is no note called “${target.wiki}”.` })
  }

  const printed = useEffectEvent(() => setPrinting(false))
  useEffect(() => {
    if (!printing) return
    let live = true
    const done = () => printed()
    window.addEventListener('afterprint', done)
    void (async () => {
      if (note.body.includes('$')) await import('./editor/math').then((m) => m.loadMath()).catch(() => {})
      // Equations draw in the frame after the renderer arrives.
      await new Promise((r) => window.setTimeout(r, 60))
      if (live) window.print()
    })()
    return () => {
      live = false
      window.removeEventListener('afterprint', done)
    }
  }, [printing, note.body])

  const name = noteTitle(note)
  const download = () => downloadBlob(new Blob([`# ${name}\n\n${note.body}\n`], { type: 'text/markdown' }), fileNameFor(name, 'md'))
  const headings = menu?.kind === 'contents' || menu?.kind === 'more' ? headingsOf(note.body) : []
  const jump = (line: number) => {
    if (!view) return
    const at = view.state.doc.line(Math.min(line, view.state.doc.lines))
    view.dispatch({ selection: { anchor: at.to }, scrollIntoView: true })
    view.focus()
  }

  const more = (): MenuEntry[] => {
    const anchor = menu!.anchor
    const trashed = !!note.deletedAt
    return [
      ...(canEdit && p.canFile ? [{ label: note.pinned ? 'Unpin' : 'Pin', icon: note.pinned ? PinOff : Pin, onSelect: () => updateNote(note.id, { pinned: note.pinned ? null : true }) }] : []),
      ...(view ? [{ label: 'Find in note', icon: Search, onSelect: () => void import('@codemirror/search').then((m) => m.openSearchPanel(view)) }] : []),
      ...(view && headings.length > 1 ? [{ label: 'Contents', icon: List, onSelect: () => setMenu({ kind: 'contents', anchor }) }] : []),
      'line',
      ...(canEdit ? [{ label: 'Duplicate', icon: Copy, onSelect: p.onDuplicate }] : []),
      ...(!trashed
        ? [
            {
              label: 'Copy to a handwritten notebook',
              icon: PenLine,
              onSelect: () => void copyToInk(note, name).catch(() => showToast({ message: 'Could not copy this note. The original is safe.' })),
            },
          ]
        : []),
      { label: 'Download', icon: Download, onSelect: download },
      { label: 'Print or save as PDF', icon: Printer, onSelect: () => setPrinting(true) },
      ...(canEdit
        ? [
            {
              label: 'Plain text editor',
              icon: Type,
              checked: plain,
              onSelect: () => {
                try {
                  localStorage.setItem(PLAIN_KEY, plain ? '0' : '1')
                } catch {
                  // It still applies until the page is reloaded.
                }
                setPlain(!plain)
              },
            },
          ]
        : []),
      ...(canEdit && !trashed
        ? ([
            'line',
            ...(p.canFile ? [{ label: note.archivedAt ? 'Move back to notes' : 'Archive', icon: note.archivedAt ? ArchiveRestore : Archive, onSelect: () => archiveNote(note.id, !note.archivedAt) }] : []),
            { label: p.canFile ? 'Move to Trash' : 'Delete', icon: Trash2, danger: true, onSelect: () => trashNote(note.id) },
          ] satisfies MenuEntry[])
        : []),
    ]
  }

  const setCourse = (courseId: string | undefined) => {
    moveNote(note.id, courseId)
  }
  const meetings = p.course ? recentMeetings(p.sessions.filter((s) => s.courseId === p.course!.id), p.now) : []
  const task = p.tasks.find((t) => t.id === note.taskId)
  const openTasks = p.tasks.filter((t) => t.courseId === note.courseId && (!t.done || t.id === note.taskId))
  const backlinks = linkedFrom(notes, note)
  const dayLabel = (key: string) => parseDateKey(key).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
  const dueLabel = (t: Task) => (t.due ? parseLocalIso(t.due).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : undefined)

  const meta = 'cursor-pointer rounded-lg px-1.5 py-1 transition-colors hover:bg-fill hover:text-ink pointer-coarse:py-2.5 disabled:pointer-events-none'
  const metaAnchor = (kind: 'course' | 'class' | 'task') => (e: React.MouseEvent) => setMenu({ kind, anchor: e.currentTarget })
  const index = { titles: () => [...new Set(notes.filter((n) => n.id !== note.id && !n.deletedAt && n.title.trim()).map((n) => n.title.trim()))], tags: () => allTags(notes) }
  const Editor = plain ? PlainEditor : NoteEditor

  return (
    <article aria-label={name} className="flex h-full min-w-0 flex-col">
      <header className="flex h-[52px] shrink-0 items-center gap-1 px-3 max-md:mt-[env(safe-area-inset-top)] lg:px-4">
        {phone ? (
          <button type="button" onClick={p.onBack} className="-ml-1 flex h-11 cursor-pointer items-center gap-0.5 rounded-xl pr-3 text-[15px] font-medium text-accent">
            <ChevronLeft className="size-6" aria-hidden="true" />
            Notes
          </button>
        ) : quiet ? null : (
          <IconButton label={p.listHidden ? 'Show the list (Ctrl+\\)' : 'Hide the list (Ctrl+\\)'} aria-pressed={p.listHidden} onClick={p.onToggleList}>
            <PanelLeft className="size-[18px]" aria-hidden="true" />
          </IconButton>
        )}
        <span className="flex-1" />
        <SaveWord onDownload={download} />
        {phone ? null : (
          <IconButton label={quiet ? 'Leave focus (Ctrl+.)' : 'Focus on this note (Ctrl+.)'} aria-pressed={quiet} onClick={() => setQuiet(!quiet)} className="max-lg:hidden">
            {quiet ? <Minimize2 className="size-4" aria-hidden="true" /> : <Maximize2 className="size-4" aria-hidden="true" />}
          </IconButton>
        )}
        <IconButton label="More" aria-haspopup="menu" onClick={(e) => setMenu({ kind: 'more', anchor: e.currentTarget })}>
          <Ellipsis className="size-[19px]" aria-hidden="true" />
        </IconButton>
      </header>

      <div ref={scroller} data-note-scroll className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-gutter:stable]">
        <div className="mx-auto w-full max-w-[740px] px-5 pt-2 sm:px-10 lg:pt-6">
          {p.locked ? (
            <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
              <span>{p.locked.text}</span>
              {p.locked.action ? (
                <button type="button" onClick={p.locked.onAction} className="cursor-pointer font-medium text-accent hover:underline pointer-coarse:py-2.5">
                  {p.locked.action}
                </button>
              ) : null}
            </div>
          ) : null}
          {other && notes.some((n) => n.id === other) ? (
            <div role="status" className="mb-4 flex items-center gap-3 text-[13px] text-muted">
              Also edited on another device.
              <button type="button" onClick={() => setComparing(true)} className="cursor-pointer font-medium text-accent hover:underline pointer-coarse:py-2.5">
                Compare
              </button>
            </div>
          ) : null}

          <textarea
            ref={title}
            rows={1}
            autoFocus={p.fresh && !note.title}
            aria-label="Title"
            placeholder="Title"
            value={note.title}
            maxLength={120}
            readOnly={readOnly}
            enterKeyHint="next"
            onFocus={(e) => (e.currentTarget.dataset.was = note.title)}
            onBlur={(e) => {
              const was = e.currentTarget.dataset.was
              if (was !== undefined && was !== note.title) followRename(note.id, was, note.title)
            }}
            onChange={(e) => updateNote(note.id, { title: e.target.value.replace(/\n/g, ' ') })}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              const end = e.currentTarget.selectionStart === e.currentTarget.value.length
              if (e.key === 'Enter' || (e.key === 'ArrowDown' && end) || (e.key === 'Tab' && !e.shiftKey)) {
                e.preventDefault()
                focusText()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                p.onEscape()
              }
            }}
            className="block w-full resize-none overflow-hidden bg-transparent text-[30px] leading-[1.2] font-semibold tracking-[-0.025em] outline-none placeholder:text-faint max-sm:text-[26px]"
          />

          <div className="mt-1 mb-5 -ml-1.5 flex flex-wrap items-center text-[13px] text-muted">
            <button type="button" aria-haspopup="menu" aria-label={`Course: ${p.course?.code ?? 'none'}`} disabled={readOnly} onClick={metaAnchor('course')} className={cn(meta, 'flex items-center gap-1.5', !p.course && 'text-faint')}>
              {p.course ? <i className="size-2 rounded-full" style={{ background: p.course.color }} /> : null}
              {p.course?.code ?? 'Course'}
            </button>
            {p.course && (meetings.length || note.sessionDate) && !(readOnly && !note.sessionDate) ? (
              <button type="button" aria-haspopup="menu" aria-label={`Class: ${note.sessionDate ? dayLabel(note.sessionDate) : 'none'}`} disabled={readOnly} onClick={metaAnchor('class')} className={cn(meta, !note.sessionDate && 'text-faint')}>
                {note.sessionDate ? dayLabel(note.sessionDate) : 'Class'}
              </button>
            ) : null}
            {p.canFile && (openTasks.length || task) && !(readOnly && !task) ? (
              <button type="button" aria-haspopup="menu" aria-label={`For: ${task?.title ?? 'no task'}`} disabled={readOnly} onClick={metaAnchor('task')} className={cn(meta, 'max-w-full truncate', !task && 'text-faint')}>
                {task ? `For ${task.title}` : 'Task'}
              </button>
            ) : null}
          </div>

          <Suspense fallback={<EditorSkeleton />}>
            <Editor
              id={note.id}
              owner={p.owner}
              body={note.body}
              readOnly={readOnly}
              index={index}
              onChange={(body) => updateNote(note.id, { body })}
              stored={() => useNoteStore.getState().notes.find((n) => n.id === note.id)?.body}
              onOpen={open}
              onLeaveUp={() => {
                const el = title.current
                el?.focus()
                el?.setSelectionRange(el.value.length, el.value.length)
              }}
              onEscape={p.onEscape}
              onFindNote={p.onFindNote}
              onNotice={(message) => showToast({ message })}
              onReady={ready}
              onMove={touch ? moved : undefined}
              textRef={(el) => {
                text.current = el
                if (el && wantsText.current) {
                  wantsText.current = false
                  el.focus()
                }
              }}
            />
          </Suspense>

          {backlinks.length ? (
            <nav aria-label="Linked from" className="-mt-[30vh] border-t border-line pt-4 pb-[24vh] text-[13px]">
              <h2 className="text-faint">Linked from</h2>
              <ul className="mt-1">
                {backlinks.slice(0, 12).map((n) => (
                  <li key={n.id}>
                    <button type="button" onClick={() => openNote(n.id)} className="cursor-pointer py-1 font-medium text-accent hover:underline pointer-coarse:min-h-11">
                      {noteTitle(n)}
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}
        </div>
      </div>

      {touch && canEdit && view?.hasFocus ? (
        <Suspense fallback={null}>
          <PhoneBar view={view} />
        </Suspense>
      ) : null}

      {menu?.kind === 'more' ? (
        <Menu
          anchor={menu.anchor}
          label={name}
          entries={more()}
          onClose={() => setMenu(null)}
          footer={`${plural(wordCount(note.body), 'word')} · Started ${new Date(note.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`}
        />
      ) : null}
      {menu?.kind === 'contents' ? (
        <Menu key="contents" anchor={menu.anchor} label="Contents" onClose={() => setMenu(null)} entries={headings.map((h) => ({ label: `${' '.repeat(h.level - 1)}${h.text}`, onSelect: () => jump(h.line) }))} />
      ) : null}
      {menu?.kind === 'course' ? (
        <Menu
          anchor={menu.anchor}
          label="Course"
          onClose={() => setMenu(null)}
          entries={[{ label: 'No course', checked: !note.courseId, onSelect: () => setCourse(undefined) }, ...p.courses.map((c) => ({ label: c.code, hint: c.name.length > 24 ? `${c.name.slice(0, 23)}…` : c.name, dot: c.color, checked: c.id === note.courseId, onSelect: () => setCourse(c.id) }))]}
        />
      ) : null}
      {menu?.kind === 'class' ? (
        <Menu
          anchor={menu.anchor}
          label="Class"
          onClose={() => setMenu(null)}
          entries={[
            { label: 'No class', checked: !note.sessionDate, onSelect: () => updateNote(note.id, { sessionId: undefined, sessionDate: undefined }) },
            ...meetings.map(({ session, date }) => ({
              label: dayLabel(date),
              hint: formatClock(toMinutes(session.start)),
              checked: note.sessionId === session.id && note.sessionDate === date,
              onSelect: () => updateNote(note.id, { sessionId: session.id, sessionDate: date }),
            })),
          ]}
        />
      ) : null}
      {menu?.kind === 'task' ? (
        <Menu
          anchor={menu.anchor}
          label="Task or exam"
          onClose={() => setMenu(null)}
          entries={[
            { label: 'None', checked: !task, onSelect: () => updateNote(note.id, { taskId: null }) },
            ...openTasks.map((t) => ({ label: t.title, hint: dueLabel(t), checked: t.id === note.taskId, onSelect: () => updateNote(note.id, { taskId: t.id }) })),
          ]}
        />
      ) : null}
      {comparing && mine && theirs ? <Compare mineId={mine} theirsId={theirs} onClose={() => setComparing(false)} /> : null}
      {printing
        ? createPortal(
            <div className="nbk-print">
              <h1>{name}</h1>
              <p>{[p.course?.code, note.sessionDate ? dayLabel(note.sessionDate) : null].filter(Boolean).join(' · ')}</p>
              <Markdown source={note.body} />
            </div>,
            document.body,
          )
        : null}
    </article>
  )
}

export function EditorSkeleton() {
  return (
    <div role="status" aria-label="Opening the note" className="nbk-skeleton flex flex-col gap-3 pt-1">
      {[92, 100, 84, 0, 96, 70].map((w, i) => (w ? <div key={i} aria-hidden="true" className="skeleton h-4 rounded-md" style={{ width: `${w}%` }} /> : <div key={i} className="h-2" />))}
    </div>
  )
}

/**
 * Where the words are, in a word. It only asks for attention when they are not safe. Saving is too quick
 * to mention, so "Saving" shows only when it is taking a while.
 */
function SaveWord({ onDownload }: { onDownload: () => void }) {
  const account = useAuthStore((s) => s.account !== null)
  const status = useSyncStore((s) => s.status)
  const local = useSyncStore((s) => s.local)
  const storageOk = useStorageHealth((s) => s.ok)
  const busy = account && (status === 'unsaved' || status === 'saving')
  const slow = useSlow(busy, 0, 2500)
  if (account ? status !== 'saved' && local === 'memory' : !storageOk) {
    return (
      <span role="alert" className="flex min-w-0 items-center gap-2 text-[13px] text-bad">
        <span className="truncate">
          Not saved<span className="max-sm:hidden">. This device is out of space.</span>
        </span>
        <Button size="sm" variant="danger" onClick={onDownload}>
          Download
        </Button>
        <Button size="sm" className="max-sm:hidden" onClick={() => retryDeviceWrites()}>
          Try again
        </Button>
      </span>
    )
  }
  const here = !account || status === 'retrying' || status === 'blocked'
  return (
    <span role="status" className="truncate px-1 text-[13px] text-faint">
      {here ? 'Saved on this device' : slow ? 'Saving…' : 'Saved'}
    </span>
  )
}
