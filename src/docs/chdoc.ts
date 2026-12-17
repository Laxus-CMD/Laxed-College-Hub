import { unzipSync, zipSync, type Zippable } from 'fflate'
import { putAsset, sha256Hex, sniffImage } from './assets'
import type { Db, DocMeta } from './db'
import { decodePage, encodePage, type EncodedPage } from './ink'
import { pageAssets } from './objects'
import { MAX_PAGES, loadDocument, uid } from './pages'
import { looksLikePdf } from './pdf'
import { cleanTitle, COVERS, type Cover } from './registry'

/**
 * `.chdoc`: one notebook as a zip a person can keep, copy or move to another device. It is the backup of last resort,
 * so it is plain: `manifest.json`, one JSON file per page, and every picture or PDF by its SHA-256.
 * Reading one is treated as reading untrusted input: sizes are capped, names are checked, hashes are verified,
 * and every page goes through the same validation as a stored page.
 */

export const CHDOC_FORMAT = 'college-hub-doc'
export const CHDOC_VERSION = 1
export const MAX_CHDOC_BYTES = 250 * 1024 * 1024
const MAX_UNZIPPED_BYTES = 400 * 1024 * 1024
const MAX_MANIFEST_BYTES = 2 * 1024 * 1024
const MAX_ENTRIES = MAX_PAGES + 1200

export class ChdocError extends Error {
  override name = 'ChdocError'
}

interface Manifest {
  format: typeof CHDOC_FORMAT
  version: number
  exportedAt: string
  app: { name: 'College Hub'; version: string }
  document: { title: string; cover: string; kind: DocMeta['kind']; pageCount: number;subjectId?:string|null;current?:number; favourite?: boolean; bookmarks?: string[] }
  pages: { id: string; file: string }[]
  assets: { hash: string; mime: string; size: number }[]
}

const pageFile = (i: number) => `pages/${String(i + 1).padStart(4, '0')}.json`
const enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v))

/** Writes a notebook to a zip. Throws `ChdocError` if a picture or PDF it needs is not on this device. */
export async function exportChdoc(db: Db, docId: string, appVersion: string, now = new Date()): Promise<Blob> {
  const loaded = await loadDocument(db, docId)
  if (!loaded) throw new ChdocError('This notebook is no longer on this device.')
  if(loaded.pages.some(p=>p.locked))throw new ChdocError('Update College Hub before backing up a notebook with unreadable pages.')
  const files: Zippable = {}
  const assets: Manifest['assets'] = []
  for (const hash of new Set(loaded.pages.flatMap((p) => pageAssets(p)))) {
    const row = await db.get('assets', hash)
    if (!row) throw new ChdocError('A picture or PDF in this notebook is missing from this device, so it cannot be exported whole.')
    assets.push({ hash, mime: row.mime, size: row.size })
    // Pictures and PDFs are already compressed; storing them avoids wasted work.
    files[`assets/${hash}`] = [new Uint8Array(row.bytes), { level: 0 }]
  }
  loaded.pages.forEach((p, i) => (files[pageFile(i)] = enc(encodePage(p))))
  const manifest: Manifest = {
    format: CHDOC_FORMAT,
    version: CHDOC_VERSION,
    exportedAt: now.toISOString(),
    app: { name: 'College Hub', version: appVersion },
    document: { title: loaded.meta.title, cover: loaded.meta.cover, kind: loaded.meta.kind, pageCount: loaded.pages.length,subjectId:loaded.meta.subjectId,current:loaded.meta.current, favourite: loaded.meta.favourite, bookmarks: (loaded.meta.bookmarks ?? []).filter((id) => loaded.meta.pageOrder.includes(id)) },
    pages: loaded.pages.map((p, i) => ({ id: p.id, file: pageFile(i) })),
    assets,
  }
  files['manifest.json'] = enc(manifest)
  return new Blob([zipSync(files, { level: 6 }) as BlobPart], { type: 'application/zip' })
}

const ENTRY = /^(manifest\.json|pages\/\d{4}\.json|assets\/[0-9a-f]{64})$/
const HASH = /^[0-9a-f]{64}$/

/** Reads a `.chdoc` and adds it as a NEW notebook. Nothing existing is touched. Throws `ChdocError` with a plain reason. */
export async function importChdoc(db: Db, file: Blob, now = Date.now()): Promise<DocMeta> {
  if (file.size === 0) throw new ChdocError('That file is empty.')
  if (file.size > MAX_CHDOC_BYTES) throw new ChdocError('That file is too large to import.')
  let entries: Record<string, Uint8Array>
  let total = 0
  let count = 0
  try {
    entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      // Decided from the sizes in the zip's directory, before anything is inflated, so a small file cannot expand into memory.
      filter: (f) => {
        if (++count > MAX_ENTRIES) throw new ChdocError('That file holds too many parts.')
        if (!ENTRY.test(f.name)) return false
        total += f.originalSize
        if (total > MAX_UNZIPPED_BYTES) throw new ChdocError('That file is too large once opened.')
        if (f.name === 'manifest.json' && f.originalSize > MAX_MANIFEST_BYTES) throw new ChdocError('That file is not a College Hub notebook.')
        return true
      },
    })
  } catch (err) {
    throw err instanceof ChdocError ? err : new ChdocError('That file is not a College Hub notebook, or it is damaged.')
  }
  const manifest = readManifest(entries['manifest.json'])

  // Pages first: they decide which files are needed.
  const pages = manifest.pages.map(({ id, file: name }) => {
    const raw = entries[name]
    if (!raw) throw new ChdocError('A page is missing from that file.')
    let parsed: EncodedPage
    try {
      parsed = JSON.parse(new TextDecoder().decode(raw)) as EncodedPage
      const page = decodePage(parsed)
      if (page.id !== id) throw new Error('id')
      return page
    } catch {
      throw new ChdocError('That notebook was made by a newer version of College Hub, or a page in it is damaged.')
    }
  })

  // A whiteboard is one page that knows it is a board, and no page of a notebook is.
  const isBoard = manifest.document.kind === 'whiteboard'
  if (isBoard && pages.length !== 1) throw new ChdocError('That whiteboard is damaged.')
  for (const p of pages) {
    if (isBoard) p.board = true
    else delete p.board
  }

  const declared = new Map(manifest.assets.map((a) => [a.hash, a]))
  for (const hash of new Set(pages.flatMap((p) => pageAssets(p)))) if (!declared.has(hash)) throw new ChdocError('A picture or PDF is missing from that file.')

  const verified: { bytes: ArrayBuffer; mime: string }[] = []
  for (const a of manifest.assets) {
    const bytes = entries[`assets/${a.hash}`]
    if (!bytes) throw new ChdocError('A picture or PDF is missing from that file.')
    // The name says what it should be; the bytes must agree, or the file is not trusted.
    if ((await sha256Hex(bytes)) !== a.hash) throw new ChdocError('A picture or PDF in that file is damaged.')
    const kind = a.mime === 'application/pdf' ? (looksLikePdf(bytes) ? a.mime : null) : sniffImage(bytes)
    if (!kind || kind !== a.mime) throw new ChdocError('A picture or PDF in that file is not what it says it is.')
    verified.push({ bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, mime: a.mime })
  }

  const doc: DocMeta = {
    id: uid(),
    kind: manifest.document.kind,
    title: cleanTitle(manifest.document.title),
    cover: (COVERS as readonly string[]).includes(manifest.document.cover) ? (manifest.document.cover as Cover) : 'slate',
    pageOrder: pages.map((p) => p.id),
    current: Number.isInteger(manifest.document.current)?Math.max(0,Math.min(pages.length-1,manifest.document.current!)):0,
    subjectId: typeof manifest.document.subjectId==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(manifest.document.subjectId)?manifest.document.subjectId:null,
    favourite: manifest.document.favourite === true,
    bookmarks: Array.isArray(manifest.document.bookmarks) ? pages.map((p) => p.id).filter((id) => (manifest.document.bookmarks as unknown[]).includes(id)) : [],
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: now,
    schema: 1,
  }
  // Pictures first (they are content-addressed, so an interrupted import leaves only harmless unused files),
  // then the notebook, its pages and their queue entries together.
  for (const v of verified) await putAsset(db, v.bytes, v.mime, now)
  const tx = db.transaction(['docs', 'pages', 'outbox'], 'readwrite')
  try {
    await tx.objectStore('docs').add(doc)
    for (const p of pages) {
      await tx.objectStore('pages').put({ docId: doc.id, pageId: p.id, data: encodePage(p), updatedAt: now })
      await tx.objectStore('outbox').put({ opId: `op-${uid()}`, docId: doc.id, pageId: p.id, rev: p.rev, createdAt: now })
    }
  } catch (err) {
    try {
      tx.abort()
    } catch {
      /* already finished */
    }
    await tx.done.catch(() => {})
    throw err
  }
  await tx.done
  return doc
}

function readManifest(raw: Uint8Array | undefined): Manifest {
  const bad = () => new ChdocError('That file is not a College Hub notebook.')
  if (!raw) throw bad()
  let m: Partial<Manifest>
  try {
    m = JSON.parse(new TextDecoder().decode(raw)) as Partial<Manifest>
  } catch {
    throw bad()
  }
  if (!m || m.format !== CHDOC_FORMAT) throw bad()
  if (m.version !== CHDOC_VERSION) throw new ChdocError('That notebook was made by a newer version of College Hub. Update the app to open it.')
  const d = m.document
  if (!d || typeof d.title !== 'string' || typeof d.cover !== 'string' || (d.kind !== 'notebook' && d.kind !== 'whiteboard')) throw bad()
  if (!Array.isArray(m.pages) || m.pages.length < 1 || m.pages.length > MAX_PAGES) throw new ChdocError(`A notebook holds 1 to ${MAX_PAGES} pages.`)
  const ids = new Set<string>()
  for (const p of m.pages) {
    if (!p || typeof p.id !== 'string' || !p.id || p.id.length > 80 || ids.has(p.id) || typeof p.file !== 'string' || !/^pages\/\d{4}\.json$/.test(p.file)) throw bad()
    ids.add(p.id)
  }
  if (!Array.isArray(m.assets) || m.assets.length > 1000) throw bad()
  for (const a of m.assets) if (!a || typeof a.hash !== 'string' || !HASH.test(a.hash) || typeof a.mime !== 'string') throw bad()
  return m as Manifest
}
