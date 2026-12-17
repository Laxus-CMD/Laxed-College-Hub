import 'fake-indexeddb/auto'
import { openDB } from 'idb'
import { PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { BoardHistory, contentBox, dotGrid, eraseHits, fitTo, keepNear, keepObject, pickAt, pickIn, pickMost, REACH, recognise, shapePoints, sheetOf, snapPoints, stretch, strokeBox, transformScene, zoomAt, type Scene } from './board'
import { exportChdoc, importChdoc } from './chdoc'
import { dbName, openDocsDb } from './db'
import { decodePage, encodePage, pageSize, type Stroke } from './ink'
import { MAX_COORD, type TextObject } from './objects'
import { loadDocument, savePage } from './pages'
import { exportPdf } from './pdfExport'
import { createDoc, deleteFolder, fileDoc, getDoc, listFolders, saveFolder, setSubject } from './registry'

const ink = (id: string, pts: number[], more: Partial<Stroke> = {}): Stroke => ({ id, tool: 'pen', color: '#1f2937', size: 3, pts, ...more })
const sticky = (id: string, x: number, y: number): TextObject => ({ kind: 'text', id, x, y, w: 200, size: 20, color: '#1f2937', text: 'Idea', fill: '#fde68a' })
const scene: Scene = { strokes: [ink('a', [0, 0, 0.5, 100, 0, 0.5]), ink('b', [0, 300, 0.5, 100, 300, 0.5])], objects: [sticky('n', -50, -50)] }

describe('looking around', () => {
  it('zooms about the pointer, within limits', () => {
    const c = { x: 10, y: 20, z: 1 }
    const next = zoomAt(c, 2, 300, 200)
    expect([next.x + 300 / 2, next.y + 200 / 2]).toEqual([310, 220])
    expect(zoomAt(c, 99, 0, 0).z).toBe(6)
    expect(zoomAt(c, 0, 0, 0).z).toBe(0.1)
  })
  it('never loses the student in the empty part', () => {
    const c = keepNear({ x: 1e6, y: -1e6, z: 1 }, 800, 600)
    expect([c.x + 400, c.y + 300]).toEqual([REACH, -REACH])
  })
  it('shows all of it, without blowing up small things', () => {
    const c = fitTo({ x: 100, y: 100, w: 4000, h: 100 }, 1000, 800)
    expect(c.z).toBeLessThan(0.3)
    expect(c.x + 500 / c.z).toBeCloseTo(2100)
    expect(fitTo({ x: 0, y: 0, w: 5, h: 5 }, 1000, 800).z).toBe(1)
    expect(fitTo(null, 1000, 800)).toEqual({ x: -500, y: -400, z: 1 })
  })
  it('keeps the dots apart at every zoom', () => {
    for (const z of [0.1, 0.33, 1, 2.5, 6]) {
      const { step, fade } = dotGrid(z)
      expect(step * z).toBeGreaterThanOrEqual(22)
      expect(step * z).toBeLessThan(44)
      expect(fade).toBeGreaterThanOrEqual(0)
      expect(fade).toBeLessThanOrEqual(1)
    }
  })
})

describe('what is on it', () => {
  it('finds ink before the note under it, and boxes only what is all inside', () => {
    expect(pickAt(scene, 50, 1, 6)).toBe('a')
    expect(pickAt(scene, 50, 80, 6)).toBe('n')
    expect(pickAt(scene, 600, 600, 6)).toBeNull()
    expect([...pickIn(scene, { x: -20, y: -20, w: 200, h: 100 })]).toEqual(['a'])
    expect([...eraseHits(scene.strokes, 50, 300, 8)]).toEqual(['b'])
  })
  it('moves and scales what is chosen and nothing else, inside what can be stored', () => {
    const next = transformScene(scene, new Set(['a', 'n']), [2, 0, 0, 2, 10, 0])
    expect(next.strokes[1]).toBe(scene.strokes[1])
    expect(next.strokes[0]!.pts.slice(0, 2)).toEqual([10, 0])
    expect(next.objects[0]).toMatchObject({ x: -90, y: -100, w: 400, size: 40 })
    expect(Math.abs(keepObject({ ...sticky('x', 1e7, -1e7) }).x)).toBeLessThan(MAX_COORD)
  })
  it('makes a sheet with everything on it, from anywhere on the board', () => {
    const page = { id: 'p', template: 'dotted' as const, rev: 1, board: true, strokes: [ink('far', [-5000, -5000, 0.5, -3000, -4900, 0.5])], objects: [] }
    const s = sheetOf(page)
    const { w, h } = pageSize(s)
    const b = strokeBox(s.strokes[0]!)
    expect(b.x).toBeGreaterThan(0)
    expect(b.y).toBeGreaterThan(0)
    expect(b.x + b.w).toBeLessThan(w)
    expect(b.y + b.h).toBeLessThan(h)
    expect(sheetOf(page)).toBe(s)
  })
})

describe('shapes', () => {
  const rough = (f: (t: number) => [number, number], n = 60) => Array.from({ length: n }, (_, i) => [...f(i / (n - 1)), 0.5]).flat()
  it('makes a circle or a level line when asked to be even', () => {
    const b = contentBox({ strokes: [ink('c', shapePoints('ellipse', [0, 0], [100, 60], true), { size: 0 })], objects: [] })!
    expect(b.w).toBeCloseTo(b.h, 0)
    const line = shapePoints('line', [0, 0], [100, 6], true)
    expect(line.at(-2)).toBeCloseTo(0)
  })
  it('knows a rough line, circle and box, and leaves writing alone', () => {
    const line = recognise(rough((t) => [t * 300, Math.sin(t * 20) * 4]))!
    expect(line).toMatchObject({ shape: 'line' })
    expect(line.a[1]).toBe(line.b[1])
    expect(snapPoints(line).filter((_, i) => i % 3 === 1).every((y) => y === line.a[1])).toBe(true)
    // A hand that shakes on a tablet that reports every move is still a hand drawing a line.
    expect(recognise(rough((t) => [t * 300, t * 200 + (Math.round(t * 400) % 2)], 400))).toMatchObject({ shape: 'line' })
    expect(recognise(rough((t) => [Math.cos(t * 6.2) * 80, Math.sin(t * 6.2) * 60]))).toMatchObject({ shape: 'ellipse' })
    expect(recognise(rough((t) => (t < 0.25 ? [t * 800, 2] : t < 0.5 ? [200, (t - 0.25) * 800] : t < 0.75 ? [200 - (t - 0.5) * 800, 200] : [1, 200 - (t - 0.75) * 800])))).toMatchObject({ shape: 'rect' })
    expect(recognise(rough((t) => [t * 200, Math.sin(t * 40) * 30]))).toBeNull()
    expect(recognise([0, 0, 0.5])).toBeNull()
  })
  it('lets a shape that is still held follow the pen', () => {
    const line = stretch({ shape: 'line', a: [0, 0], b: [100, 0] }, [100, 3], [200, 103])
    expect(line.b).toEqual([200, 100])
    const round = stretch({ shape: 'ellipse', a: [-50, -50], b: [50, 50] }, [50, 0], [100, 0])
    expect([round.a, round.b]).toEqual([[-100, -100], [100, 100]])
  })
  it('catches words that are mostly in the box', () => {
    const word = ink('w', rough((t) => [t * 100, 0]))
    expect([...pickMost([word], { x: -5, y: -5, w: 70, h: 10 })]).toEqual(['w'])
    expect(pickMost([word], { x: -5, y: -5, w: 30, h: 10 }).size).toBe(0)
    // Most of the points, but little of the line.
    const pressed = ink('p', [0, 0, 0.5, 2, 0, 0.9, 4, 0, 0.2, 6, 0, 0.9, 8, 0, 0.5, 100, 0, 0.5])
    expect(pickMost([pressed], { x: -5, y: -5, w: 18, h: 10 }).size).toBe(0)
    // Both ends are outside, and nearly all of it is in.
    expect(pickMost([ink('l', [0, 0, 0.5, 100, 0, 0.5])], { x: 5, y: -5, w: 90, h: 10 }).size).toBe(1)
    expect(pickMost([ink('dot', [5, 5, 0.5])], { x: 0, y: 0, w: 10, h: 10 }).size).toBe(1)
  })
})

describe('undo', () => {
  const at = (n: number): Scene => ({ strokes: [ink(`s${n}`, [])], objects: [] })
  it('goes back and forward, and a new change ends forward', () => {
    const h = new BoardHistory()
    h.record(at(0))
    h.record(at(1))
    expect(h.undo(at(2))).toEqual(at(1))
    expect(h.undo(at(1))).toEqual(at(0))
    expect(h.undo(at(0))).toBeNull()
    expect(h.redo(at(0))).toEqual(at(1))
    h.record(at(5))
    expect(h.canRedo).toBe(false)
  })
  it('takes typing as one step', () => {
    const h = new BoardHistory()
    h.record(at(0), 'text:n', 1000)
    h.record(at(1), 'text:n', 1500)
    h.record(at(2), 'text:n', 9000)
    expect(h.undo(at(3))).toEqual(at(2))
    expect(h.undo(at(2))).toEqual(at(0))
    expect(h.canUndo).toBe(false)
  })
})

describe('on this device', () => {
  it('keeps a whiteboard through saving, a backup file and a PDF', async () => {
    const db = await openDocsDb({ kind: 'account', id: 'wb1' })
    const doc = await createDoc(db, { kind: 'whiteboard' })
    expect(doc).toMatchObject({ kind: 'whiteboard', title: 'Untitled whiteboard' })
    const first = (await loadDocument(db, doc.id))!.pages[0]!
    expect(first.board).toBe(true)
    await savePage(db, doc.id, { ...first, rev: 1, strokes: [ink('far', [-5000, 10, 0.5, -4000, 90, 0.5])], objects: [sticky('n', -4800, 200)] })
    const back = await importChdoc(db, await exportChdoc(db, doc.id, '2.0.0'))
    expect(back.kind).toBe('whiteboard')
    const page = (await loadDocument(db, back.id))!.pages[0]!
    expect(page).toMatchObject({ board: true, strokes: [{ pts: [-5000, 10, 0.5, -4000, 90, 0.5] }], objects: [{ fill: '#fde68a', x: -4800 }] })
    const pdf = await exportPdf(db, doc.id)
    const sheet = (await PDFDocument.load(await pdf.blob.arrayBuffer())).getPages()
    expect(sheet).toHaveLength(1)
    expect(sheet[0]!.getWidth()).toBeGreaterThan(sheet[0]!.getHeight())
    expect(decodePage(encodePage(page))).toEqual(page)
  })

  it('files a notebook in one place at a time, and gives a deleted folder its notebooks back on undo', async () => {
    const db = await openDocsDb({ kind: 'account', id: 'wb2' })
    const f = await saveFolder(db, { name: '  Thesis  ', color: '#6366f1' })
    expect(f.name).toBe('Thesis')
    const d = await createDoc(db, { folderId: f.id })
    await fileDoc(db, d.id, { subjectId: 'c1' })
    expect(await getDoc(db, d.id)).toMatchObject({ subjectId: 'c1', folderId: null })
    await fileDoc(db, d.id, { folderId: f.id })
    expect(await getDoc(db, d.id)).toMatchObject({ subjectId: null, folderId: f.id })
    await deleteFolder(db, f.id)
    expect(await listFolders(db)).toEqual([])
    expect((await getDoc(db, d.id))!.folderId).toBe(f.id)
    await saveFolder(db, f)
    expect(await listFolders(db)).toEqual([f])
    await setSubject(db, d.id, 'c2')
    expect((await getDoc(db, d.id))!.folderId).toBeNull()
  })

  it('opens a database from before there were folders with everything in it', async () => {
    const owner = { kind: 'account' as const, id: 'old' }
    const old = await openDB(dbName(owner), 2, {
      upgrade(db) {
        db.createObjectStore('docs', { keyPath: 'id' }).createIndex('by-updated', 'updatedAt')
        db.createObjectStore('pages', { keyPath: ['docId', 'pageId'] }).createIndex('by-doc', 'docId')
        db.createObjectStore('outbox', { keyPath: 'opId' }).createIndex('by-doc', 'docId')
        db.createObjectStore('assets', { keyPath: 'hash' })
      },
    })
    await old.put('docs', { id: 'x', kind: 'notebook', title: 'Before', pageOrder: ['p'] })
    old.close()
    const db = await openDocsDb(owner)
    expect((await getDoc(db, 'x'))!.title).toBe('Before')
    expect(await listFolders(db)).toEqual([])
  })
})
