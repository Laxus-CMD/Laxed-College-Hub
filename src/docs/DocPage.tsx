import { ArrowLeft } from 'lucide-react'
import { lazy, useEffect, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { CLASSIC_NOTES } from '@/lib/flags'
import { openShelf } from '@/lib/route'
import { useAuthStore } from '@/store/useAuthStore'
import { Editor } from './Editor'
import { loadDocument, type Loaded } from './pages'
import { markOpened, trashDoc } from './registry'
import { currentOwner, useDocsStore } from './useDocsStore'

const Whiteboard = lazy(() => import('./Whiteboard'))

/**
 * One document, full screen, outside the sidebar. This is the shell (subphase 3.1): it opens the document from
 * the owner's database and says plainly when it cannot. The editor itself arrives in 3.2.
 */
export default function DocPage({ id }: { id: string }) {
  const status = useDocsStore((s) => s.status)
  const db = useDocsStore((s) => s.db)
  const open = useDocsStore((s) => s.open)
  const account = useAuthStore((s) => s.account)
  const guest = useAuthStore((s) => s.guest)
  const owner = useDocsStore((s) => s.owner)
  const [loaded, setLoaded] = useState<{ id: string; owner: string | null; doc: Loaded | null; failed?: boolean } | null>(null)
  // Undefined while the document for this id is still being read, so a new id never shows the previous one.
  const mine = loaded?.id === id ? loaded : null
  const doc = mine ? mine.doc : undefined
  // The account changed (in this tab or another) after this notebook opened: it belongs to the other account.
  const switched = !!mine && mine.owner !== owner

  useEffect(() => {
    const owner = currentOwner()
    if (owner) void open(owner)
  }, [account, guest, open])

  useEffect(() => {
    if (!db) return
    let live = true
    loadDocument(db, id).then(
      (d) => {
        if (!live) return
        setLoaded({ id, owner: useDocsStore.getState().owner, doc: d })
        if (d) void markOpened(db, id)
      },
      () => live && setLoaded({ id, owner: useDocsStore.getState().owner, doc: null, failed: true }),
    )
    return () => {
      live = false
    }
  }, [db, id])

  const trashed = !!doc?.meta.deletedAt
  const putBack = () => {
    if (!db || !doc) return
    trashDoc(db, id, false).then(
      () => setLoaded((l) => (l?.id === id && l.doc ? { ...l, doc: { ...l.doc, meta: { ...l.doc.meta, deletedAt: null } } } : l)),
      () => setLoaded({ id, owner, doc: null, failed: true }),
    )
  }

  // The editor owns the whole screen. Everything else (opening, failing, not found) sits in a plain page.
  if (status !== 'failed' && doc && !switched && !trashed && doc.meta.kind === 'whiteboard') return <Whiteboard key={doc.meta.id} db={db!} owner={owner!} initialMeta={doc.meta} initialPage={doc.pages[0]!} />
  if (status !== 'failed' && doc && !switched && !trashed) return <Editor key={doc.meta.id} db={db!} owner={owner!} initialMeta={doc.meta} initialPages={doc.pages} />

  return (
    <div className="mx-auto flex min-h-svh max-w-[1180px] flex-col gap-4 px-4 py-4 sm:px-6">
      <div>
        <Button size="sm" variant="subtle" onClick={openShelf}>
          <ArrowLeft className="size-4" aria-hidden="true" />
          {CLASSIC_NOTES ? 'Library' : 'Notebooks'}
        </Button>
      </div>
      {status === 'failed' ? (
        <p role="alert">Your notebooks could not be opened on this device.</p>
      ) : doc === undefined ? (
        <p role="status" className="text-muted">
          Opening…
        </p>
      ) : switched ? (
        <div role="alert">
          <h1 className="text-2xl font-semibold">The account changed</h1>
          <p className="mt-1 text-muted">This notebook belongs to the account you were using. Go back to see the notebooks for this account.</p>
        </div>
      ) : trashed ? (
        <div>
          <h1 className="text-2xl font-semibold">{doc?.meta.title}</h1>
          <p className="mt-1 text-muted">This notebook is in Trash.</p>
          <Button variant="primary" className="mt-4" onClick={putBack}>
            Put back
          </Button>
        </div>
      ) : mine?.failed ? (
        <div role="alert">
          <h1 className="text-2xl font-semibold">This notebook could not be read</h1>
          <p className="mt-1 text-muted">Nothing was deleted. Reload the page to try again; if it keeps happening, your browser may be low on space or blocking storage.</p>
        </div>
      ) : (
        <div role="alert">
          <h1 className="text-2xl font-semibold">This notebook is not on this device</h1>
          <p className="mt-1 text-muted">It may have been deleted, or it belongs to another account.</p>
        </div>
      )}
    </div>
  )
}
