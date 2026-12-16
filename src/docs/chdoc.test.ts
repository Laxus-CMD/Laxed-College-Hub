import 'fake-indexeddb/auto'
import { unzipSync, zipSync, type Zippable } from 'fflate'
import { beforeEach, describe, expect, it } from 'vitest'
import { putAsset, sha256Hex } from './assets'
import { CHDOC_FORMAT, ChdocError, exportChdoc, importChdoc } from './chdoc'
import { openDocsDb, type Db } from './db'
import { encodePage, newPage, type Stroke } from './ink'
import { addPage, loadDocument, savePage } from './pages'
import { createDoc, listDocs, setBookmarks, setFavourite } from './registry'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const PDF = new TextEncoder().encode('%PDF-1.7 body')
const stroke: Stroke = { id: 's1', tool: 'pen', color: '#2563eb', size: 3, pts: [1, 2, 0.5, 30, 40, 0.5] }
const enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v))

let n = 0
let db: Db
beforeEach(async () => {
  db = await openDocsDb({ kind: 'account', id: `cd${n++}` })
})

async function seed(): Promise<string> {
  const doc = await createDoc(db, { title: 'Organic chemistry', cover: 'teal' })
  const png = await putAsset(db, PNG.buffer.slice(0) as ArrayBuffer, 'image/png')
  const pdf = await putAsset(db, PDF.buffer.slice(0) as ArrayBuffer, 'application/pdf')
  const first = (await loadDocument(db, doc.id))!.pages[0]!
  await savePage(db, doc.id, { ...first, strokes: [stroke], rev: 1, objects: [{ kind: 'image', id: 'i1', x: 5, y: 5, w: 100, h: 80, asset: png, alt: 'Benzene' }, { kind: 'text', id: 't1', x: 9, y: 9, w: 120, size: 20, color: '#1f2937', text: 'Résumé ✓' }] })
  const second = await addPage(db, doc.id, 1, { template: 'grid', spacing: 'wide' })
  await savePage(db, doc.id, { ...second.page, background: { asset: pdf, page: 2, w: 820, h: 1060 }, rev: 1 })
  return doc.id
}

const build = (parts: Zippable) => new Blob([zipSync(parts) as BlobPart])
async function good(): Promise<Record<string, Uint8Array>> {
  const id = await seed()
  return unzipSync(new Uint8Array(await (await exportChdoc(db, id, '2.0.0')).arrayBuffer()))
}
const withEntries = (entries: Record<string, Uint8Array>, patch: Zippable = {}) => build({ ...entries, ...patch })

describe('what a backup remembers', () => {
  it('keeps the favourite mark and the bookmarks of pages it holds', async () => {
    const id = await seed()
    const page = (await loadDocument(db, id))!.pages[1]!.id
    await setFavourite(db, id, true)
    await setBookmarks(db, id, [page, 'a-page-deleted-since'])
    const back = await importChdoc(db, await exportChdoc(db, id, '2.0.0'))
    expect(back).toMatchObject({ favourite: true, bookmarks: [page] })
  })
})

describe('export', () => {
  it('writes a manifest, one file per page, and each picture or PDF once by hash', async () => {
    const e = await good()
    expect(Object.keys(e).sort()).toEqual(['assets/' + (await sha256Hex(PDF)), 'assets/' + (await sha256Hex(PNG)), 'manifest.json', 'pages/0001.json', 'pages/0002.json'].sort())
    const m = JSON.parse(new TextDecoder().decode(e['manifest.json']))
    expect(m).toMatchObject({ format: CHDOC_FORMAT, version: 1, app: { name: 'College Hub', version: '2.0.0' }, document: { title: 'Organic chemistry', cover: 'teal', pageCount: 2 } })
    expect(m.assets).toHaveLength(2)
  })

  it('refuses, rather than quietly dropping, a picture that is missing from the device', async () => {
    const id = await seed()
    await db.clear('assets')
    await expect(exportChdoc(db, id, '2.0.0')).rejects.toThrow(/missing from this device/)
  })

  it('refuses a notebook that is gone', async () => {
    await expect(exportChdoc(db, 'nope', '1')).rejects.toBeInstanceOf(ChdocError)
  })
})

describe('import', () => {
  it('round trips: a new notebook with the same pages, ink, text, pictures, PDF background and paper', async () => {
    const id = await seed()
    const blob = await exportChdoc(db, id, '2.0.0')
    const into = await openDocsDb({ kind: 'account', id: `other${n++}` })
    const doc = await importChdoc(into, blob)
    expect(doc.id).not.toBe(id)
    expect(doc).toMatchObject({ title: 'Organic chemistry', cover: 'teal', favourite: false })
    const a = (await loadDocument(db, id))!.pages.map((p) => encodePage(p))
    const b = (await loadDocument(into, doc.id))!.pages.map((p) => encodePage(p))
    expect(b).toEqual(a)
    expect(await into.count('assets')).toBe(2)
    expect(await into.count('outbox')).toBe(2)
    expect(new Uint8Array((await into.get('assets', await sha256Hex(PNG)))!.bytes)).toEqual(PNG)
  })

  it('adds beside what is there and never replaces it', async () => {
    const id = await seed()
    const blob = await exportChdoc(db, id, '2.0.0')
    await importChdoc(db, blob)
    await importChdoc(db, blob)
    expect(await listDocs(db)).toHaveLength(3)
    expect(await db.count('assets')).toBe(2)
  })

  it.each([
    ['an empty file', () => new Blob([])],
    ['something that is not a zip', () => new Blob(['hello'])],
    ['a zip with no manifest', () => build({ 'pages/0001.json': enc({}) })],
    ['a different format', () => build({ 'manifest.json': enc({ format: 'other', version: 1 }) })],
  ])('refuses %s with a plain message', async (_n, make) => {
    await expect(importChdoc(db, make())).rejects.toBeInstanceOf(ChdocError)
    expect(await listDocs(db)).toHaveLength(0)
  })

  it('refuses a notebook from a newer version and says to update', async () => {
    const e = await good()
    const m = JSON.parse(new TextDecoder().decode(e['manifest.json']))
    await expect(importChdoc(db, withEntries(e, { 'manifest.json': enc({ ...m, version: 2 }) }))).rejects.toThrow(/newer version/)
  })

  it('refuses a page with an unknown schema or the wrong id, and imports nothing', async () => {
    const e = await good()
    const page = JSON.parse(new TextDecoder().decode(e['pages/0001.json']))
    await expect(importChdoc(db, withEntries(e, { 'pages/0001.json': enc({ ...page, schema: 9 }) }))).rejects.toThrow(/newer version|damaged/)
    await expect(importChdoc(db, withEntries(e, { 'pages/0001.json': enc({ ...page, id: 'someone-else' }) }))).rejects.toThrow(/damaged/)
    expect(await listDocs(db)).toHaveLength(1) // only the notebook this test started with
  })

  it('refuses a picture whose bytes do not match its hash, or are not what the manifest says', async () => {
    const e = await good()
    const key = 'assets/' + (await sha256Hex(PNG))
    await expect(importChdoc(db, withEntries(e, { [key]: new Uint8Array([...PNG, 9]) }))).rejects.toThrow(/damaged/)
    // An SVG with a matching hash is still not a picture the app will keep.
    const svg = new TextEncoder().encode('<svg onload="alert(1)"/>')
    const h = await sha256Hex(svg)
    const m = JSON.parse(new TextDecoder().decode(e['manifest.json']))
    m.assets = [{ hash: h, mime: 'image/png', size: svg.length }, ...m.assets.filter((a: { mime: string }) => a.mime === 'application/pdf')]
    const page = JSON.parse(new TextDecoder().decode(e['pages/0001.json']))
    page.objects = [{ ...page.objects[0], asset: h }]
    await expect(importChdoc(db, withEntries(e, { 'manifest.json': enc(m), [`assets/${h}`]: svg, 'pages/0001.json': enc(page) }))).rejects.toThrow(/not what it says/)
    expect(await db.count('assets')).toBe(2) // only the ones from seed(); nothing from the refused file
  })

  it('refuses a page that needs a picture the file does not carry', async () => {
    const e = await good()
    const m = JSON.parse(new TextDecoder().decode(e['manifest.json']))
    m.assets = []
    const copy = { ...e }
    delete copy['assets/' + (await sha256Hex(PNG))]
    delete copy['assets/' + (await sha256Hex(PDF))]
    await expect(importChdoc(db, withEntries(copy, { 'manifest.json': enc(m) }))).rejects.toThrow(/missing from that file/)
  })

  it('ignores entries with odd names, including path tricks', async () => {
    const e = await good()
    const doc = await importChdoc(db, withEntries(e, { '../../evil.js': enc('x'), 'pages/../../x': enc('x'), '/etc/passwd': enc('x'), 'assets/not-a-hash': enc('x') }))
    expect(doc.pageOrder).toHaveLength(2)
  })

  it('does not inflate a zip bomb: it is refused from the sizes in its directory', async () => {
    const e = await good()
    const bomb = new Uint8Array(420 * 1024 * 1024) // compresses to a few hundred KB
    await expect(importChdoc(db, withEntries(e, { ['assets/' + 'a'.repeat(64)]: [bomb, { level: 9 }] }))).rejects.toThrow(/too large once opened/)
    expect(await listDocs(db)).toHaveLength(1)
  }, 30000)

  it('refuses a duplicate page id in the manifest', async () => {
    const e = await good()
    const m = JSON.parse(new TextDecoder().decode(e['manifest.json']))
    m.pages[1].id = m.pages[0].id
    await expect(importChdoc(db, withEntries(e, { 'manifest.json': enc(m) }))).rejects.toBeInstanceOf(ChdocError)
  })
})

describe('an untouched page encodes the same after a round trip', () => {
  it('keeps plain pages plain', async () => {
    const doc = await createDoc(db, { title: 'Plain' })
    const blob = await exportChdoc(db, doc.id, '1')
    const copy = await importChdoc(db, blob)
    expect((await loadDocument(db, copy.id))!.pages.map((p) => encodePage(p))).toEqual([encodePage(newPage((await loadDocument(db, doc.id))!.pages[0]!.id))])
  })
})
