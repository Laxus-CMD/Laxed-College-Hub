import { ArrowLeft } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { navigate } from '@/lib/route'
import { useAuthStore } from '@/store/useAuthStore'
import { Editor } from './Editor'
import { loadDocument, type Loaded } from './pages'
import { markOpened } from './registry'
import { currentOwner, useDocsStore } from './useDocsStore'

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
  const [loaded, setLoaded] = useState<{ id: string; doc: Loaded | null } | null>(null)
  // Undefined while the document for this id is still being read, so a new id never shows the previous one.
  const doc = loaded?.id === id ? loaded.doc : undefined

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
        setLoaded({ id, doc: d ?? null })
        if (d) void markOpened(db, id)
      },
      () => live && setLoaded({ id, doc: null }),
    )
    return () => {
      live = false
    }
  }, [db, id])

  // The editor owns the whole screen. Everything else (opening, failing, not found) sits in a plain page.
  if (status !== 'failed' && doc) return <Editor key={doc.meta.id} db={db!} initialMeta={doc.meta} initialPages={doc.pages} />

  return (
    <div className="mx-auto flex min-h-svh max-w-[1180px] flex-col gap-4 px-4 py-4 sm:px-6">
      <div>
        <Button size="sm" variant="subtle" onClick={() => navigate('library')}>
          <ArrowLeft className="size-4" aria-hidden="true" />
          Library
        </Button>
      </div>
      {status === 'failed' ? (
        <p role="alert">Your notebooks could not be opened on this device.</p>
      ) : doc === undefined ? (
        <p role="status" className="text-muted">
          Opening…
        </p>
      ) : (
        <div role="alert">
          <h1 className="text-2xl font-semibold">This notebook is not on this device</h1>
          <p className="mt-1 text-muted">It may have been deleted, or it belongs to another account.</p>
        </div>
      )}
    </div>
  )
}
