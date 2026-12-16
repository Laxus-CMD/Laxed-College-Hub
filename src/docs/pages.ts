import type { Db, DocMeta } from './db'
import { decodePage, encodePage, newPage, type Page, type Spacing, type Template } from './ink'

/** Everything about a page's paper. A new page takes this from the page it follows. */
export interface Paper {
  template: Template
  spacing?: Spacing
  landscape?: boolean
}

/**
 * Page persistence for a notebook. Rules from the design (docs/v2/sync-spec.md, Phase 2 findings):
 * - The page is the unit of storage. A page row and its outbox entry are written in ONE transaction.
 * - The `pageOrder` list in the document record is the authority for order. A page never drawn on may have no row yet.
 * - "Saved" is only true after the transaction has completed.
 */

export const MAX_PAGES = 500

export const uid = (): string => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

let ops = 0
const opId = (): string => `op-${Date.now().toString(36)}-${(ops++).toString(36)}-${Math.random().toString(36).slice(2, 6)}`

export interface Loaded {
  meta: DocMeta
  pages: Page[]
}

export async function loadDocument(db: Db, id: string): Promise<Loaded | null> {
  const tx = db.transaction(['docs', 'pages'])
  const meta = await tx.objectStore('docs').get(id)
  if (!meta) return null
  const rows = await tx.objectStore('pages').index('by-doc').getAll(id)
  await tx.done
  const byId = new Map(rows.map((r) => [r.pageId, r.data]))
  const blank = (pid: string): Page => (meta.kind === 'whiteboard' ? { ...newPage(pid, 'dotted'), board: true } : newPage(pid))
  const pages = meta.pageOrder.map((pid): Page => {
    if (!byId.has(pid)) return blank(pid)
    try {
      return decodePage(byId.get(pid)!)
    } catch {
      // One unreadable page must not make the whole notebook unreadable, and must never be overwritten.
      return { ...blank(pid), locked: true }
    }
  })
  return { meta, pages }
}


/** Aborts the transaction when a step fails so no half-written change is left behind. */
async function atomic<T>(db: Db, work: (tx: ReturnType<typeof begin>) => Promise<T>): Promise<T> {
  const tx = begin(db)
  try {
    const out = await work(tx)
    await tx.done
    return out
  } catch (err) {
    try {
      tx.abort()
    } catch {
      /* already finished */
    }
    await tx.done.catch(() => {})
    throw err
  }
}
const begin = (db: Db) => db.transaction(['docs', 'pages', 'outbox'], 'readwrite')

async function writePage(tx: ReturnType<typeof begin>, docId: string, page: Page, now: number): Promise<void> {
  // Never write a page this version could not read: that would replace it with an empty one.
  if (page.locked) throw new Error('This page was made by a newer version of College Hub and is kept untouched.')
  await tx.objectStore('pages').put({ docId, pageId: page.id, data: encodePage(page), updatedAt: now })
  await tx.objectStore('outbox').put({ opId: opId(), docId, pageId: page.id, rev: page.rev, createdAt: now })
}

async function getMeta(tx: ReturnType<typeof begin>, docId: string): Promise<DocMeta> {
  const meta = await tx.objectStore('docs').get(docId)
  if (!meta) throw new Error('This notebook is no longer on this device.')
  return meta
}

/** Saves one page (strokes or template changed). Resolves only after the transaction completed. */
export function savePage(db: Db, docId: string, page: Page, now = Date.now(), expectedRev?:number): Promise<void> {
  if (page.locked) return Promise.reject(new Error('This page was made by a newer version of College Hub and is kept untouched.'))
  return atomic(db, async (tx) => {
    const meta = await getMeta(tx, docId)
    if (!meta.pageOrder.includes(page.id)) throw new Error('That page is no longer in this notebook.')
    if(expectedRev!==undefined){
      const stored=await tx.objectStore('pages').get([docId,page.id])
      if((stored?.data.rev??0)!==expectedRev) throw new Error('This page changed in another tab. Reopen the notebook before editing.')
    }
    await writePage(tx, docId, page, now)
    await tx.objectStore('docs').put({ ...meta, updatedAt: now })
  })
}

export function setCurrentPage(db: Db, docId: string, index: number): Promise<void> {
  return atomic(db, async (tx) => {
    const meta = await getMeta(tx, docId)
    const current = Math.max(0, Math.min(index, meta.pageOrder.length - 1))
    if (current !== meta.current) await tx.objectStore('docs').put({ ...meta, current })
  })
}

/** Inserts a page at `index` (clamped) and makes it the current one. */
export function insertPage(db: Db, docId: string, index: number, page: Page, now = Date.now()): Promise<DocMeta> {
  return atomic(db, async (tx) => {
    const meta = await getMeta(tx, docId)
    if (meta.pageOrder.length >= MAX_PAGES) throw new Error(`A notebook holds up to ${MAX_PAGES} pages.`)
    if (meta.pageOrder.includes(page.id)) throw new Error('That page is already in this notebook.')
    const at = Math.max(0, Math.min(index, meta.pageOrder.length))
    const pageOrder = [...meta.pageOrder.slice(0, at), page.id, ...meta.pageOrder.slice(at)]
    await writePage(tx, docId, page, now)
    const next = { ...meta, pageOrder, current: at, updatedAt: now }
    await tx.objectStore('docs').put(next)
    return next
  })
}

/** Inserts several pages in one transaction (a PDF import): all of them or none. The first becomes current. */
export function insertPages(db: Db, docId: string, index: number, list: Page[], now = Date.now()): Promise<DocMeta> {
  return atomic(db, async (tx) => {
    const meta = await getMeta(tx, docId)
    if (!list.length) return meta
    if (meta.pageOrder.length + list.length > MAX_PAGES) throw new Error(`A notebook holds up to ${MAX_PAGES} pages. This would make ${meta.pageOrder.length + list.length}.`)
    const at = Math.max(0, Math.min(index, meta.pageOrder.length))
    const seen = new Set(meta.pageOrder)
    for (const page of list) {
      if (seen.has(page.id)) throw new Error('That page is already in this notebook.')
      seen.add(page.id)
      await writePage(tx, docId, page, now)
    }
    const pageOrder = [...meta.pageOrder.slice(0, at), ...list.map((x) => x.id), ...meta.pageOrder.slice(at)]
    const next = { ...meta, pageOrder, current: at, updatedAt: now }
    await tx.objectStore('docs').put(next)
    return next
  })
}

export function addPage(db: Db, docId: string, index: number, paper: Template | Paper, now = Date.now()): Promise<{ meta: DocMeta; page: Page }> {
  const spec = typeof paper === 'string' ? { template: paper } : paper
  const page: Page = {
    ...newPage(uid(), spec.template),
    ...(spec.spacing && spec.spacing !== 'normal' ? { spacing: spec.spacing } : {}),
    ...(spec.landscape ? { landscape: true } : {}),
  }
  return insertPage(db, docId, index, page, now).then((meta) => ({ meta, page }))
}

/** A copy of the whole page (ink, text, pictures and PDF background) with fresh ids, placed right after the original. */
export function duplicatePage(db: Db, docId: string, source: Page, index: number, now = Date.now()): Promise<{ meta: DocMeta; page: Page }> {
  // A copy of an unreadable page would be an empty page that looks like a real one.
  if (source.locked) return Promise.reject(new Error('This page was made by a newer version of College Hub and is kept untouched.'))
  const page: Page = {
    id: uid(),
    template: source.template,
    ...(source.spacing ? { spacing: source.spacing } : {}),
    ...(source.landscape ? { landscape: true } : {}),
    // Pictures and PDFs are shared by their hash, so a copy costs no extra space.
    ...(source.background ? { background: { ...source.background } } : {}),
    ...(source.objects?.length ? { objects: source.objects.map((o) => ({ ...o, id: uid() })) } : {}),
    rev: 0,
    strokes: source.strokes.map((s) => ({ ...s, id: uid(), pts: s.pts.slice() })),
  }
  return insertPage(db, docId, index, page, now).then((meta) => ({ meta, page }))
}

/** Removes a page. The last page cannot be removed. The caller keeps the page to offer Undo. */
export function removePage(db: Db, docId: string, pageId: string, now = Date.now()): Promise<DocMeta> {
  return atomic(db, async (tx) => {
    const meta = await getMeta(tx, docId)
    const at = meta.pageOrder.indexOf(pageId)
    if (at < 0) throw new Error('That page is no longer in this notebook.')
    if (meta.pageOrder.length === 1) throw new Error('A notebook needs at least one page.')
    const pageOrder = meta.pageOrder.filter((p) => p !== pageId)
    await tx.objectStore('pages').delete([docId, pageId])
    // Queued writes for a deleted page are dropped. Phase 5 replaces this with a tombstone when sync exists.
    let cur = await tx.objectStore('outbox').index('by-doc').openCursor(docId)
    while (cur) {
      if (cur.value.pageId === pageId) await cur.delete()
      cur = await cur.continue()
    }
    // Removing a page before the current one shifts it up; removing the current one lands on its neighbour.
    const current = Math.min(at < meta.current ? meta.current - 1 : meta.current, pageOrder.length - 1)
    const next = { ...meta, pageOrder, current, updatedAt: now }
    await tx.objectStore('docs').put(next)
    return next
  })
}

/** Moves a page from one position to another. Only the order record changes. */
export function movePage(db: Db, docId: string, from: number, to: number, now = Date.now()): Promise<DocMeta> {
  return atomic(db, async (tx) => {
    const meta = await getMeta(tx, docId)
    const n = meta.pageOrder.length
    if (from < 0 || from >= n || to < 0 || to >= n || from === to) return meta
    const pageOrder = meta.pageOrder.slice()
    const [moved] = pageOrder.splice(from, 1)
    pageOrder.splice(to, 0, moved!)
    const next = { ...meta, pageOrder, current: to, updatedAt: now }
    await tx.objectStore('docs').put(next)
    return next
  })
}
