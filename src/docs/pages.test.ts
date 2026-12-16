import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { openDocsDb, type Db } from './db'
import { newPage, type Stroke } from './ink'
import { MAX_PAGES, addPage, duplicatePage, insertPage, insertPages, loadDocument, movePage, removePage, savePage, setCurrentPage } from './pages'
import { createDoc } from './registry'

let n = 0
let db: Db
let docId: string
const stroke = (id: string): Stroke => ({ id, tool: 'pen', color: '#000', size: 3, pts: [1, 2, 0.5, 3, 4, 0.5] })

beforeEach(async () => {
  db = await openDocsDb({ kind: 'account', id: `pg${n++}` })
  docId = (await createDoc(db, { title: 'T' })).id
})

const order = async () => (await loadDocument(db, docId))!.meta.pageOrder

describe('pages', () => {
  it('loads a new notebook with one empty page even though no page row exists yet', async () => {
    const l = (await loadDocument(db, docId))!
    expect(l.pages).toHaveLength(1)
    expect(l.pages[0]!.strokes).toEqual([])
    expect(await db.count('pages')).toBe(0)
  })

  it('returns null for a notebook that is not here', async () => {
    expect(await loadDocument(db, 'nope')).toBeNull()
  })

  it('writes the page and its outbox entry together, and keeps the page after a reload', async () => {
    const l = (await loadDocument(db, docId))!
    const p = { ...l.pages[0]!, strokes: [stroke('s1')], rev: 1 }
    await savePage(db, docId, p)
    expect(await db.count('outbox')).toBe(1)
    const again = (await loadDocument(db, docId))!
    expect(again.pages[0]!.strokes).toHaveLength(1)
  })

  it('refuses to save a page that is not in the notebook, and writes nothing', async () => {
    await expect(savePage(db, docId, newPage('stranger'))).rejects.toThrow(/no longer in this notebook/)
    expect(await db.count('pages')).toBe(0)
    expect(await db.count('outbox')).toBe(0)
  })

  it('adds pages at a position and makes the new page current', async () => {
    const first = (await order())[0]!
    const a = await addPage(db, docId, 1, 'grid')
    const b = await addPage(db, docId, 1, 'dotted')
    expect(await order()).toEqual([first, b.page.id, a.page.id])
    expect(b.meta.current).toBe(1)
    expect((await loadDocument(db, docId))!.pages.map((p) => p.template)).toEqual(['lined', 'dotted', 'grid'])
  })

  it('duplicates a page with new stroke ids and leaves the original alone', async () => {
    const l = (await loadDocument(db, docId))!
    const src = { ...l.pages[0]!, strokes: [stroke('s1')], rev: 1 }
    await savePage(db, docId, src)
    const { page } = await duplicatePage(db, docId, src, 1)
    expect(page.strokes[0]!.id).not.toBe('s1')
    expect(page.strokes[0]!.pts).toEqual(src.strokes[0]!.pts)
    expect(page.strokes[0]!.pts).not.toBe(src.strokes[0]!.pts)
    expect((await loadDocument(db, docId))!.pages[0]!.strokes[0]!.id).toBe('s1')
  })

  it('duplicates text, pictures and the PDF background too, and the copy survives a reload', async () => {
    const l = (await loadDocument(db, docId))!
    const src = {
      ...l.pages[0]!,
      rev: 1,
      background: { asset: 'a'.repeat(64), page: 2, text: 'Chapter 4', w: 820, h: 1060 },
      objects: [
        { id: 't1', kind: 'text' as const, x: 60, y: 52, w: 700, size: 21, color: '#1f2937', text: 'Binary search trees' },
        { id: 'i1', kind: 'image' as const, x: 60, y: 200, w: 300, h: 200, asset: 'b'.repeat(64), alt: 'A tree' },
      ],
    }
    await savePage(db, docId, src)
    const { page } = await duplicatePage(db, docId, src, 1)
    const copy = (await loadDocument(db, docId))!.pages[1]!
    expect(copy.id).toBe(page.id)
    expect(copy.background).toEqual(src.background)
    expect(copy.objects).toMatchObject([{ text: 'Binary search trees' }, { asset: 'b'.repeat(64), alt: 'A tree' }])
    expect(copy.objects!.some((o) => o.id === 't1' || o.id === 'i1')).toBe(false)
  })

  it('removes a page with its row and queued writes, but never the last page', async () => {
    const l = (await loadDocument(db, docId))!
    const second = await addPage(db, docId, 1, 'lined')
    await savePage(db, docId, { ...second.page, strokes: [stroke('x')], rev: 1 })
    await savePage(db, docId, { ...l.pages[0]!, strokes: [stroke('y')], rev: 1 })
    await removePage(db, docId, second.page.id)
    expect(await order()).toEqual([l.pages[0]!.id])
    expect(await db.get('pages', [docId, second.page.id])).toBeUndefined()
    expect((await db.getAll('outbox')).every((o) => o.pageId !== second.page.id)).toBe(true)
    await expect(removePage(db, docId, l.pages[0]!.id)).rejects.toThrow(/at least one page/)
    expect(await order()).toHaveLength(1)
  })

  it('can put a removed page back where it was (undo)', async () => {
    const a = await addPage(db, docId, 1, 'grid')
    const withInk = { ...a.page, strokes: [stroke('z')], rev: 1 }
    await savePage(db, docId, withInk)
    await removePage(db, docId, a.page.id)
    await insertPage(db, docId, 1, withInk)
    const l = (await loadDocument(db, docId))!
    expect(l.pages[1]!.id).toBe(a.page.id)
    expect(l.pages[1]!.strokes[0]!.id).toBe('z')
  })

  it('reorders pages and ignores out-of-range moves', async () => {
    const a = await addPage(db, docId, 1, 'grid')
    const b = await addPage(db, docId, 2, 'dotted')
    const before = await order()
    await movePage(db, docId, 2, 0)
    expect(await order()).toEqual([b.page.id, before[0], a.page.id])
    await movePage(db, docId, 0, 9)
    await movePage(db, docId, -1, 1)
    expect(await order()).toEqual([b.page.id, before[0], a.page.id])
  })

  it('keeps the current page in range', async () => {
    await addPage(db, docId, 1, 'grid')
    await setCurrentPage(db, docId, 99)
    expect((await loadDocument(db, docId))!.meta.current).toBe(1)
    await setCurrentPage(db, docId, -5)
    expect((await loadDocument(db, docId))!.meta.current).toBe(0)
  })

  it('rolls back the whole change when a step fails', async () => {
    const l = (await loadDocument(db, docId))!
    await expect(insertPage(db, docId, 0, { ...newPage(l.pages[0]!.id) })).rejects.toThrow(/already in this notebook/)
    expect(await order()).toHaveLength(1)
    expect(await db.count('pages')).toBe(0)
  })
})

describe('current page after removal', () => {
  it.each([
    [3, 0, 2],
    [3, 3, 2],
    [3, 1, 2],
    [2, 1, 1],
  ])('with current %i removing index %i lands on %i', async (cur, at, expected) => {
    // four pages; `cur` index is current
    for (let i = 0; i < 3; i++) await addPage(db, docId, 99, 'lined')
    await setCurrentPage(db, docId, cur)
    const ids = await order()
    const next = await removePage(db, docId, ids[at]!)
    expect(next.current).toBe(expected)
  })
})

describe('paper carries over', () => {
  it('a new page and a duplicate keep spacing and orientation', async () => {
    const a = await addPage(db, docId, 1, { template: 'grid', spacing: 'wide', landscape: true })
    expect(a.page).toMatchObject({ template: 'grid', spacing: 'wide', landscape: true })
    const d = await duplicatePage(db, docId, a.page, 2)
    expect(d.page).toMatchObject({ template: 'grid', spacing: 'wide', landscape: true })
    await savePage(db, docId, { ...d.page, rev: 1 })
    const l = (await loadDocument(db, docId))!
    expect(l.pages[2]).toMatchObject({ spacing: 'wide', landscape: true })
  })
})

describe('insertPages', () => {
  const pdfPage = (id: string) => ({ id, template: 'blank' as const, strokes: [], rev: 0, background: { asset: 'e'.repeat(64), page: 1, w: 820, h: 1060 } })

  it('adds several pages after a position in one step, and the first becomes current', async () => {
    const first = (await order())[0]!
    const meta = await insertPages(db, docId, 1, [pdfPage('a'), pdfPage('b'), pdfPage('c')])
    expect(meta.pageOrder).toEqual([first, 'a', 'b', 'c'])
    expect(meta.current).toBe(1)
    const loaded = (await loadDocument(db, docId))!
    expect(loaded.pages[2]!.background).toMatchObject({ page: 1 })
    expect(await db.count('pages')).toBe(3)
  })

  it('adds all of them or none: a failure part way leaves the notebook as it was', async () => {
    await expect(insertPages(db, docId, 1, [pdfPage('a'), pdfPage('a')])).rejects.toThrow(/already in this notebook/)
    expect(await order()).toHaveLength(1)
    expect(await db.count('pages')).toBe(0)
    expect(await db.count('outbox')).toBe(0)
  })

  it('refuses to go past the page limit', async () => {
    const many = Array.from({ length: MAX_PAGES }, (_, i) => pdfPage(`m${i}`))
    await expect(insertPages(db, docId, 1, many)).rejects.toThrow(/up to 500 pages/)
    expect(await order()).toHaveLength(1)
  })
})

describe('a page this version cannot read', () => {
  async function plant() {
    const a = await addPage(db, docId, 1, 'grid')
    await savePage(db, docId, { ...a.page, strokes: [stroke('keep')], rev: 1 })
    const row = (await db.get('pages', [docId, a.page.id]))!
    // As if a newer version had written it.
    await db.put('pages', { ...row, data: { ...row.data, schema: 99 as never } })
    return { id: a.page.id, original: (await db.get('pages', [docId, a.page.id]))! }
  }

  it('opens the notebook anyway, with that page held as locked', async () => {
    const { id } = await plant()
    const l = (await loadDocument(db, docId))!
    expect(l.pages).toHaveLength(2)
    expect(l.pages[1]).toMatchObject({ id, locked: true, strokes: [] })
    expect(l.pages[0]!.locked).toBeUndefined()
  })

  it('refuses every write of it, so its stored data stays exactly as it was', async () => {
    const { id, original } = await plant()
    const locked = (await loadDocument(db, docId))!.pages[1]!
    await expect(savePage(db, docId, locked)).rejects.toThrow(/newer version/)
    await expect(duplicatePage(db, docId, locked, 2)).rejects.toThrow(/newer version/)
    await expect(insertPage(db, docId, 0, { ...locked, id: 'z' })).rejects.toThrow(/newer version/)
    expect(await db.get('pages', [docId, id])).toEqual(original)
  })

  it('can still be reordered without touching its contents', async () => {
    const { id, original } = await plant()
    await movePage(db, docId, 1, 0)
    expect((await order())[0]).toBe(id)
    expect(await db.get('pages', [docId, id])).toEqual(original)
  })
})
