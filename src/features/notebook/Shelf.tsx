import { ChevronLeft, Download, FileText, FileUp, Folder as FolderIcon, FolderInput, FolderPlus, Inbox, Palette, Pencil, Pin, PinOff, Plus, Trash2 } from 'lucide-react'
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Button, IconButton } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Menu, type MenuEntry } from '@/components/ui/Menu'
import type { PopoverAnchor } from '@/components/ui/placeNear'
import type { Db, DocKind, DocMeta } from '@/docs/db'
import * as registry from '@/docs/registry'
import { morph, openFrom, type Named } from '@/lib/morph'
import { folderInAddress } from '@/lib/route'
import { useNow } from '@/lib/useNow'
import { useScheduleStore as useTermSchedule } from '@/store/scoped'
import { useTerm } from '@/store/terms'
import { useUiStore } from '@/store/useUiStore'
import { importPdf, newInk, restoreBackup, saveBackup, useInk, useTermOf, type Place } from './ink'
import { PlaceTabs } from './PlaceTabs'
import { foldersOf, type Folder } from './shelfModel'
import { FolderCard, FolderDialog, FolderGlyph, KindPicker, NotebookTile } from './ShelfParts'
import './shelf.css'

const RECENT = 6
const onShelf = () => /^#\/?notebooks(\/|$)/.test(window.location.hash)

/** What moves between a folder on the shelf and the same folder opened: its front, and the sheets looking out of it. */
const closed = (f: Folder): Named[] => {
  const el = document.querySelector(`[data-folder="${CSS.escape(f.key)}"]`)
  return [['front', el?.querySelector('.fld-front')], ...f.docs.slice(0, 3).map((d): Named => [d.id, el?.querySelector(`[data-paper="${CSS.escape(d.id)}"]`)])]
}
const opened = (f: Folder): Named[] => [['front', document.querySelector('.shf-head .fld-front')], ...f.docs.slice(0, 3).map((d): Named => [d.id, document.querySelector(`[data-sheet="${CSS.escape(d.id)}"]`)])]

type Open = { menu: 'doc' | 'move'; doc: DocMeta; anchor: PopoverAnchor } | { menu: 'folder'; folder: Folder; anchor: PopoverAnchor }

/** Notebooks and whiteboards in folders: one for every course, and any the student makes. */
export default function Shelf() {
  const now = useNow(30_000).getTime()
  const term = useTerm()
  const past = !!term.past
  const { courses } = useTermSchedule()
  const termOf = useTermOf()
  const ink = useInk()
  const showToast = useUiStore((s) => s.showToast)
  const [key, setKey] = useState(folderInAddress)
  const going = useRef(key)
  const [menu, setMenu] = useState<Open | null>(null)
  const [dialog, setDialog] = useState<'new' | 'folder' | { edit: Folder } | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [making, setMaking] = useState(false)
  const pdf = useRef<HTMLInputElement>(null)
  const backup = useRef<HTMLInputElement>(null)

  const folders = useMemo(() => foldersOf(ink.docs, courses, ink.folders, termOf, term.id), [ink.docs, ink.folders, courses, termOf, term.id])
  const shown = folders.filter((f) => f.kind !== 'general' || f.docs.length)
  const open = folders.find((f) => f.key === key)
  const recent = useMemo(() => folders.flatMap((f) => f.docs.map((d) => ({ d, color: f.color }))).sort((a, b) => b.d.lastOpenedAt - a.d.lastOpenedAt).slice(0, RECENT), [folders])
  const place: Place = open?.place ?? {}

  // --- Opening and closing a folder ---

  /** Goes to the folder the address names, with the sheets moving out of it or back in. */
  const follow = useEffectEvent((still?: boolean) => {
    const next = folderInAddress()
    // Back is told twice, as a step in history and as a new address, before the first has been shown.
    if (!onShelf() || next === going.current) return
    going.current = next
    const to = folders.find((f) => f.key === next)
    const change = () => {
      flushSync(() => setKey(next))
      window.scrollTo({ top: 0 })
      // The keyboard goes along: into the folder, or back to it.
      const el = to ? document.querySelector<HTMLElement>('.shf-head h1') : document.querySelector<HTMLElement>(`[data-folder="${CSS.escape(key ?? '')}"] button`)
      el?.focus({ preventScroll: true })
    }
    if (still) change()
    else if (to && !open) morph(closed(to), change, () => opened(to))
    else if (open && !to) morph(opened(open), change, () => closed(open))
    else change()
  })
  useEffect(() => {
    const onAddress = (e: Event) => follow((e as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition)
    window.addEventListener('popstate', onAddress)
    window.addEventListener('hashchange', onAddress)
    window.addEventListener('shelf', onAddress)
    return () => {
      window.removeEventListener('popstate', onAddress)
      window.removeEventListener('hashchange', onAddress)
      window.removeEventListener('shelf', onAddress)
    }
  }, [])
  const go = (f: Folder) => {
    window.history.pushState({ fromShelf: true }, '', `#notebooks/${f.key}`)
    window.dispatchEvent(new Event('shelf'))
  }
  const leave = () => {
    if ((window.history.state as { fromShelf?: boolean } | null)?.fromShelf) return window.history.back()
    window.history.replaceState(null, '', '#notebooks')
    window.dispatchEvent(new Event('shelf'))
  }

  // The editors are fetched while the student looks around, so a notebook opens at once.
  useEffect(() => {
    const timer = window.setTimeout(() => void Promise.all([import('@/docs/DocPage'), import('@/docs/Whiteboard')]).catch(() => {}), 500)
    return () => window.clearTimeout(timer)
  }, [])

  // --- Doing things ---

  const sorry = (err: unknown, or: string) => showToast({ message: err instanceof Error && /^(PdfRefused|ChdocError)$/.test(err.name) ? err.message : or })
  const run = (job: (db: Db) => Promise<unknown>, done?: () => void) => {
    if (!ink.db) return
    job(ink.db)
      .then(() => ink.refresh())
      .then(done)
      .catch(() => showToast({ message: 'That change could not be saved on this device. Nothing was changed.' }))
  }
  const make = (kind: DocKind) => {
    if (making) return
    setMaking(true)
    newInk(place, kind)
      .then(() => setDialog(null))
      .catch((e) => sorry(e, 'It could not be made on this device.'))
      .finally(() => setMaking(false))
  }
  const file = (d: DocMeta, f: Folder) => {
    const from = { subjectId: d.subjectId, folderId: d.folderId }
    run(
      (db) => registry.fileDoc(db, d.id, f.place),
      () => showToast({ message: `Moved to ${f.name}.`, undo: () => run((db) => registry.fileDoc(db, d.id, from)) }),
    )
  }
  const trash = (d: DocMeta) =>
    run(
      (db) => registry.trashDoc(db, d.id, true),
      () => showToast({ message: 'Moved to Trash.', undo: () => run((db) => registry.trashDoc(db, d.id, false)) }),
    )
  const removeFolder = (f: Folder) => {
    const row = f.row
    if (!row) return
    if (open?.key === f.key) leave()
    run(
      (db) => registry.deleteFolder(db, row.id),
      () => showToast({ message: f.docs.length ? 'Folder deleted. What was in it is in General.' : 'Folder deleted.', undo: () => run((db) => registry.saveFolder(db, row)) }),
    )
  }

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('[aria-modal="true"], [role="menu"]')) return
    if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]')) return
    if (e.key.toLowerCase() === 'n' && !past) {
      e.preventDefault()
      setDialog('new')
    } else if (e.key === 'Escape' && open) leave()
  })
  useEffect(() => {
    const press = (e: KeyboardEvent) => onKey(e)
    document.addEventListener('keydown', press)
    return () => document.removeEventListener('keydown', press)
  }, [])

  const docMenu = (d: DocMeta, anchor: PopoverAnchor): MenuEntry[] => [
    { label: d.favourite ? 'Unpin' : 'Pin', icon: d.favourite ? PinOff : Pin, onSelect: () => run((db) => registry.setFavourite(db, d.id, !d.favourite)) },
    { label: 'Rename', icon: Pencil, onSelect: () => setRenaming(d.id) },
    { label: 'Move to folder', icon: FolderInput, onSelect: () => setMenu({ menu: 'move', doc: d, anchor }) },
    { label: 'Save a backup file', icon: Download, onSelect: () => void saveBackup(d.id, d.title).catch((e) => sorry(e, 'The backup could not be made. Your notebook is unchanged.')) },
    'line',
    { label: 'Move to Trash', icon: Trash2, danger: true, onSelect: () => trash(d) },
  ]
  const home = (d: DocMeta) => folders.find((f) => f.docs.includes(d))

  const tile = (d: DocMeta, color: string) => (
    <NotebookTile
      key={d.id}
      doc={d}
      color={color}
      db={ink.db}
      now={now}
      renaming={renaming === d.id}
      onOpen={() => openFrom(d.id)}
      onMenu={(anchor) => setMenu({ menu: 'doc', doc: d, anchor })}
      onRename={(title) => {
        setRenaming(null)
        if (title && title !== d.title) run((db) => registry.renameDoc(db, d.id, title))
      }}
    />
  )
  const empty = ink.status === 'ready' && ink.docs.length === 0

  return (
    <div className="shf">
      <div className="mb-7 flex items-center justify-between gap-3">
        <PlaceTabs at="notebooks" />
        {past ? null : (
          <div className="flex items-center gap-1.5">
            {open ? null : (
              <IconButton label="New folder" onClick={() => setDialog('folder')} disabled={!ink.db}>
                <FolderPlus className="size-[18px]" aria-hidden="true" />
              </IconButton>
            )}
            <Button variant="primary" onClick={() => setDialog('new')} title="N">
              <Plus className="size-4" aria-hidden="true" />
              New
            </Button>
          </div>
        )}
      </div>

      {ink.status === 'failed' ? (
        <div role="alert" className="mb-6 flex items-center gap-3 rounded-2xl bg-warn/10 px-4 py-3">
          Your notebooks could not be opened. Nothing was deleted.
          <Button size="sm" onClick={ink.retry}>
            Try again
          </Button>
        </div>
      ) : null}

      {open ? (
        <section aria-labelledby="shf-folder">
          <header className="shf-head mb-6 flex items-center gap-2.5">
            <IconButton label="Back to folders" onClick={leave} className="-ml-2">
              <ChevronLeft className="size-5" aria-hidden="true" />
            </IconButton>
            <span className="w-11 shrink-0">
              <FolderGlyph color={open.color} />
            </span>
            <h1 id="shf-folder" tabIndex={-1} className="min-w-0 truncate text-[26px] leading-tight font-semibold tracking-[-0.025em]">
              {open.name}
            </h1>
          </header>
          {open.docs.length ? (
            <div className="shf-grid">{open.docs.map((d) => tile(d, open.color))}</div>
          ) : past ? (
            <p className="text-muted">Nothing in here.</p>
          ) : (
            <div className="max-w-[440px]">
              <KindPicker onPick={make} busy={making} />
            </div>
          )}
        </section>
      ) : (
        <>
          {shown.length ? (
            <section aria-labelledby="shf-folders">
              <h1 id="shf-folders" className="shf-title">
                Folders
              </h1>
              <div className="shf-grid shf-folders">
                {shown.map((f) => (
                  <FolderCard
                    key={f.key}
                    folder={f}
                    db={ink.db}
                    now={now}
                    onOpen={() => go(f)}
                    onMenu={f.kind === 'own' ? (anchor) => setMenu({ menu: 'folder', folder: f, anchor }) : undefined}
                    onDrop={(id) => {
                      const d = ink.docs.find((x) => x.id === id)
                      if (d && home(d) !== f) file(d, f)
                    }}
                  />
                ))}
              </div>
            </section>
          ) : null}
          {recent.length ? (
            <section aria-labelledby="shf-recent" className="mt-10">
              <h2 id="shf-recent" className="shf-title">
                Recent
              </h2>
              <div className="shf-grid">{recent.map(({ d, color }) => tile(d, color))}</div>
            </section>
          ) : empty && !past ? (
            <section aria-label="Start a notebook" className="mt-10 max-w-[440px]">
              <KindPicker onPick={make} busy={making} />
            </section>
          ) : null}
        </>
      )}

      <input
        ref={pdf}
        type="file"
        accept="application/pdf"
        hidden
        aria-label="Import PDF"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          setDialog(null)
          void importPdf(f, place).catch((err) => sorry(err, 'That PDF could not be opened. Nothing was added.'))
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
          if (!f) return
          setDialog(null)
          void restoreBackup(f).then(
            (title) => showToast({ message: `Added “${title}”.` }),
            (err) => sorry(err, 'That file could not be added. Nothing was changed.'),
          )
        }}
      />

      {dialog === 'new' ? (
        <Dialog title="New" onClose={() => setDialog(null)}>
          <KindPicker onPick={make} busy={making} />
          <div className="mt-4 flex flex-wrap justify-center gap-1">
            <Button variant="subtle" size="sm" onClick={() => pdf.current?.click()}>
              <FileText className="size-4" aria-hidden="true" />
              Write on a PDF
            </Button>
            <Button variant="subtle" size="sm" onClick={() => backup.current?.click()}>
              <FileUp className="size-4" aria-hidden="true" />
              From a backup
            </Button>
          </div>
        </Dialog>
      ) : null}
      {dialog === 'folder' ? <FolderDialog onClose={() => setDialog(null)} onSave={(name, color) => run((db) => registry.saveFolder(db, { name, color }))} /> : null}
      {dialog && typeof dialog === 'object' ? <FolderDialog name={dialog.edit.name} color={dialog.edit.color} onClose={() => setDialog(null)} onSave={(name, color) => run((db) => registry.saveFolder(db, { ...dialog.edit.row, name, color }))} /> : null}

      {menu?.menu === 'doc' ? <Menu key={menu.doc.id} anchor={menu.anchor} label={menu.doc.title} entries={docMenu(menu.doc, menu.anchor)} onClose={() => setMenu(null)} /> : null}
      {menu?.menu === 'move' ? (
        <Menu
          key="move"
          anchor={menu.anchor}
          label="Move to folder"
          onClose={() => setMenu(null)}
          entries={folders.map((f) => ({ label: f.name, ...(f.kind === 'general' ? { icon: Inbox } : { dot: f.color }), checked: home(menu.doc) === f, onSelect: () => (home(menu.doc) === f ? undefined : file(menu.doc, f)) }))}
        />
      ) : null}
      {menu?.menu === 'folder' ? (
        <Menu
          key={menu.folder.key}
          anchor={menu.anchor}
          label={menu.folder.name}
          onClose={() => setMenu(null)}
          entries={[
            { label: 'Open', icon: FolderIcon, onSelect: () => go(menu.folder) },
            { label: 'Name and color', icon: Palette, onSelect: () => setDialog({ edit: menu.folder }) },
            'line',
            { label: 'Delete folder', icon: Trash2, danger: true, onSelect: () => removeFolder(menu.folder) },
          ]}
        />
      ) : null}
    </div>
  )
}
