import 'fake-indexeddb/auto'
import { PDFDocument } from 'pdf-lib'
import { beforeEach, describe, expect, it } from 'vitest'
import { putAsset } from './assets'
import { openDocsDb, type Db } from './db'
import type { Stroke } from './ink'
import { addPage, loadDocument, savePage } from './pages'
import { PDF_PAGE_WIDTH_PT, exportPdf } from './pdfExport'
import { createDoc } from './registry'

const PNG_1X1 = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))
const WEBP = new Uint8Array([...'RIFF'].map((c) => c.charCodeAt(0)).concat([1, 0, 0, 0], [...'WEBP'].map((c) => c.charCodeAt(0)), [0, 0]))
const pen = (id: string, y: number): Stroke => ({ id, tool: 'pen', color: '#2563eb', size: 3, pts: [20, y, 0.5, 120, y + 30, 0.7, 220, y, 0.5] })
const marker = (id: string): Stroke => ({ id, tool: 'highlighter', color: '#f59e0b', size: 12, pts: [20, 300, 0.5, 300, 300, 0.5] })

let n = 0
let db: Db
beforeEach(async () => {
  db = await openDocsDb({ kind: 'account', id: `px${n++}` })
})

async function sourcePdf(pages = 2): Promise<ArrayBuffer> {
  const d = await PDFDocument.create()
  for (let i = 0; i < pages; i++) d.addPage([612, i === 1 ? 612 : 792]).drawText(`Source ${i + 1}`)
  return (await d.save()).buffer.slice(0) as ArrayBuffer
}

const read = async (blob: Blob) => PDFDocument.load(await blob.arrayBuffer())
const noConvert = async () => null

describe('PDF export', () => {
  it('writes one PDF page per notebook page at A4 width, with the title', async () => {
    const doc = await createDoc(db, { title: 'Lecture 4' })
    const first = (await loadDocument(db, doc.id))!.pages[0]!
    await savePage(db, doc.id, { ...first, strokes: [pen('a', 100), marker('b')], rev: 1 })
    const second = await addPage(db, doc.id, 1, { template: 'grid' })
    await addPage(db, doc.id, 2, { template: 'cornell', landscape: true })
    void second
    const { blob, warnings } = await exportPdf(db, doc.id, noConvert)
    expect(warnings).toEqual([])
    const pdf = await read(blob)
    expect(pdf.getPageCount()).toBe(3)
    expect(pdf.getTitle()).toBe('Lecture 4')
    const [a, , c] = pdf.getPages()
    expect(a!.getWidth()).toBeCloseTo(PDF_PAGE_WIDTH_PT)
    expect(a!.getHeight()).toBeCloseTo((595 * 1060) / 820)
    // Landscape is wider than tall.
    expect(c!.getWidth()).toBeGreaterThan(c!.getHeight())
  })

  it('draws ink as vector paths: more strokes make a bigger file, not a picture', async () => {
    const doc = await createDoc(db, { title: 'Ink' })
    const page = (await loadDocument(db, doc.id))!.pages[0]!
    const blank = (await exportPdf(db, doc.id, noConvert)).blob.size
    await savePage(db, doc.id, { ...page, strokes: Array.from({ length: 40 }, (_, i) => pen(`s${i}`, 20 + i * 20)), rev: 1 })
    const inked = (await exportPdf(db, doc.id, noConvert)).blob.size
    expect(inked).toBeGreaterThan(blank + 2000)
    expect(inked).toBeLessThan(blank + 400_000) // vectors, not a screenshot
  })

  it('puts an imported PDF page underneath, at the right shape, and keeps it unchanged', async () => {
    const doc = await createDoc(db, { title: 'Annotated' })
    const original = await sourcePdf(2)
    const asset = await putAsset(db, original, 'application/pdf')
    const first = (await loadDocument(db, doc.id))!.pages[0]!
    await savePage(db, doc.id, { ...first, background: { asset, page: 2, w: 820, h: 820 }, strokes: [pen('a', 200)], rev: 1 })
    const { blob, warnings } = await exportPdf(db, doc.id, noConvert)
    expect(warnings).toEqual([])
    const pdf = await read(blob)
    expect(pdf.getPage(0).getHeight()).toBeCloseTo(PDF_PAGE_WIDTH_PT) // the square second page
    // The stored original is byte for byte what was imported.
    const stored = new Uint8Array((await db.get('assets', asset))!.bytes)
    expect(stored).toEqual(new Uint8Array(original))
    expect((await PDFDocument.load(stored)).getPageCount()).toBe(2)
  })

  it('says so when a PDF background is missing, instead of failing', async () => {
    const doc = await createDoc(db, { title: 'Lost' })
    const first = (await loadDocument(db, doc.id))!.pages[0]!
    await savePage(db, doc.id, { ...first, background: { asset: 'a'.repeat(64), page: 1, w: 820, h: 1060 }, rev: 1 })
    const { blob, warnings } = await exportPdf(db, doc.id, noConvert)
    expect(warnings.join(' ')).toMatch(/imported PDF page could not be drawn/)
    expect((await read(blob)).getPageCount()).toBe(1)
  })

  it('embeds PNG pictures, redraws WebP through the converter, and reports one it cannot convert', async () => {
    const doc = await createDoc(db, { title: 'Pictures' })
    const png = await putAsset(db, PNG_1X1.buffer.slice(0) as ArrayBuffer, 'image/png')
    const webp = await putAsset(db, WEBP.buffer.slice(0) as ArrayBuffer, 'image/webp')
    const first = (await loadDocument(db, doc.id))!.pages[0]!
    const img = (id: string, asset: string, y: number) => ({ kind: 'image' as const, id, x: 10, y, w: 100, h: 80, asset, alt: '' })
    await savePage(db, doc.id, { ...first, objects: [img('a', png, 10), img('b', webp, 120)], rev: 1 })
    const ok = await exportPdf(db, doc.id, async () => PNG_1X1)
    expect(ok.warnings).toEqual([])
    const bad = await exportPdf(db, doc.id, noConvert)
    expect(bad.warnings).toEqual(['A picture could not be added to the PDF and was left out.'])
    expect(ok.blob.size).toBeGreaterThan(bad.blob.size)
  })

  it('writes text, wraps it, and reports characters Helvetica cannot hold instead of dropping them', async () => {
    const doc = await createDoc(db, { title: 'Words' })
    const first = (await loadDocument(db, doc.id))!.pages[0]!
    const t = (id: string, text: string) => ({ kind: 'text' as const, id, x: 20, y: 30, w: 200, size: 18, color: '#1f2937', text })
    await savePage(db, doc.id, { ...first, objects: [t('a', 'The mitochondria is the powerhouse of the cell.\nSecond paragraph.'), t('b', '')], rev: 1 })
    const plain = await exportPdf(db, doc.id, noConvert)
    expect(plain.warnings).toEqual([])
    await savePage(db, doc.id, { ...first, objects: [t('c', 'Résumé ✓ 日本語')], rev: 2 })
    const accented = await exportPdf(db, doc.id, noConvert)
    expect(accented.warnings).toHaveLength(1)
    expect(accented.warnings[0]).toMatch(/appear as "\?"/)
  })

  it('refuses a notebook that is gone', async () => {
    await expect(exportPdf(db, 'nope', noConvert)).rejects.toThrow(/no longer on this device/)
  })
})
