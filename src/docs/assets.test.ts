import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { MAX_IMAGE_BYTES, MAX_IMAGE_EDGE, ImageRefused, gcAssets, getAsset, prepareImage, putAsset, sha256Hex, sniffImage, type Decoded } from './assets'
import { openDocsDb, type Db } from './db'
import { newPage } from './ink'
import { addPage, savePage } from './pages'
import { createDoc } from './registry'

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]
const JPG = [0xff, 0xd8, 0xff, 0xe0, 0, 0]
const GIF = [...'GIF89a'].map((c) => c.charCodeAt(0))
const WEBP = [...'RIFF'].map((c) => c.charCodeAt(0)).concat([1, 0, 0, 0], [...'WEBP'].map((c) => c.charCodeAt(0)))
const u8 = (a: number[]) => new Uint8Array(a)
const blob = (a: number[]) => new Blob([u8(a)])
const decoder = (w: number, h: number, scale?: Decoded['scaled']) => async (): Promise<Decoded> => ({ width: w, height: h, scaled: scale ?? (async () => null) })

describe('sniffImage', () => {
  it('recognises the four formats by their first bytes', () => {
    expect(sniffImage(u8(PNG))).toBe('image/png')
    expect(sniffImage(u8(JPG))).toBe('image/jpeg')
    expect(sniffImage(u8(GIF))).toBe('image/gif')
    expect(sniffImage(u8(WEBP))).toBe('image/webp')
  })
  it('refuses SVG, HTML, PDF and an empty file', () => {
    for (const text of ['<svg xmlns="http://www.w3.org/2000/svg"/>', '<!doctype html>', '%PDF-1.7', '']) expect(sniffImage(new TextEncoder().encode(text))).toBeNull()
  })
})

describe('prepareImage', () => {
  it('accepts a real picture and reports its size', async () => {
    const r = await prepareImage(blob(PNG), decoder(300, 200))
    expect(r).toMatchObject({ mime: 'image/png', width: 300, height: 200 })
  })
  it('judges by content, not by what the file says it is', async () => {
    const lying = new File([new TextEncoder().encode('<svg onload="alert(1)"/>')], 'cat.png', { type: 'image/png' })
    await expect(prepareImage(lying, decoder(1, 1))).rejects.toThrow(/Only PNG, JPEG, WebP and GIF/)
  })
  it('refuses empty, oversized, unreadable and absurdly large pictures with a plain message', async () => {
    await expect(prepareImage(new Blob([]), decoder(1, 1))).rejects.toThrow(/empty/)
    await expect(prepareImage(new Blob([new Uint8Array(MAX_IMAGE_BYTES + 1)]), decoder(1, 1))).rejects.toThrow(/10 MB/)
    await expect(prepareImage(blob(PNG), async () => { throw new Error('x') })).rejects.toThrow(/could not be read/)
    await expect(prepareImage(blob(PNG), decoder(20000, 20000))).rejects.toThrow(/too large/)
    await expect(prepareImage(blob(PNG), decoder(0, 5))).rejects.toBeInstanceOf(ImageRefused)
  })
  it('scales a large photo down and reports the new size', async () => {
    const small = new Uint8Array([...JPG, 9]).buffer
    const r = await prepareImage(blob(JPG), decoder(4800, 2400, async (edge) => (edge === MAX_IMAGE_EDGE ? { bytes: small, mime: 'image/jpeg' } : null)))
    expect(r).toMatchObject({ mime: 'image/jpeg', width: 2400, height: 1200 })
    expect(r.bytes).toBe(small)
  })
  it('keeps the original when scaling fails', async () => {
    const r = await prepareImage(blob(PNG), decoder(5000, 5000, async () => { throw new Error('no canvas') }))
    expect(r).toMatchObject({ width: 5000, height: 5000 })
  })
})

describe('asset store', () => {
  let db: Db
  let n = 0
  beforeEach(async () => {
    db = await openDocsDb({ kind: 'account', id: `as${n++}` })
  })

  it('stores the same bytes once, by hash', async () => {
    const a = await putAsset(db, u8(PNG).buffer, 'image/png')
    const b = await putAsset(db, u8(PNG).buffer, 'image/png')
    expect(a).toBe(b)
    expect(a).toBe(await sha256Hex(u8(PNG)))
    expect(await db.count('assets')).toBe(1)
    expect((await getAsset(db, a))!.size).toBe(PNG.length)
  })

  it('removes only the pictures no page uses', async () => {
    const used = await putAsset(db, u8(PNG).buffer, 'image/png')
    const unused = await putAsset(db, u8(JPG).buffer, 'image/jpeg')
    const doc = await createDoc(db, { title: 'T' })
    const { page } = await addPage(db, doc.id, 1, 'lined')
    await savePage(db, doc.id, { ...newPage(page.id), objects: [{ kind: 'image', id: 'i', x: 0, y: 0, w: 50, h: 50, asset: used, alt: '' }], rev: 1 })
    expect(await gcAssets(db)).toBe(1)
    expect(await getAsset(db, used)).toBeDefined()
    expect(await getAsset(db, unused)).toBeUndefined()
  })

  it('opens a version 1 database and adds the picture store without losing documents', async () => {
    const { openDB } = await import('idb')
    const name = 'college-hub-docs-u-old'
    const old = await openDB(name, 1, {
      upgrade(d) {
        d.createObjectStore('docs', { keyPath: 'id' }).createIndex('by-updated', 'updatedAt')
        d.createObjectStore('pages', { keyPath: ['docId', 'pageId'] }).createIndex('by-doc', 'docId')
        d.createObjectStore('outbox', { keyPath: 'opId' }).createIndex('by-doc', 'docId')
      },
    })
    await old.put('docs', { id: 'd1', title: 'Kept' })
    old.close()
    const upgraded = await openDocsDb({ kind: 'account', id: 'old' })
    expect((await upgraded.get('docs', 'd1'))!.title).toBe('Kept')
    expect(upgraded.objectStoreNames.contains('assets')).toBe(true)
  })
})
