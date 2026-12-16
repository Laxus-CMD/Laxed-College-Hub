import { Archive, CalendarDays, Inbox, NotebookText, Trash2 } from 'lucide-react'
import { useDeferredValue, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import type { MenuEntry } from '@/components/ui/Menu'
import * as registry from '@/docs/registry'
import { openNoteForSession } from '@/features/notes/startNote'
import { noteInAddress, openDocument, openNote } from '@/lib/route'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { useNow } from '@/lib/useNow'
import { archiveNote, emptyOldTrash, followRename, moveNote, trashNote } from '@/store/actions'
import { useScheduleStore as useTermSchedule, useTaskStore as useTermTasks } from '@/store/scoped'
import { browse, initial, useTerm } from '@/store/terms'
import { untouched, useNoteStore } from '@/store/useNoteStore'
import { useScheduleStore } from '@/store/useScheduleStore'
import { useSettingsStore } from '@/store/useSettingsStore'
import { useUiStore } from '@/store/useUiStore'
import { useCanStore } from '@/sync/useSyncStore'
import type { Note } from '@/types'
import { importPdf, newInk, restoreBackup, saveBackup, useInk, useInkMatches, useTermOf } from './ink'
import { classNow, courseOf, entryOfDoc, entryOfNote, groupEntries, inScope, isBlank, matchNote, noteTitle, words, type Entry, type Scope } from './model'
import { focusRow, NoteList, type EntryActions, type Row } from './NoteList'
import { NoteView } from './NoteView'
import { QuickFind } from './QuickFind'
import { carryPlace } from './editor/session'
import { useNotebook } from './useNotebook'
import './notebook.css'

/** Marks a step from the list into a note, so leaving it can take that same step back. */
const FROM_LIST = { fromList: true }
const cameFromList = () => (window.history.state as { fromList?: boolean } | null)?.fromList === true

const sameAddress = (id: string | null) => {
  if (id === null && cameFromList()) {
    // One step back, however often this is asked before the browser has taken it.
    window.history.replaceState(null, '')
    return window.history.back()
  }
  const hash = id ? `#notes/${id}` : '#notes'
  if (window.location.hash !== hash) window.history.replaceState(window.history.state, '', hash)
}

/**
 * The Notebook: every note in one place, typed or handwritten. A typed note opens beside the list; on a
 * phone it takes the screen and Back returns to the list. Handwritten notebooks open in their own editor.
 */
export default function NotebookPage() {
  const now = useNow(30_000)
  const wide = useMediaQuery('(min-width: 768px)')
  const { scope, query, last, listHidden, setScope, setQuery, setListHidden, setLast } = useNotebook()
  const { notes, addNote, updateNote, removeNote } = useNoteStore()
  const selectedId = useUiStore((s) => s.selectedNoteId)
  const showToast = useUiStore((s) => s.showToast)
  const quiet = useUiStore((s) => s.quiet)
  const ink = useInk()
  const term = useTerm()
  const workspace = useSettingsStore((s) => s.workspace) ?? initial
  const { courses, sessions } = useTermSchedule()
  const allCourses = useScheduleStore((s) => s.courses)
  const tasks = useTermTasks((s) => s.tasks)
  const canFile = useCanStore('noteDetails')
  const termOf = useTermOf()
  const [finding, setFinding] = useState(false)
  /** How the open note was opened: just made, or to write in. */
  const [opened, setOpened] = useState<{ id: string; how: 'fresh' | 'write'; titleAt?: number } | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const past = !!term.past
  const courseMap = useMemo(() => new Map(allCourses.map((c) => [c.id, c])), [allCourses])

  // --- What the list holds ---

  // A course that is gone, or in another term, leaves its notes where the student can see them.
  const courseId = courseOf(scope)
  const shown: Scope = courseId && !courses.some((c) => c.id === courseId) ? 'all' : scope
  const here = (e: Entry) => {
    const t = termOf(e.courseId)
    return t === undefined || t === term.id
  }
  // The list can be a moment behind the words being typed; the note itself never is.
  const listed = useDeferredValue(notes)
  const noteEntries = listed.map(entryOfNote)
  const inkEntries = [...ink.docs, ...ink.archived, ...ink.trash].map(entryOfDoc)
  const entries = [...noteEntries, ...inkEntries].filter(here)

  const searched = useDeferredValue(query)
  const terms = useMemo(() => words(searched), [searched])
  const inkText = useInkMatches(ink.db, searched)
  const visible = entries.filter((e) => inScope(e, shown))
  let groups: { label: string; entries: Row[] }[]
  if (terms.length) {
    const byId = new Map(listed.map((n) => [n.id, n]))
    const hits = visible.flatMap((e): { row: Row; score: number }[] => {
      const course = courseMap.get(e.courseId ?? '')
      if (e.kind === 'note') {
        const m = matchNote(byId.get(e.id)!, course, terms)
        return m ? [{ row: { ...e, snippet: m.snippet }, score: m.score }] : []
      }
      const about = `${e.title} ${course?.code ?? ''} ${course?.name ?? ''}`.toLowerCase()
      const inside = inkText.get(e.id)
      if (terms.every((t) => about.includes(t))) return [{ row: e, score: 2 }]
      return inside === undefined ? [] : [{ row: { ...e, snippet: inside }, score: 1 }]
    })
    hits.sort((a, b) => b.score - a.score || b.row.at - a.row.at)
    groups = hits.length ? [{ label: '', entries: hits.map((h) => h.row) }] : []
  } else groups = groupEntries(visible, now, shown)

  // --- Which note is open ---

  const chosen = notes.find((n) => n.id === selectedId)
  const rows = groups.flatMap((g) => g.entries)
  // With room for both, a note is always open: the last one, or the newest in view.
  // Searching leaves it where it is.
  // Asked of the note as it is now: the list may still be showing one that has just gone to Trash.
  const showable = (id: string | null) => notes.find((n) => n.id === id && inScope(entryOfNote(n), shown) && here(entryOfNote(n)))
  const first = () => rows.reduce<Note | undefined>((found, e) => found ?? (e.kind === 'note' ? showable(e.id) : undefined), undefined)
  const active: Note | undefined = chosen ?? (wide ? (showable(last) ?? (terms.length ? undefined : first())) : undefined)
  const activeId = active?.id

  // The address and the selection say the same thing, so Back goes from a note to the list.
  useEffect(() => {
    const follow = () => useUiStore.getState().selectNote(noteInAddress())
    follow()
    window.addEventListener('hashchange', follow)
    return () => {
      window.removeEventListener('hashchange', follow)
      useUiStore.getState().setQuiet(false)
    }
  }, [])
  useEffect(() => {
    // Just read from the address, after this was drawn: the next drawing has it.
    if (useUiStore.getState().selectedNoteId !== selectedId) return
    const at = noteInAddress()
    if (selectedId && !chosen) {
      // The note is gone: deleted here, or on another device.
      useUiStore.getState().selectNote(null)
    } else if (selectedId !== at && (selectedId || at) && (window.location.hash.startsWith('#notes') || window.location.hash === '#library')) sameAddress(selectedId)
  }, [selectedId, chosen])
  useEffect(() => {
    if (!activeId) {
      // Nothing to focus on, so nothing stays hidden for it.
      useUiStore.getState().setQuiet(false)
      return
    }
    setLast(activeId)
    // Opened by itself or by hand, the open note is the selected one: sync needs to know which it is.
    if (useUiStore.getState().selectedNoteId === null && wide) useUiStore.getState().selectNote(activeId)
  }, [activeId, selectedId, setLast, wide])

  // A note left without a word in it was only a click, and goes without a trace.
  const openId = useRef<string | undefined>(undefined)
  useEffect(() => {
    openId.current = activeId
    return () => {
      openId.current = undefined
      if (!activeId) return
      // After the editor has handed over its last words, and not when React only re-runs this.
      window.setTimeout(() => {
        if (openId.current === activeId) return
        const note = useNoteStore.getState().notes.find((n) => n.id === activeId)
        if (note && untouched.has(activeId) && !note.deletedAt && !note.archivedAt && isBlank(note, useScheduleStore.getState().courses)) removeNote(activeId)
      })
    }
  }, [activeId, removeNote])

  // Sync moved the student from a note to their own copy of it. If they were writing, they still are, in the same place.
  useEffect(
    () =>
      useUiStore.subscribe((is, was) => {
        const copy = is.selectedNoteId
        if (!copy || copy === was.selectedNoteId || is.noteConflicts[copy] !== was.selectedNoteId) return
        const at = document.activeElement
        if (!at?.closest('[data-note-scroll]')) return
        if (at instanceof HTMLTextAreaElement && at.getAttribute('aria-label') === 'Title') return setOpened({ id: copy, how: 'fresh', titleAt: at.selectionStart })
        carryPlace(was.selectedNoteId!, copy)
        setOpened({ id: copy, how: 'write' })
      }),
    [],
  )

  useEffect(() => {
    const timer = window.setTimeout(() => emptyOldTrash(new Date()), 20_000)
    return () => window.clearTimeout(timer)
  }, [])

  // --- Doing things ---

  /** Opens a note from the list. On a phone that is a step forward, and leaving the note is the step back. */
  const show = (id: string) => {
    const stepping = !wide && noteInAddress() === null
    openNote(id)
    if (stepping) window.history.replaceState(FROM_LIST, '')
  }
  const create = (data: Parameters<typeof addNote>[0] = {}) => {
    if (past) return showToast({ message: `${term.name} is over. Switch to the current term to add a note.` })
    const id = addNote({ courseId: courseOf(shown), ...data })
    if (shown === 'archive' || shown === 'trash') setScope('all')
    else setQuery('')
    setOpened({ id, how: 'fresh' })
    show(id)
  }
  const duplicate = (note: Note) => {
    const id = addNote({ title: `${noteTitle(note)} copy`.slice(0, 120), body: note.body, courseId: note.courseId, sessionId: note.sessionId, sessionDate: note.sessionDate, ...(canFile && note.taskId ? { taskId: note.taskId } : {}) })
    openNote(id)
  }
  const sorry = (err: unknown, fallbackText: string) => showToast({ message: err instanceof Error && /^(PdfRefused|ChdocError)$/.test(err.name) ? err.message : fallbackText })
  /** Changes to a handwritten notebook: saved on this device, then the list is read again. */
  const onInk = (job: (db: NonNullable<typeof ink.db>) => Promise<unknown>, done?: () => void) => {
    if (!ink.db) return
    job(ink.db)
      .then(() => ink.refresh())
      .then(done)
      .catch(() => showToast({ message: 'That change could not be saved on this device. Nothing was changed.' }))
  }
  const open = (e: Entry) => {
    if (e.kind === 'ink') {
      if (e.deletedAt === null) openDocument(e.id)
      return
    }
    show(e.id)
  }

  const actions: EntryActions = {
    open: (e) => {
      setOpened(null)
      open(e)
    },
    edit: (e) => {
      setOpened({ id: e.id, how: 'write' })
      open(e)
      // Already open: nothing remounts, so put the cursor in it here.
      if (e.id === activeId) document.querySelector<HTMLElement>('[data-note-scroll] [aria-label="Note text"]')?.focus()
    },
    rename: (e, title) => {
      if (e.kind === 'ink') return onInk((db) => registry.renameDoc(db, e.id, title))
      const was = notes.find((n) => n.id === e.id)?.title ?? ''
      updateNote(e.id, { title })
      followRename(e.id, was, title)
    },
    pin: (e) => (e.kind === 'ink' ? onInk((db) => registry.setFavourite(db, e.id, !e.pinned)) : updateNote(e.id, { pinned: e.pinned ? null : true })),
    duplicate: (e) => {
      const note = notes.find((n) => n.id === e.id)
      if (note) duplicate(note)
    },
    move: (e, to) => {
      if (to === e.courseId) return
      if (e.kind === 'note') return moveNote(e.id, to, true)
      onInk(
        (db) => registry.setSubject(db, e.id, to ?? null),
        () => showToast({ message: to ? `Moved to ${courseMap.get(to)?.code ?? 'its course'}.` : 'Moved out of its course.', undo: () => onInk((db) => registry.fileDoc(db, e.id, { subjectId: e.courseId, folderId: e.doc?.folderId })) }),
      )
    },
    archive: (e) => {
      if (e.kind === 'note') return archiveNote(e.id, !e.archived)
      onInk(
        (db) => registry.archiveDoc(db, e.id, !e.archived),
        () => showToast({ message: e.archived ? 'Moved back to your notes.' : 'Archived.', undo: () => onInk((db) => registry.archiveDoc(db, e.id, e.archived)) }),
      )
    },
    trash: (e) => {
      if (e.kind === 'note') return trashNote(e.id)
      onInk(
        (db) => registry.trashDoc(db, e.id, true),
        () => showToast({ message: 'Moved to Trash.', undo: () => onInk((db) => registry.trashDoc(db, e.id, false)) }),
      )
    },
    restore: (e) => (e.kind === 'ink' ? onInk((db) => registry.trashDoc(db, e.id, false)) : updateNote(e.id, { deletedAt: null })),
    erase: (e) => (e.kind === 'ink' ? onInk((db) => registry.purgeDoc(db, e.id)) : removeNote(e.id)),
    backup: (e) => void saveBackup(e.id, e.title).catch(() => showToast({ message: 'The backup could not be made. Your notebook is unchanged.' })),
  }

  const emptyTrash = () => {
    const gone = entries.filter((e) => e.deletedAt !== null)
    for (const e of gone) if (e.kind === 'note' && notes.find((n) => n.id === e.id)?.deletedAt) removeNote(e.id)
    const docs = gone.filter((e) => e.kind === 'ink')
    if (docs.length)
      onInk(async (db) => {
        for (const d of docs) await registry.purgeDoc(db, d.id)
      })
  }

  // --- Keys ---

  const onKey = useEffectEvent((e: globalThis.KeyboardEvent) => {
    if (e.defaultPrevented || e.isComposing || document.querySelector('[aria-modal="true"], [role="menu"]')) return
    const key = e.key.toLowerCase()
    const field = (e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]')
    const command = e.ctrlKey || e.metaKey
    const take = (run: () => void) => {
      e.preventDefault()
      e.stopPropagation()
      run()
    }
    if (!command && !e.altKey && !e.shiftKey && !field) {
      if (key === 'n' && !past) take(() => create())
      else if (key === '/') {
        take(() => {
          setListHidden(false)
          useUiStore.getState().setQuiet(false)
          window.setTimeout(() => searchRef.current?.focus())
        })
      }
      return
    }
    // AltGr arrives as Ctrl+Alt on some keyboards, where it types a letter.
    if (command && e.altKey && key === 'n' && !e.getModifierState('AltGraph') && !past) return take(() => create())
    if (!command || e.altKey || e.shiftKey) return
    if (key === 'k') take(() => setFinding(true))
    else if (key === '\\' && wide) take(() => (quiet ? useUiStore.getState().setQuiet(false) : setListHidden(!listHidden)))
    else if (key === '.' && wide && activeId) take(() => useUiStore.getState().setQuiet(!quiet))
  })
  useEffect(() => {
    // On the document, so "/" finds a note here before the app's own search hears it.
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  // --- The menu that says what to show ---

  const count = (s: Scope) => {
    const n = entries.filter((e) => inScope(e, s)).length
    return n ? String(n) : undefined
  }
  const pick = (s: Scope) => ({ checked: shown === s, hint: count(s), onSelect: () => setScope(s) })
  const scopeMenu: MenuEntry[] = [
    { label: 'All notes', icon: NotebookText, ...pick('all') },
    ...courses.map((c): MenuEntry => ({ label: c.code, dot: c.color, ...pick(`course:${c.id}`) })),
    { label: 'General', icon: Inbox, ...pick('general') },
    'line',
    { label: 'Archive', icon: Archive, ...pick('archive') },
    { label: 'Trash', icon: Trash2, ...pick('trash') },
    ...(workspace.terms.length > 1
      ? [
          { heading: 'Term' },
          ...workspace.terms.map((t) => ({ label: t.name, icon: CalendarDays, checked: t.id === term.id, hint: t.id === workspace.active ? 'Now' : t.past ? 'Past' : undefined, onSelect: () => browse(t.id) })),
        ]
      : []),
  ]
  const scopeName = shown === 'all' ? (past ? term.name : 'All notes') : shown === 'general' ? 'General' : shown === 'archive' ? 'Archive' : shown === 'trash' ? 'Trash' : (courseMap.get(courseOf(shown)!)?.code ?? 'All notes')
  const upcoming = past || courseOf(shown) ? null : classNow(now, sessions, notes)

  // A note from a past term, or in Trash, is for reading.
  const activeCourse = active ? courseMap.get(active.courseId ?? '') : undefined
  const activeTerm = workspace.terms.find((t) => t.id === termOf(active?.courseId))
  const trashed = !!active?.deletedAt
  const locked = !active
    ? undefined
    : trashed
      ? { text: 'In Trash.', action: 'Put back', onAction: () => updateNote(active.id, { deletedAt: null }) }
      : activeTerm?.past
        ? {
            text: `From ${activeTerm.name}.`,
            action: 'Copy to this term',
            onAction: () => {
              // Its course ended with its term, so the copy starts as a general note.
              const id = addNote({ title: active.title, body: active.body })
              browse(workspace.active)
              openNote(id)
            },
          }
        : undefined

  const back = () => {
    useUiStore.getState().selectNote(null)
    window.setTimeout(() => focusRow(activeId))
  }
  // With no note open there is nothing to make room for, and no button to bring the list back with.
  const listShown = wide ? !active || (!listHidden && !quiet) : !chosen
  const noteShown = wide || !!chosen

  return (
    <div className="nbk-shell" data-list={listShown ? 'shown' : 'hidden'}>
      {listShown ? (
        <NoteList
          scope={shown}
          scopeName={scopeName}
          scopeMenu={scopeMenu}
          groups={groups}
          query={query}
          terms={terms}
          onQuery={setQuery}
          searchRef={searchRef}
          activeId={wide ? activeId : undefined}
          courses={courses}
          courseMap={courseMap}
          now={now}
          db={ink.db}
          ink={ink}
          canWrite={!past}
          canFile={canFile}
          upcoming={upcoming && { ...upcoming, course: courseMap.get(upcoming.session.courseId) }}
          onStartClass={(s) => {
            openNoteForSession(s, now)
            const id = useUiStore.getState().selectedNoteId
            if (id) setOpened({ id, how: 'fresh' })
          }}
          onNew={() => create()}
          onNewInk={(kind) => void newInk({ subjectId: courseOf(shown) }, kind).catch((e) => sorry(e, 'It could not be made on this device.'))}
          onPdf={(f) => void importPdf(f, { subjectId: courseOf(shown) }).catch((e) => sorry(e, 'That PDF could not be opened. Nothing was added.'))}
          onBackup={(f) =>
            void restoreBackup(f).then(
              (title) => showToast({ message: `Added “${title}”.` }),
              (e) => sorry(e, 'That file could not be added. Nothing was changed.'),
            )
          }
          onEmptyTrash={emptyTrash}
          actions={actions}
        />
      ) : null}
      {noteShown ? (
        active ? (
          <div key={active.id} className={wide ? 'min-h-0 min-w-0' : 'nbk-enter min-h-0 min-w-0'}>
            <NoteView
              note={active}
              owner={ink.owner ?? 'none'}
              fresh={opened?.id === active.id && opened.how === 'fresh'}
              titleAt={opened?.id === active.id ? opened.titleAt : undefined}
              writing={opened?.id === active.id && opened.how === 'write'}
              phone={!wide}
              readOnly={!!locked}
              locked={locked}
              courses={courses}
              course={activeCourse}
              sessions={sessions}
              tasks={tasks}
              canFile={canFile}
              now={now}
              listHidden={listHidden}
              onToggleList={() => setListHidden(!listHidden)}
              onBack={back}
              onEscape={() => {
                if (quiet) useUiStore.getState().setQuiet(false)
                else if (listShown) focusRow(active.id)
                else (document.activeElement as HTMLElement | null)?.blur()
              }}
              onFindNote={() => setFinding(true)}
              onNewNamed={(title) => create({ title, courseId: active.courseId })}
              onDuplicate={() => duplicate(active)}
            />
          </div>
        ) : (
          <div className="grid place-items-center p-8 text-sm text-faint">{terms.length ? null : past ? 'Nothing here.' : 'Press N to start a note.'}</div>
        )
      ) : null}
      {finding ? (
        <QuickFind
          notes={notes.filter((n) => !n.deletedAt)}
          ink={inkEntries.filter((e) => e.deletedAt === null)}
          courses={courseMap}
          onOpen={(e) => {
            // It may live in another term.
            const t = termOf(e.courseId)
            if (t && t !== term.id) browse(t)
            setOpened({ id: e.id, how: 'write' })
            open(e)
          }}
          onNew={past ? undefined : (title) => create({ title })}
          onClose={() => setFinding(false)}
        />
      ) : null}
    </div>
  )
}
