import { ArrowLeft, ChevronDown, ChevronUp, Copy, Download, FileText, Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, IconButton } from '@/components/ui/Button'
import { Input, Select } from '@/components/ui/Field'
import { cn } from '@/lib/cn'
import { navigate } from '@/lib/route'
import { useUiStore } from '@/store/useUiStore'
import type { Db, DocMeta } from './db'
import { History, SPACINGS, TEMPLATES, pageSize, type Page, type Spacing, type Template } from './ink'
import { InkSurface, type InkControls, type Pen } from './InkSurface'
import { InkToolbar } from './InkToolbar'
import { DEFAULT_PEN } from './penDefaults'
import { PaperCanvas } from './PaperCanvas'
import { addPage, duplicatePage, insertPage, insertPages, uid, movePage, removePage, savePage, setCurrentPage } from './pages'
import { describeError } from './errors'
import { useStorageHealth } from './useStorageHealth'
import { useWriterLock } from './useWriterLock'
import { ImageRefused, prepareImage, putAsset } from './assets'
import type { ChdocError as ChdocErrorType } from './chdoc'
import { downloadBlob, fileNameFor } from './download'
import { PdfRefused, readPdf } from './pdf'
import { releasePdf } from './pdfCache'
import { renameDoc } from './registry'

type Status = 'saved' | 'saving' | 'failed'

const PEN_KEY = 'college-hub.pen'
function readPen(): Pen {
  try {
    const v = JSON.parse(localStorage.getItem(PEN_KEY) ?? 'null') as Partial<Pen> | null
    const ok = v && ['pen', 'highlighter', 'eraser'].includes(v.tool as string) && typeof v.color === 'string' && typeof v.size === 'number'
    return ok ? { ...DEFAULT_PEN, ...v } : DEFAULT_PEN
  } catch {
    return DEFAULT_PEN
  }
}
function savePen(p: Pen): void {
  try {
    localStorage.setItem(PEN_KEY, JSON.stringify(p))
  } catch {
    /* the choice just is not remembered */
  }
}

const SPACING_LABEL: Record<Spacing, string> = { compact: 'Compact', normal: 'Normal', wide: 'Wide' }

const TEMPLATE_LABEL: Record<Template, string> = {
  blank: 'Blank',
  lined: 'Lined',
  grid: 'Grid',
  dotted: 'Dotted',
  engineering: 'Engineering',
  cornell: 'Cornell',
}

/**
 * The editor shell (subphase 3.2): title, page rail and page actions around one paper page. Drawing arrives in 3.3.
 *
 * Every change goes through `commit`, which runs one at a time. The status says "Saved on this device" only after the
 * database transaction completed, and "Not saved" with a retry when it did not, so it is never wrong in either direction.
 */
export function Editor({ db, owner, initialMeta, initialPages }: { db: Db; owner: string; initialMeta: DocMeta; initialPages: Page[] }) {
  const showToast = useUiStore((s) => s.showToast)
  const writer = useWriterLock(owner, initialMeta.id)
  const storage = useStorageHealth()
  // Until this tab knows it is the only writer, it only reads. A second tab never writes over the first.
  const readOnly = writer === 'reader' || writer === 'checking'
  const [meta, setMeta] = useState(initialMeta)
  const [pages, setPages] = useState(initialPages)
  const [status, setStatus] = useState<Status>('saved')
  const [problem, setProblem] = useState<string | null>(null)
  const [title, setTitle] = useState(initialMeta.title)
  const [pen, setPenState] = useState<Pen>(readPen)
  // One undo history per page, kept for as long as the notebook is open. `tick` re-renders when one changes.
  const [histories] = useState(() => new Map<string, History>())
  const [, tick] = useState(0)
  const [selected, setSelected] = useState(0)
  const [importing, setImporting] = useState(false)
  const [exporting, setExporting] = useState<'pdf' | 'backup' | null>(null)
  const controls = useRef<InkControls>(null)
  const latest = useRef(new Map<string, Page>())
  const queued = useRef(new Set<string>())
  const chain = useRef<Promise<unknown>>(Promise.resolve())
  const retry = useRef<(() => Promise<void>) | null>(null)

  const index = Math.max(0, Math.min(meta.current, pages.length - 1))
  const page = pages[index]!
  // A page from a newer version, shown but never edited, so nothing here can damage it.
  const frozen = readOnly || !!page.locked
  // Landscape pages are wider, so they get more room on a large screen.
  const maxWidth = pageSize(page).w > 900 ? 'max-w-[1060px]' : 'max-w-[820px]'
  const history = histories.get(page.id) ?? histories.set(page.id, new History()).get(page.id)!

  const setPen = (next: Pen) => {
    setPenState(next)
    savePen(next)
  }

  /** Runs one change after the previous one finished. `job` does the database write; `apply` updates the screen on success. */
  const commit = useCallback(
    (job: () => Promise<void>) => {
      setStatus('saving')
      setProblem(null)
      const run = async () => {
        try {
          await job()
          retry.current = null
          setStatus('saved')
        } catch (err) {
          // Retrying runs the same job again through `commit`, so the status is set once, by the retry.
          retry.current = job
          setProblem(describeError(err))
          setStatus('failed')
        }
      }
      chain.current = chain.current.then(run)
      return chain.current
    },
    [],
  )

  /** After a stroke, erase, undo or redo: show it now, and save the newest version of that page once. */
  const onInk = (next: Page) => {
    setPages((p) => p.map((x) => (x.id === next.id ? next : x)))
    latest.current.set(next.id, next)
    tick((n) => n + 1)
    if (queued.current.has(next.id)) return // a save for this page is already waiting; it will read the newest copy
    queued.current.add(next.id)
    void commit(async () => {
      queued.current.delete(next.id)
      await savePage(db, meta.id, latest.current.get(next.id)!)
    })
  }

  const addText = () => {
    if (!controls.current?.addText()) showToast({ message: 'This page already holds the most text boxes and pictures it can.' })
  }

  const addPicture = async (file: File) => {
    try {
      const img = await prepareImage(file)
      const asset = await putAsset(db, img.bytes, img.mime)
      const alt = file.name.replace(/\.[^.]+$/, '').slice(0, 200)
      if (!controls.current?.addImage({ asset, width: img.width, height: img.height, alt })) showToast({ message: 'This page already holds the most text boxes and pictures it can.' })
    } catch (err) {
      showToast({ message: err instanceof ImageRefused ? err.message : 'That picture could not be added. Nothing was changed.' })
    }
  }

  /** A PDF becomes one notebook page per PDF page, inserted after the current page. */
  const importPdf = async (file: File) => {
    setImporting(true)
    try {
      const pdf = await readPdf(file)
      const asset = await putAsset(db, pdf.bytes, 'application/pdf')
      const added: Page[] = pdf.pages.map((bg) => ({ id: uid(), template: 'blank', strokes: [], rev: 0, background: { asset, ...bg } }))
      const at = index + 1
      await commit(async () => {
        setMeta(await insertPages(db, meta.id, at, added))
        setPages((p) => [...p.slice(0, at), ...added, ...p.slice(at)])
      })
      showToast({ message: `Added ${added.length} PDF ${added.length === 1 ? 'page' : 'pages'}.` })
    } catch (err) {
      showToast({ message: err instanceof PdfRefused ? err.message : 'That PDF could not be added. Nothing was changed.' })
    } finally {
      setImporting(false)
    }
  }

  /** Waits for every pending save first, so the file holds what is on screen. */
  const exportAs = async (kind: 'pdf' | 'backup') => {
    setExporting(kind)
    try {
      await chain.current
      if (kind === 'pdf') {
        // Loaded only now: the PDF writer and the zip library are not needed to open or write in a notebook.
        const { exportPdf } = await import('./pdfExport')
        const r = await exportPdf(db, meta.id)
        downloadBlob(r.blob, fileNameFor(meta.title, 'pdf'))
        showToast({ message: r.warnings.length ? `PDF downloaded. ${r.warnings.join(' ')}` : 'PDF downloaded.' })
      } else {
        const { exportChdoc } = await import('./chdoc')
        downloadBlob(await exportChdoc(db, meta.id, __APP_VERSION__), fileNameFor(meta.title, 'chdoc'))
        showToast({ message: 'Backup downloaded. Keep it somewhere safe: it holds the whole notebook.' })
      }
    } catch (err) {
      showToast({ message: (err as ChdocErrorType)?.name === 'ChdocError' ? (err as Error).message : 'The file could not be made. Nothing was changed.' })
    } finally {
      setExporting(null)
    }
  }

  const goTo = (i: number) => {
    if (i < 0 || i >= pages.length || i === index) return
    setMeta((m) => ({ ...m, current: i }))
    if (!readOnly) void commit(() => setCurrentPage(db, meta.id, i))
  }

  const add = () =>
    commit(async () => {
      const r = await addPage(db, meta.id, index + 1, page)
      setMeta(r.meta)
      setPages((p) => [...p.slice(0, index + 1), r.page, ...p.slice(index + 1)])
    })

  const duplicate = () =>
    commit(async () => {
      const r = await duplicatePage(db, meta.id, page, index + 1)
      setMeta(r.meta)
      setPages((p) => [...p.slice(0, index + 1), r.page, ...p.slice(index + 1)])
    })

  const move = (to: number) =>
    commit(async () => {
      if (to < 0 || to >= pages.length) return
      const next = await movePage(db, meta.id, index, to)
      setMeta(next)
      setPages((p) => {
        const a = p.slice()
        const [m] = a.splice(index, 1)
        a.splice(to, 0, m!)
        return a
      })
    })

  const remove = () => {
    const gone = page
    const at = index
    void commit(async () => {
      setMeta(await removePage(db, meta.id, gone.id))
      setPages((p) => p.filter((x) => x.id !== gone.id))
      showToast({
        message: `Page ${at + 1} deleted.`,
        undo: () =>
          void commit(async () => {
            setMeta(await insertPage(db, meta.id, at, gone))
            setPages((p) => [...p.slice(0, at), gone, ...p.slice(at)])
          }),
      })
    })
  }

  const setTemplate = (template: Template) =>
    commit(async () => {
      const next: Page = { ...page, template, rev: page.rev + 1 }
      await savePage(db, meta.id, next)
      setPages((p) => p.map((x) => (x.id === next.id ? next : x)))
    })

  const setPaper = (change: Partial<Pick<Page, 'spacing' | 'landscape'>>) =>
    commit(async () => {
      const next: Page = { ...page, ...change, rev: page.rev + 1 }
      await savePage(db, meta.id, next)
      setPages((p) => p.map((x) => (x.id === next.id ? next : x)))
    })

  const rename = () => {
    const wanted = title
    if (wanted.trim() === meta.title) return setTitle(meta.title)
    void commit(async () => {
      const next = await renameDoc(db, meta.id, wanted)
      if (!next) throw new Error('This notebook is no longer on this device.')
      setMeta((m) => ({ ...m, title: next.title, updatedAt: next.updatedAt }))
      setTitle(next.title)
    })
  }

  // Page Up and Page Down turn pages, except while typing in a field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.matches('input, textarea, select, [contenteditable]')) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (e.shiftKey) controls.current?.redo()
        else controls.current?.undo()
      }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') controls.current?.redo()
      else if (e.altKey || e.metaKey || e.ctrlKey) return
      else if (e.key === 'Delete' || e.key === 'Backspace') controls.current?.deleteSelection()
      else if (e.key === 'Escape') controls.current?.clearSelection()
      else if (e.key === 'PageDown') goTo(index + 1)
      else if (e.key === 'PageUp') goTo(index - 1)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // The open PDF is released when the notebook closes.
  useEffect(() => releasePdf, [])

  // Closing the tab while a change is being written is the one thing a student can do to lose it.
  useEffect(() => {
    if (status !== 'saving') return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [status])

  return (
    <div className="flex min-h-svh flex-col bg-canvas">
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-line bg-surface/95 px-3 py-2 backdrop-blur sm:px-5">
        <IconButton label="Back to library" onClick={() => navigate('library')}>
          <ArrowLeft className="size-4" aria-hidden="true" />
        </IconButton>
        <Input
          aria-label="Notebook title"
          value={title}
          maxLength={120}
          className="h-9 max-w-xs min-w-0 flex-1 border-transparent bg-transparent font-semibold hover:bg-fill focus:bg-surface"
          onChange={(e) => setTitle(e.target.value)}
          onBlur={rename}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') setTitle(meta.title)
          }}
        />
        <p className="text-[13px] text-muted tabular-nums" aria-live="polite">
          Page {index + 1} of {pages.length}
        </p>
        <div className="ml-auto flex items-center gap-1.5">
          <Button size="sm" disabled={exporting !== null} onClick={() => void exportAs('pdf')}>
            <Download className="size-4" aria-hidden="true" />
            {exporting === 'pdf' ? 'Making PDF…' : 'Export PDF'}
          </Button>
          <Button size="sm" variant="subtle" disabled={exporting !== null} onClick={() => void exportAs('backup')}>
            {exporting === 'backup' ? 'Making backup…' : 'Backup'}
          </Button>
        </div>
        <p
          role={status === 'failed' ? 'alert' : 'status'}
          className={cn('text-[13px]', status === 'failed' ? 'font-medium text-bad' : 'text-muted')}
        >
          {status === 'saved' ? 'Saved on this device' : status === 'saving' ? 'Saving…' : `Not saved: ${problem ?? 'try again'}`}
        </p>
        {status === 'failed' ? (
          <Button size="sm" variant="danger" onClick={() => retry.current && void commit(retry.current)}>
            Try again
          </Button>
        ) : null}
      </header>

      {writer === 'reader' ? (
        <p role="status" className="border-b border-line bg-fill px-5 py-2 text-[13px]">
          This notebook is open in another tab, so it is read-only here. Close the other tab and this one becomes editable.
        </p>
      ) : null}
      {writer === 'unsupported' ? (
        <p role="status" className="border-b border-line bg-fill px-5 py-2 text-[13px]">
          This browser cannot tell whether this notebook is open in another tab. Keep it open in one tab at a time.
        </p>
      ) : null}
      {page.locked ? (
        <p role="alert" className="border-b border-line bg-fill px-5 py-2 text-[13px]">
          This page was made by a newer version of College Hub. It is kept exactly as it is and cannot be edited here. Update the app to open it.
        </p>
      ) : null}
      {storage.low ? (
        <p role="alert" className="border-b border-line bg-fill px-5 py-2 text-[13px] text-bad">
          This device is almost out of space for notebooks. Download a backup and free some space so your writing keeps saving.
        </p>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <nav aria-label="Pages" className="flex shrink-0 gap-2 overflow-auto border-b border-line p-2 lg:w-40 lg:flex-col lg:border-r lg:border-b-0">
          {pages.map((p, i) => (
            <button
              key={p.id}
              type="button"
              onClick={() => goTo(i)}
              aria-label={`Page ${i + 1}, ${TEMPLATE_LABEL[p.template]}`}
              aria-current={i === index ? 'page' : undefined}
              className={cn(
                'shrink-0 cursor-pointer rounded-lg border p-1 text-left transition-colors',
                i === index ? 'border-accent-fill bg-fill' : 'border-line hover:bg-fill',
              )}
            >
              <PaperCanvas page={p} dark={false} width={96} className="block w-24 rounded-[4px]" />
              <span className="mt-1 block text-center text-[11px] text-muted tabular-nums">{i + 1}</span>
            </button>
          ))}
        </nav>

        <main className="flex min-w-0 flex-1 flex-col items-center gap-4 overflow-auto p-3 sm:p-6">
          <div inert={frozen || undefined}>
          <InkToolbar pen={pen} onPen={setPen} canUndo={history.canUndo} canRedo={history.canRedo} onUndo={() => controls.current?.undo()} onRedo={() => controls.current?.redo()} selected={selected} onDeleteSelection={() => controls.current?.deleteSelection()} onAddText={addText} onAddPicture={(f) => void addPicture(f)} />
          </div>
          <div inert={readOnly || undefined} className={cn('flex w-full flex-wrap items-center gap-2', maxWidth)} role="toolbar" aria-label="Page actions">
            <Button size="sm" variant="primary" onClick={() => void add()}>
              <Plus className="size-4" aria-hidden="true" />
              Add page
            </Button>
            <Button size="sm" disabled={!!page.locked} onClick={() => void duplicate()}>
              <Copy className="size-4" aria-hidden="true" />
              Duplicate
            </Button>
            <label className="motion-press inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-fill px-3 text-[13px] font-medium text-ink hover:bg-fill-strong pointer-coarse:h-9 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent-fill">
              <FileText className="size-4" aria-hidden="true" />
              {importing ? 'Importing…' : 'Import PDF'}
              <input
                type="file"
                accept="application/pdf"
                className="sr-only"
                aria-label="Import PDF"
                disabled={importing}
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (f) void importPdf(f)
                }}
              />
            </label>
            <IconButton label="Move page up" disabled={index === 0} onClick={() => void move(index - 1)}>
              <ChevronUp className="size-4" aria-hidden="true" />
            </IconButton>
            <IconButton label="Move page down" disabled={index === pages.length - 1} onClick={() => void move(index + 1)}>
              <ChevronDown className="size-4" aria-hidden="true" />
            </IconButton>
            <Select
              aria-label="Paper"
              className="h-8 w-36 text-[13px]"
              value={page.template}
              disabled={!!page.background || !!page.locked}
              onChange={(e) => void setTemplate(e.target.value as Template)}
            >
              {TEMPLATES.map((t) => (
                <option key={t} value={t}>
                  {TEMPLATE_LABEL[t]}
                </option>
              ))}
            </Select>
            <Select aria-label="Line spacing" className="h-8 w-32 text-[13px]" value={page.spacing ?? 'normal'} disabled={!!page.background || !!page.locked} onChange={(e) => void setPaper({ spacing: e.target.value as Spacing })}>
              {SPACINGS.map((sp) => (
                <option key={sp} value={sp}>
                  {SPACING_LABEL[sp]}
                </option>
              ))}
            </Select>
            <Button
              size="sm"
              disabled={page.strokes.length > 0 || !!page.background || !!page.locked}
              title={page.background ? 'A PDF page keeps its own shape' : page.strokes.length ? 'Turn the page before writing on it: ink cannot be rotated with the paper' : undefined}
              onClick={() => void setPaper({ landscape: !page.landscape })}
            >
              {page.landscape ? 'Portrait' : 'Landscape'}
            </Button>
            <IconButton label="Delete page" className="ml-auto" disabled={pages.length === 1 || !!page.locked} title={page.locked ? 'This page is kept untouched' : undefined} onClick={remove}>
              <Trash2 className="size-4" aria-hidden="true" />
            </IconButton>
          </div>
          <div inert={frozen || undefined} className={cn('w-full overflow-hidden rounded-lg shadow-card ring-1 ring-line', maxWidth)}>
            <InkSurface key={page.id} db={db} page={page} history={history} pen={pen} onCommit={onInk} controls={controls} onSelect={setSelected} />
          </div>
        </main>
      </div>
    </div>
  )
}
