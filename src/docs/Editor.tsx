import { ArrowLeft, ChevronDown, ChevronUp, Copy, Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, IconButton } from '@/components/ui/Button'
import { Input, Select } from '@/components/ui/Field'
import { cn } from '@/lib/cn'
import { navigate } from '@/lib/route'
import { useResolvedMode } from '@/store/useThemeStore'
import { useUiStore } from '@/store/useUiStore'
import type { Db, DocMeta } from './db'
import { TEMPLATES, type Page, type Template } from './ink'
import { PaperCanvas } from './PaperCanvas'
import { addPage, duplicatePage, insertPage, movePage, removePage, savePage, setCurrentPage } from './pages'
import { renameDoc } from './registry'

type Status = 'saved' | 'saving' | 'failed'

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
export function Editor({ db, initialMeta, initialPages }: { db: Db; initialMeta: DocMeta; initialPages: Page[] }) {
  const dark = useResolvedMode() === 'dark'
  const showToast = useUiStore((s) => s.showToast)
  const [meta, setMeta] = useState(initialMeta)
  const [pages, setPages] = useState(initialPages)
  const [status, setStatus] = useState<Status>('saved')
  const [problem, setProblem] = useState<string | null>(null)
  const [title, setTitle] = useState(initialMeta.title)
  const chain = useRef<Promise<unknown>>(Promise.resolve())
  const retry = useRef<(() => Promise<void>) | null>(null)

  const index = Math.max(0, Math.min(meta.current, pages.length - 1))
  const page = pages[index]!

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
          setProblem(err instanceof Error ? err.message : 'The change could not be saved.')
          setStatus('failed')
        }
      }
      chain.current = chain.current.then(run)
      return chain.current
    },
    [],
  )

  const goTo = (i: number) => {
    if (i < 0 || i >= pages.length || i === index) return
    setMeta((m) => ({ ...m, current: i }))
    void commit(() => setCurrentPage(db, meta.id, i))
  }

  const add = () =>
    commit(async () => {
      const r = await addPage(db, meta.id, index + 1, page.template)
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
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement | null)?.matches('input, textarea, select, [contenteditable]')) return
      if (e.key === 'PageDown') goTo(index + 1)
      else if (e.key === 'PageUp') goTo(index - 1)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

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
        <p
          role={status === 'failed' ? 'alert' : 'status'}
          className={cn('ml-auto text-[13px]', status === 'failed' ? 'font-medium text-bad' : 'text-muted')}
        >
          {status === 'saved' ? 'Saved on this device' : status === 'saving' ? 'Saving…' : `Not saved: ${problem ?? 'try again'}`}
        </p>
        {status === 'failed' ? (
          <Button size="sm" variant="danger" onClick={() => retry.current && void commit(retry.current)}>
            Try again
          </Button>
        ) : null}
      </header>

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
              <PaperCanvas template={p.template} dark={dark} width={96} className="block w-24 rounded-[4px]" />
              <span className="mt-1 block text-center text-[11px] text-muted tabular-nums">{i + 1}</span>
            </button>
          ))}
        </nav>

        <main className="flex min-w-0 flex-1 flex-col items-center gap-4 overflow-auto p-3 sm:p-6">
          <div className="flex w-full max-w-[820px] flex-wrap items-center gap-2" role="toolbar" aria-label="Page actions">
            <Button size="sm" variant="primary" onClick={() => void add()}>
              <Plus className="size-4" aria-hidden="true" />
              Add page
            </Button>
            <Button size="sm" onClick={() => void duplicate()}>
              <Copy className="size-4" aria-hidden="true" />
              Duplicate
            </Button>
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
              onChange={(e) => void setTemplate(e.target.value as Template)}
            >
              {TEMPLATES.map((t) => (
                <option key={t} value={t}>
                  {TEMPLATE_LABEL[t]}
                </option>
              ))}
            </Select>
            <IconButton label="Delete page" className="ml-auto" disabled={pages.length === 1} onClick={remove}>
              <Trash2 className="size-4" aria-hidden="true" />
            </IconButton>
          </div>
          <div className="w-full max-w-[820px] overflow-hidden rounded-lg shadow-card ring-1 ring-line">
            <PaperCanvas template={page.template} dark={dark} className="block h-auto w-full" />
          </div>
        </main>
      </div>
    </div>
  )
}
