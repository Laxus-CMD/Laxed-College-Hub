import {
  Archive,
  ArchiveRestore,
  ChevronDown,
  Copy,
  Download,
  Ellipsis,
  FileText,
  FileUp,
  FolderInput,
  NotebookPen,
  Pencil,
  PenLine,
  Pin,
  PinOff,
  Plus,
  Search,
  SquarePen,
  Trash2,
  Undo2,
  X,
} from 'lucide-react'
import { useRef, useState, type KeyboardEvent, type MouseEvent, type RefObject } from 'react'
import { Button, IconButton } from '@/components/ui/Button'
import { Menu, type MenuEntry } from '@/components/ui/Menu'
import type { PopoverAnchor } from '@/components/ui/placeNear'
import { Preview } from '@/docs/Preview'
import type { Db } from '@/docs/db'
import { cn } from '@/lib/cn'
import { plural } from '@/lib/time'
import { TRASH_DAYS } from '@/store/actions'
import type { ClassSession, Course } from '@/types'
import { courseOf, highlight, shortWhen, type Entry, type Group, type Scope } from './model'

/** Everything a row can do, whichever kind of note it is. */
export interface EntryActions {
  open: (e: Entry) => void
  /** Opens it and puts the cursor in the text. */
  edit: (e: Entry) => void
  rename: (e: Entry, title: string) => void
  pin: (e: Entry) => void
  duplicate?: (e: Entry) => void
  move: (e: Entry, courseId: string | undefined) => void
  archive: (e: Entry) => void
  trash: (e: Entry) => void
  restore: (e: Entry) => void
  /** Deletes for good. */
  erase: (e: Entry) => void
  backup: (e: Entry) => void
}

export interface Row extends Entry {
  snippet?: string
}

interface Props {
  scope: Scope
  scopeName: string
  scopeMenu: MenuEntry[]
  groups: (Omit<Group, 'entries'> & { entries: Row[] })[]
  query: string
  terms: string[]
  onQuery: (q: string) => void
  searchRef: RefObject<HTMLInputElement | null>
  activeId: string | undefined
  courses: Course[]
  courseMap: Map<string, Course>
  now: Date
  db: Db | null
  /** Past terms are for reading. */
  canWrite: boolean
  /** Pinning, archiving and Trash need a server that can remember them. */
  canFile: boolean
  upcoming: { session: ClassSession; minutes: number; course: Course | undefined } | null
  onStartClass: (session: ClassSession) => void
  onNew: () => void
  onNewInk: () => void
  onPdf: (file: File) => void
  onBackup: (file: File) => void
  onEmptyTrash: () => void
  actions: EntryActions
}

const rowId = (id: string) => `note-row-${id}`
export const focusRow = (id: string | undefined): void => {
  const el = (id && document.getElementById(rowId(id))) || document.querySelector<HTMLElement>('[data-note-row]')
  el?.focus()
}

export function NoteList({ searchRef, ...p }: Props) {
  const [menu, setMenu] = useState<{ anchor: PopoverAnchor; kind: 'scope' | 'new' } | { anchor: PopoverAnchor; kind: 'entry' | 'move'; entry: Entry } | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [erasing, setErasing] = useState<'all' | string | null>(null)
  const pdf = useRef<HTMLInputElement>(null)
  const backup = useRef<HTMLInputElement>(null)
  const total = p.groups.reduce((n, g) => n + g.entries.length, 0)
  const close = () => setMenu(null)

  const entryMenu = (e: Entry, anchor: PopoverAnchor): MenuEntry[] => {
    if (e.deletedAt !== null) {
      return [
        { label: 'Put back', icon: Undo2, onSelect: () => p.actions.restore(e) },
        { label: 'Delete now', icon: Trash2, danger: true, onSelect: () => setErasing(e.id) },
      ]
    }
    const ink = e.kind === 'ink'
    const file = ink || p.canFile
    return [
      ...(file ? [{ label: e.pinned ? 'Unpin' : 'Pin', icon: e.pinned ? PinOff : Pin, onSelect: () => p.actions.pin(e) }] : []),
      { label: 'Rename', keys: 'F2', icon: Pencil, onSelect: () => setRenaming(e.id) },
      { label: 'Move to course', icon: FolderInput, onSelect: () => setMenu({ anchor, kind: 'move', entry: e }) },
      ...(!ink && p.actions.duplicate ? [{ label: 'Duplicate', icon: Copy, onSelect: () => p.actions.duplicate?.(e) }] : []),
      ...(ink ? [{ label: 'Save a backup file', icon: Download, onSelect: () => p.actions.backup(e) }] : []),
      'line',
      ...(file ? [{ label: e.archived ? 'Move back to notes' : 'Archive', icon: e.archived ? ArchiveRestore : Archive, onSelect: () => p.actions.archive(e) }] : []),
      { label: file ? 'Move to Trash' : 'Delete', icon: Trash2, danger: true, onSelect: () => p.actions.trash(e) },
    ]
  }

  const openEntryMenu = (e: Entry, anchor: PopoverAnchor) => {
    if (p.canWrite || e.deletedAt !== null) setMenu({ anchor, kind: 'entry', entry: e })
  }

  const onRowKey = (ev: KeyboardEvent, e: Entry) => {
    if (ev.target !== ev.currentTarget) return
    const step = ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowUp' ? -1 : 0
    if (step) {
      ev.preventDefault()
      const rows = [...document.querySelectorAll<HTMLElement>('[data-note-row]')]
      const next = rows[rows.indexOf(ev.currentTarget as HTMLElement) + step]
      if (next) next.focus()
      else if (step < 0) searchRef.current?.focus()
    } else if (ev.key === 'Enter') {
      ev.preventDefault()
      p.actions.edit(e)
    } else if (ev.key === 'F2' && p.canWrite && e.deletedAt === null) {
      ev.preventDefault()
      setRenaming(e.id)
    } else if (ev.key === 'Delete' && p.canWrite && e.deletedAt === null) {
      ev.preventDefault()
      const rows = [...document.querySelectorAll<HTMLElement>('[data-note-row]')]
      const at = rows.indexOf(ev.currentTarget as HTMLElement)
      ;(rows[at + 1] ?? rows[at - 1] ?? searchRef.current)?.focus()
      p.actions.trash(e)
    } else if (ev.key === 'ContextMenu' || (ev.key === 'F10' && ev.shiftKey)) {
      ev.preventDefault()
      openEntryMenu(e, ev.currentTarget as HTMLElement)
    }
  }

  return (
    <section aria-label="Notes" className="flex h-full min-w-0 flex-col">
      <div className="flex items-center gap-1 px-4 pt-[max(14px,env(safe-area-inset-top))] pb-2 lg:pt-4">
        <h1 className="min-w-0 flex-1">
          <button
            type="button"
            aria-haspopup="menu"
            aria-label={`${p.scopeName}. Choose what to show`}
            onClick={(e) => setMenu({ anchor: e.currentTarget, kind: 'scope' })}
            className="-ml-2 flex max-w-full cursor-pointer items-center gap-1 rounded-xl px-2 py-1 text-[19px] font-semibold tracking-[-0.02em] hover:bg-fill"
          >
            <span className="truncate">{p.scopeName}</span>
            <ChevronDown className="size-4 shrink-0 text-faint" aria-hidden="true" />
          </button>
        </h1>
        {p.canWrite && p.scope !== 'trash' ? (
          <>
            <IconButton label="More ways to start" aria-haspopup="menu" onClick={(e) => setMenu({ anchor: e.currentTarget, kind: 'new' })}>
              <Ellipsis className="size-[18px]" aria-hidden="true" />
            </IconButton>
            <IconButton label="New note (N)" onClick={p.onNew} className="text-accent hover:text-accent">
              <SquarePen className="size-[19px]" aria-hidden="true" />
            </IconButton>
          </>
        ) : null}
        {p.scope === 'trash' && total > 0 && !p.query ? (
          erasing === 'all' ? (
            <Button
              size="sm"
              variant="destructive"
              autoFocus
              onBlur={() => setErasing(null)}
              onClick={() => {
                setErasing(null)
                p.onEmptyTrash()
              }}
            >
              Delete {plural(total, 'note')} for good
            </Button>
          ) : (
            <Button size="sm" variant="subtle" onClick={() => setErasing('all')}>
              Empty
            </Button>
          )
        ) : null}
      </div>

      <div className="relative px-4 pb-2">
        <Search className="pointer-events-none absolute top-[calc(50%-4px)] left-7 size-4 -translate-y-1/2 text-faint" aria-hidden="true" />
        <input
          ref={searchRef}
          type="text"
          role="searchbox"
          enterKeyHint="search"
          aria-label={`Search ${p.scopeName}`}
          placeholder="Search"
          value={p.query}
          onChange={(e) => p.onQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'Enter') {
              e.preventDefault()
              focusRow(undefined)
            } else if (e.key === 'Escape') {
              if (p.query) p.onQuery('')
              else e.currentTarget.blur()
            }
          }}
          className="h-9 w-full rounded-xl bg-fill pr-9 pl-9 text-sm outline-none placeholder:text-faint focus:ring-2 focus:ring-accent-fill/50 pointer-coarse:h-11 pointer-coarse:text-base"
        />
        {p.query ? (
          <IconButton label="Clear search" onClick={() => p.onQuery('')} className="absolute top-[calc(50%-4px)] right-5 size-7 -translate-y-1/2">
            <X className="size-3.5" aria-hidden="true" />
          </IconButton>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-6 max-lg:pb-[calc(80px+env(safe-area-inset-bottom))]">
        {p.upcoming && p.canWrite && !p.query && p.scope !== 'trash' && p.scope !== 'archive' ? (
          <button
            type="button"
            onClick={() => p.onStartClass(p.upcoming!.session)}
            className="mb-1 flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 text-left text-sm hover:bg-fill"
          >
            <i className="size-2 shrink-0 rounded-full" style={{ background: p.upcoming.course?.color }} />
            <span className="min-w-0 flex-1 truncate">
              <span className="font-medium">{p.upcoming.course?.code ?? 'Class'}</span>{' '}
              <span className="text-muted">{p.upcoming.minutes ? `in ${p.upcoming.minutes} min` : 'now'}</span>
            </span>
            <span className="shrink-0 text-[13px] font-medium text-accent">Start note</span>
          </button>
        ) : null}

        {total === 0 ? <Empty {...p} /> : null}

        {p.groups.map((g) => (
          <div key={g.label || 'all'} role="group" aria-label={g.label || p.scopeName}>
            {g.label ? <h2 className="sticky top-0 z-[1] bg-surface px-3 pt-3 pb-1 text-xs font-medium text-faint">{g.label}</h2> : null}
            <ul>
              {g.entries.map((e) => {
                const course = p.courseMap.get(e.courseId ?? '')
                const active = p.activeId === e.id
                const bits = p.terms
                if (renaming === e.id)
                  return (
                    <li key={e.id}>
                      <RenameField
                        title={e.title}
                        onDone={(title) => {
                          setRenaming(null)
                          if (title !== null && title !== e.title) p.actions.rename(e, title)
                          window.setTimeout(() => document.getElementById(rowId(e.id))?.focus())
                        }}
                      />
                    </li>
                  )
                return (
                  <li key={e.id} className="nbk-row group relative">
                    <button
                      type="button"
                      id={rowId(e.id)}
                      data-note-row
                      aria-current={active ? 'true' : undefined}
                      onClick={() => p.actions.open(e)}
                      onDoubleClick={() => p.canWrite && e.deletedAt === null && setRenaming(e.id)}
                      onKeyDown={(ev) => onRowKey(ev, e)}
                      onContextMenu={(ev: MouseEvent) => {
                        ev.preventDefault()
                        const { clientX: left, clientY: top } = ev
                        openEntryMenu(e, left || top ? { getBoundingClientRect: () => ({ top, bottom: top, left, right: left }) } : (ev.currentTarget as HTMLElement))
                      }}
                      className={cn('flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left select-none focus-visible:-outline-offset-2', active ? 'bg-fill-strong' : 'hover:bg-fill')}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          {e.kind === 'ink' ? <PenLine className="size-3.5 shrink-0 text-faint" aria-label="Handwritten" /> : null}
                          <span className="truncate text-[14.5px] font-medium">
                            <Marked text={e.title} terms={bits} />
                          </span>
                        </span>
                        <span className="mt-0.5 flex items-center gap-1.5 text-[13px] text-muted">
                          {course ? (
                            <>
                              <i className="size-1.5 shrink-0 rounded-full" style={{ background: course.color }} />
                              <span className="sr-only">{course.code}, </span>
                            </>
                          ) : null}
                          <span className="shrink-0 tabular-nums">{e.deletedAt !== null ? leftIn(e.deletedAt, p.now) : shortWhen(e.at, p.now)}</span>
                          <span className="truncate text-faint">
                            <Marked text={e.snippet ?? e.preview} terms={bits} />
                          </span>
                        </span>
                      </span>
                      {e.kind === 'ink' && p.db && e.doc ? (
                        <span className="nbk-thumb">
                          <Preview key={e.at} db={p.db} docId={e.id} pageId={e.doc.pageOrder[e.doc.current] ?? e.doc.pageOrder[0]} />
                        </span>
                      ) : null}
                    </button>
                    {p.canWrite || e.deletedAt !== null ? (
                      <IconButton
                        label={`Options for ${e.title}`}
                        aria-haspopup="menu"
                        tabIndex={-1}
                        onClick={(ev) => openEntryMenu(e, ev.currentTarget)}
                        className="absolute top-1/2 right-2 -translate-y-1/2 bg-surface opacity-0 shadow-thumb group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:hidden"
                      >
                        <Ellipsis className="size-4" aria-hidden="true" />
                      </IconButton>
                    ) : null}
                    {erasing === e.id ? (
                      <div className="flex items-center gap-2 px-3 pb-2.5">
                        <Button
                          size="sm"
                          variant="destructive"
                          autoFocus
                          onClick={() => {
                            setErasing(null)
                            p.actions.erase(e)
                          }}
                        >
                          Delete for good
                        </Button>
                        <Button size="sm" onClick={() => setErasing(null)}>
                          Keep
                        </Button>
                      </div>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </div>

      <input
        ref={pdf}
        type="file"
        accept="application/pdf"
        hidden
        aria-label="Import PDF"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) p.onPdf(f)
        }}
      />
      <input
        ref={backup}
        type="file"
        accept=".chdoc,application/zip"
        hidden
        aria-label="Add from a backup file"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) p.onBackup(f)
        }}
      />

      {menu?.kind === 'scope' ? <Menu anchor={menu.anchor} label="Show" entries={p.scopeMenu} onClose={close} /> : null}
      {menu?.kind === 'new' ? (
        <Menu
          anchor={menu.anchor}
          label="New"
          onClose={close}
          footer="Handwriting stays on this device. Save a backup file to keep a copy."
          entries={[
            { label: 'Typed note', keys: 'N', icon: NotebookPen, onSelect: p.onNew },
            { label: 'Handwritten notebook', icon: PenLine, onSelect: p.onNewInk },
            { label: 'Write on a PDF', icon: FileText, onSelect: () => pdf.current?.click() },
            { label: 'Add from a backup file', icon: FileUp, onSelect: () => backup.current?.click() },
          ]}
        />
      ) : null}
      {menu?.kind === 'entry' ? <Menu key={menu.entry.id} anchor={menu.anchor} label={menu.entry.title} entries={entryMenu(menu.entry, menu.anchor)} onClose={close} /> : null}
      {menu?.kind === 'move' ? (
        <Menu
          key={`move-${menu.entry.id}`}
          anchor={menu.anchor}
          label="Move to course"
          onClose={close}
          entries={[
            { label: 'No course', checked: !menu.entry.courseId, onSelect: () => p.actions.move(menu.entry, undefined) },
            ...p.courses.map((c) => ({ label: c.code, dot: c.color, checked: menu.entry.courseId === c.id, onSelect: () => p.actions.move(menu.entry, c.id) })),
          ]}
        />
      ) : null}
    </section>
  )
}

const leftIn = (deletedAt: number, now: Date) => {
  const days = Math.max(0, Math.ceil(TRASH_DAYS - (now.getTime() - deletedAt) / 86_400_000))
  return days <= 1 ? 'Last day' : `${days} days left`
}

function Marked({ text, terms }: { text: string; terms: string[] }) {
  if (!terms.length) return <>{text}</>
  return (
    <>
      {highlight(text, terms).map((p, i) =>
        p.hit ? (
          <mark key={i} className="rounded-[3px] bg-warn/30 text-inherit">
            {p.text}
          </mark>
        ) : (
          p.text
        ),
      )}
    </>
  )
}

function RenameField({ title, onDone }: { title: string; onDone: (title: string | null) => void }) {
  const done = useRef(false)
  const finish = (value: string | null) => {
    if (done.current) return
    done.current = true
    onDone(value)
  }
  return (
    <input
      autoFocus
      aria-label="Note name"
      defaultValue={title}
      maxLength={120}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={(e) => finish(e.currentTarget.value.trim() || null)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') finish(e.currentTarget.value.trim() || null)
        if (e.key === 'Escape') finish(null)
      }}
      className="my-0.5 h-[54px] w-full rounded-xl bg-fill px-3 text-[14.5px] font-medium ring-2 ring-accent-fill/60 outline-none pointer-coarse:text-base"
    />
  )
}

function Empty({ scope, query, canWrite, onNew }: Pick<Props, 'scope' | 'query' | 'canWrite' | 'onNew'>) {
  if (query) return <p className="px-3 py-6 text-sm text-muted">Nothing found for “{query.trim()}”.</p>
  if (scope === 'trash') return <p className="px-3 py-6 text-sm text-muted">Trash is empty.</p>
  if (scope === 'archive') return <p className="px-3 py-6 text-sm text-muted">Nothing is archived.</p>
  return (
    <div className="px-3 py-6">
      <p className="text-sm text-muted">{courseOf(scope) ? 'No notes for this course yet.' : 'No notes yet.'}</p>
      {canWrite ? (
        <Button variant="tinted" size="sm" className="mt-3" onClick={onNew}>
          <Plus className="size-4" aria-hidden="true" />
          New note
        </Button>
      ) : null}
    </div>
  )
}
