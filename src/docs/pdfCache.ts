import { getAsset } from './assets'
import type { Db } from './db'
import type { PdfDocument, PdfLoader } from './pdf'

/** One open PDF at a time: moving through pages of the same file reuses it, opening another releases the first. */
let open: { hash: string; doc: Promise<PdfDocument> } | null = null

export function documentFor(db: Db, hash: string, load: PdfLoader): Promise<PdfDocument> {
  if (open?.hash === hash) return open.doc
  void open?.doc.then((d) => d.destroy(), () => {})
  const doc = (async () => {
    const row = await getAsset(db, hash)
    if (!row) throw new Error('missing')
    return load(row.bytes)
  })()
  open = { hash, doc }
  doc.catch(() => {
    if (open?.doc === doc) open = null
  })
  return doc
}

/** Releases the open PDF (used when a notebook closes, and by tests). */
export function releasePdf(): void {
  void open?.doc.then((d) => d.destroy(), () => {})
  open = null
}
