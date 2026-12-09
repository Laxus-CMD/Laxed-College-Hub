import { Archive, ArchiveRestore, FileUp, Pencil, Plus, Search, Star, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Button, IconButton } from '@/components/ui/Button'
import { Card, EmptyNote } from '@/components/ui/Card'
import { Input } from '@/components/ui/Field'
import { PageHeader } from '@/components/ui/PageHeader'
import { SegmentedTabs } from '@/components/ui/Tabs'
import { cn } from '@/lib/cn'
import { openDocument } from '@/lib/route'
import { useAuthStore } from '@/store/useAuthStore'
import type { DocMeta } from './db'
import { gcAssets } from './assets'
import { COVERS, archiveDoc, createDoc, deleteDoc, renameDoc, setFavourite, type Cover } from './registry'
import { currentOwner, useDocsStore } from './useDocsStore'

/** Cover keys map to fixed hues here, so a theme change never recolours someone's notebook cover unexpectedly. */
const COVER_HUE: Record<Cover, string> = {
  indigo: '#5b6ad0',
  teal: '#2a9d8f',
  amber: '#d9962b',
  rose: '#d1537a',
  slate: '#64748b',
  green: '#4f9d5d',
}

const when = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

type Tab = 'all' | 'archived'

function DocCard({ doc, busy, run }: { doc: DocMeta; busy: boolean; run: (job: () => Promise<unknown>) => void }) {
  const db = useDocsStore((s) => s.db)!
  const [renaming, setRenaming] = useState(false)
  const [title, setTitle] = useState(doc.title)
  const [confirming, setConfirming] = useState(false)
  const archived = doc.archivedAt !== null
  const hue = COVER_HUE[(COVERS as readonly string[]).includes(doc.cover) ? (doc.cover as Cover) : 'slate']

  return (
    <li>
      <Card className="flex h-full flex-col gap-3 p-4 sm:p-4">
        <button
          type="button"
          onClick={() => openDocument(doc.id)}
          aria-label={`Open ${doc.title}`}
          className="block h-24 w-full cursor-pointer rounded-xl"
          style={{ background: `linear-gradient(135deg, ${hue}, color-mix(in srgb, ${hue} 55%, #000))` }}
        />
        {renaming ? (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              setRenaming(false)
              run(() => renameDoc(db, doc.id, title))
            }}
          >
            <Input aria-label="Notebook title" value={title} maxLength={120} autoFocus onChange={(e) => setTitle(e.target.value)} />
            <Button type="submit" size="sm" variant="primary">
              Save
            </Button>
          </form>
        ) : (
          <div className="min-w-0">
            <h3 className="truncate text-[15px] font-semibold tracking-[-0.01em]">{doc.title}</h3>
            <p className="text-xs text-muted tabular-nums">
              {doc.pageOrder.length} {doc.pageOrder.length === 1 ? 'page' : 'pages'} · edited {when(doc.updatedAt)}
            </p>
          </div>
        )}
        <div className="mt-auto flex items-center gap-1">
          <IconButton
            label={doc.favourite ? `Remove ${doc.title} from favourites` : `Favourite ${doc.title}`}
            aria-pressed={doc.favourite}
            disabled={busy}
            onClick={() => run(() => setFavourite(db, doc.id, !doc.favourite))}
          >
            <Star className={cn('size-4', doc.favourite && 'fill-current text-warn')} aria-hidden="true" />
          </IconButton>
          <IconButton
            label={`Rename ${doc.title}`}
            disabled={busy}
            onClick={() => {
              setTitle(doc.title)
              setRenaming(true)
            }}
          >
            <Pencil className="size-4" aria-hidden="true" />
          </IconButton>
          <IconButton
            label={archived ? `Restore ${doc.title}` : `Archive ${doc.title}`}
            disabled={busy}
            onClick={() => run(() => archiveDoc(db, doc.id, !archived))}
          >
            {archived ? <ArchiveRestore className="size-4" aria-hidden="true" /> : <Archive className="size-4" aria-hidden="true" />}
          </IconButton>
          <span className="ml-auto">
            {confirming ? (
              <span className="flex items-center gap-1">
                <Button size="sm" variant="destructive" disabled={busy} onClick={() => run(() => deleteDoc(db, doc.id))}>
                  Delete for good
                </Button>
                <Button size="sm" variant="subtle" onClick={() => setConfirming(false)}>
                  Keep
                </Button>
              </span>
            ) : (
              <IconButton label={`Delete ${doc.title}`} disabled={busy} onClick={() => setConfirming(true)}>
                <Trash2 className="size-4" aria-hidden="true" />
              </IconButton>
            )}
          </span>
        </div>
      </Card>
    </li>
  )
}

export default function LibraryPage() {
  const { status, docs, archived, error, db } = useDocsStore()
  const open = useDocsStore((s) => s.open)
  const refresh = useDocsStore((s) => s.refresh)
  const account = useAuthStore((s) => s.account)
  const guest = useAuthStore((s) => s.guest)
  const [tab, setTab] = useState<Tab>('all')
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  // Open this owner's database. Switching accounts closes the previous owner's first.
  useEffect(() => {
    const owner = currentOwner()
    if (owner) void open(owner)
  }, [account, guest, open])

  // Pictures and PDFs that no page uses any more are cleared out when the library opens, never while a page can still be undone.
  useEffect(() => {
    if (db) void gcAssets(db).catch(() => {})
  }, [db])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (tab === 'all' ? docs : archived).filter((d) => !q || d.title.toLowerCase().includes(q))
  }, [tab, docs, archived, query])

  /** Every change goes through here: one at a time, then re-read, and a failure is said out loud. */
  const run = (job: () => Promise<unknown>) => {
    setBusy(true)
    setFailure(null)
    job()
      .then(() => refresh())
      .catch(() => setFailure('That change could not be saved on this device. Nothing was changed.'))
      .finally(() => setBusy(false))
  }

  const restore = async (file: File) => {
    setFailure(null)
    setNotice(null)
    setBusy(true)
    try {
      const { importChdoc } = await import('./chdoc')
      const doc = await importChdoc(db!, file)
      await refresh()
      setNotice(`Added "${doc.title}" from the backup. Nothing that was already here changed.`)
    } catch (err) {
      setFailure((err as Error)?.name === 'ChdocError' ? (err as Error).message : 'That file could not be added. Nothing was changed.')
    } finally {
      setBusy(false)
    }
  }

  const create = () =>
    run(async () => {
      const doc = await createDoc(db!, {})
      await refresh()
      openDocument(doc.id)
    })

  return (
    <>
      <PageHeader
        title="Library"
        subtitle="Notebooks stay on this device. Nothing here is synced to your account yet."
        actions={
          <>
            <label className="motion-press inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-fill px-4 text-sm font-medium text-ink hover:bg-fill-strong pointer-coarse:h-10 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent-fill">
              <FileUp className="size-4" aria-hidden="true" />
              Import backup
              <input
                type="file"
                accept=".chdoc,application/zip"
                className="sr-only"
                aria-label="Import backup"
                disabled={status !== 'ready' || busy}
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (f) void restore(f)
                }}
              />
            </label>
          <Button variant="primary" lively disabled={status !== 'ready' || busy} onClick={create}>
            <Plus className="size-4" aria-hidden="true" />
            New notebook
          </Button>
          </>
        }
      />

      {status === 'failed' ? (
        <Card role="alert">
          <p className="font-medium">Your notebooks could not be opened.</p>
          <p className="mt-1 text-sm text-muted">{error}</p>
          <Button className="mt-4" onClick={() => {
              const owner = currentOwner()
              if (owner) void open(owner)
            }}>
            Try again
          </Button>
        </Card>
      ) : status !== 'ready' ? (
        <p role="status" className="text-muted">
          Opening your notebooks…
        </p>
      ) : (
        <>
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <SegmentedTabs
              label="Library view"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'all', label: 'Notebooks', count: docs.length },
                { value: 'archived', label: 'Archived', count: archived.length },
              ]}
            />
            <div className="relative min-w-52 flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" aria-hidden="true" />
              <Input aria-label="Search notebooks" placeholder="Search notebooks" className="pl-9" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
          </div>
          {notice ? (
            <p role="status" className="mb-4 text-sm text-muted">
              {notice}
            </p>
          ) : null}
          {failure ? (
            <p role="alert" className="mb-4 text-sm text-bad">
              {failure}
            </p>
          ) : null}
          {shown.length === 0 ? (
            <Card>
              <EmptyNote>
                {query
                  ? 'No notebook matches that search.'
                  : tab === 'archived'
                    ? 'Nothing is archived.'
                    : 'No notebooks yet. Create one to start writing.'}
              </EmptyNote>
            </Card>
          ) : (
            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {shown.map((d) => (
                <DocCard key={d.id} doc={d} busy={busy} run={run} />
              ))}
            </ul>
          )}
        </>
      )}
    </>
  )
}
