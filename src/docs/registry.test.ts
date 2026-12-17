import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { dbName, openDocsDb, ownerKey, type Db } from './db'
import { archiveDoc, cleanTitle, createDoc, deleteDoc, getDoc, listDocs, markOpened, renameDoc, setFavourite, TITLE_MAX, trashDoc } from './registry'
import { encodePage, newPage } from './ink'

let n = 0
let db: Db
beforeEach(async () => {
  db = await openDocsDb({ kind: 'account', id: `t${n++}` })
})

describe('owners', () => {
  it('keeps one database per owner', () => {
    expect(dbName({ kind: 'guest' })).toBe('college-hub-docs-guest')
    expect(ownerKey({ kind: 'account', id: 'abc' })).toBe('u-abc')
    expect(dbName({ kind: 'account', id: 'a' })).not.toBe(dbName({ kind: 'account', id: 'b' }))
  })

  it("never shows one owner's documents to another", async () => {
    const a = await openDocsDb({ kind: 'account', id: 'A' })
    const b = await openDocsDb({ kind: 'account', id: 'B' })
    await createDoc(a, { title: 'A only' })
    expect(await listDocs(b)).toEqual([])
    expect((await listDocs(a)).map((d) => d.title)).toEqual(['A only'])
  })
})

describe('registry', () => {
  it('creates a notebook with one page id and sane defaults', async () => {
    const d = await createDoc(db, { title: '  Organic   chemistry ' }, 1000)
    expect(d).toMatchObject({ kind: 'notebook', title: 'Organic chemistry', current: 0, favourite: false, archivedAt: null, schema: 1 })
    expect(d.pageOrder).toHaveLength(1)
    expect(await getDoc(db, d.id)).toEqual(d)
  })

  it('keeps Trash out of every other list, and brings a notebook back as it was', async () => {
    const a = await createDoc(db, { title: 'Open' })
    const b = await createDoc(db, { title: 'Archived' })
    await archiveDoc(db, b.id, true)
    await trashDoc(db, a.id, true)
    await trashDoc(db, b.id, true)
    expect(await listDocs(db)).toEqual([])
    expect(await listDocs(db, { archived: true })).toEqual([])
    expect((await listDocs(db, { trashed: true })).map((d) => d.title).sort()).toEqual(['Archived', 'Open'])
    await trashDoc(db, b.id, false)
    expect((await listDocs(db, { archived: true })).map((d) => d.title)).toEqual(['Archived'])
  })

  it('names a blank title and caps a long one', () => {
    expect(cleanTitle('   ')).toBe('Untitled notebook')
    expect(cleanTitle('x'.repeat(500))).toHaveLength(TITLE_MAX)
  })

  it('lists favourites first, then most recently opened, and hides archived by default', async () => {
    const a = await createDoc(db, { title: 'A' }, 1)
    const b = await createDoc(db, { title: 'B' }, 2)
    const c = await createDoc(db, { title: 'C' }, 3)
    await markOpened(db, a.id, 10)
    await setFavourite(db, c.id, true)
    await archiveDoc(db, b.id, true, 20)
    expect((await listDocs(db)).map((d) => d.title)).toEqual(['C', 'A'])
    expect((await listDocs(db, { archived: true })).map((d) => d.title)).toEqual(['B'])
    await archiveDoc(db, b.id, false)
    expect((await listDocs(db, { sort: 'title' })).map((d) => d.title)).toEqual(['C', 'A', 'B'])
  })

  it('searches titles without case', async () => {
    await createDoc(db, { title: 'Physics lab' })
    await createDoc(db, { title: 'History' })
    expect((await listDocs(db, { query: 'PHYS' })).map((d) => d.title)).toEqual(['Physics lab'])
  })

  it('renames, and renaming or favouriting a missing document does nothing', async () => {
    const d = await createDoc(db, { title: 'Old' }, 1)
    expect((await renameDoc(db, d.id, 'New', 5))?.updatedAt).toBe(5)
    expect(await renameDoc(db, 'missing', 'x')).toBeUndefined()
    expect((await listDocs(db))[0]!.title).toBe('New')
  })

  it('does not lose a rename when a favourite change lands at the same time', async () => {
    const d = await createDoc(db, { title: 'Old' })
    await Promise.all([renameDoc(db, d.id, 'Renamed'), setFavourite(db, d.id, true)])
    expect(await getDoc(db, d.id)).toMatchObject({ title: 'Renamed', favourite: true })
  })

  it('deletes the document with its pages and queued writes, and only those', async () => {
    const keep = await createDoc(db, { title: 'keep' })
    const gone = await createDoc(db, { title: 'gone' })
    for (const doc of [keep, gone]) {
      await db.put('pages', { docId: doc.id, pageId: 'p1', data: encodePage(newPage('p1')), updatedAt: 1 })
      await db.put('outbox', { opId: `op-${doc.id}`, docId: doc.id, pageId: 'p1', rev: 1, createdAt: 1 })
    }
    await deleteDoc(db, gone.id)
    expect(await getDoc(db, gone.id)).toBeUndefined()
    expect(await db.getAllFromIndex('pages', 'by-doc', gone.id)).toEqual([])
    expect(await db.getAllFromIndex('outbox', 'by-doc', gone.id)).toEqual([])
    expect(await db.getAllFromIndex('pages', 'by-doc', keep.id)).toHaveLength(1)
    expect(await db.getAllFromIndex('outbox', 'by-doc', keep.id)).toHaveLength(1)
  })
})
