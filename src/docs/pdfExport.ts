import { BlendMode, PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib'
import { STICKY_PAD, heightOf, sheetOf } from './board'
import type { Db } from './db'
import { pageSize, type Page, type Stroke } from './ink'
import type { TextObject } from './objects'
import { paperGeometry } from './paper'
import { MAX_PAGES, loadDocument } from './pages'
import { strokeSvgPath } from './render'

/**
 * Notebook to PDF. Ink is written as vector paths so it stays sharp at any zoom, pictures keep their pixels, text is real
 * text, and an imported PDF's own page is drawn underneath untouched. Pages are added one at a time.
 */

/** A page is 595 pt wide (A4) whatever its shape; a taller page is taller. */
export const PDF_PAGE_WIDTH_PT = 595

export interface PdfExport {
  blob: Blob
  /** Things that could not be carried over exactly, in words a student can read. Empty when everything was. */
  warnings: string[]
}

/** Browsers can read WebP and GIF; the PDF library cannot, so those are redrawn as PNG. Replaceable in tests. */
export type ImageConverter = (bytes: Uint8Array, mime: string) => Promise<Uint8Array | null>

export const convertInBrowser: ImageConverter = async (bytes, mime) => {
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: mime }))
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
  return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer())
}

const hex = (c: string) => {
  const n = parseInt(c.slice(1), 16)
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
}

export async function exportPdf(db: Db, docId: string, convert: ImageConverter = convertInBrowser): Promise<PdfExport> {
  const loaded = await loadDocument(db, docId)
  if (!loaded) throw new Error('This notebook is no longer on this device.')
  if (loaded.pages.length > MAX_PAGES) throw new Error('This notebook is too large to export.')
  const out = await PDFDocument.create()
  out.setTitle(loaded.meta.title)
  out.setProducer('College Hub')
  out.setCreator('College Hub')
  const font = await out.embedFont(StandardFonts.Helvetica)
  const warnings = new Set<string>()
  const sources = new Map<string, PDFDocument | null>()
  const images = new Map<string, PDFImage | null>()

  const source = async (hash: string): Promise<PDFDocument | null> => {
    if (sources.has(hash)) return sources.get(hash)!
    let doc: PDFDocument | null = null
    const row = await db.get('assets', hash)
    if (row) doc = await PDFDocument.load(new Uint8Array(row.bytes)).catch(() => null)
    sources.set(hash, doc)
    return doc
  }

  const picture = async (hash: string): Promise<PDFImage | null> => {
    if (images.has(hash)) return images.get(hash)!
    let img: PDFImage | null = null
    const row = await db.get('assets', hash)
    try {
      if (row?.mime === 'image/png') img = await out.embedPng(new Uint8Array(row.bytes))
      else if (row?.mime === 'image/jpeg') img = await out.embedJpg(new Uint8Array(row.bytes))
      else if (row) {
        const png = await convert(new Uint8Array(row.bytes), row.mime)
        img = png ? await out.embedPng(png) : null
      }
    } catch {
      img = null
    }
    if (!img) warnings.add('A picture could not be added to the PDF and was left out.')
    images.set(hash, img)
    return img
  }

  const fonts=await Promise.all([font,out.embedFont(StandardFonts.HelveticaBold),out.embedFont(StandardFonts.HelveticaOblique),out.embedFont(StandardFonts.HelveticaBoldOblique)])
  for (const page of loaded.pages) await addPage(out, page.board ? sheetOf(page) : page, fonts, { source, picture, warnings })

  const bytes = await out.save()
  return { blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }), warnings: [...warnings] }
}

async function addPage(
  out: PDFDocument,
  page: Page,
  fonts: PDFFont[],
  h: { source: (hash: string) => Promise<PDFDocument | null>; picture: (hash: string) => Promise<PDFImage | null>; warnings: Set<string> },
): Promise<void> {
  const { w, h: ph } = pageSize(page)
  // A whiteboard is one page however far it goes, within what PDF readers open.
  const k = Math.min(PDF_PAGE_WIDTH_PT / 820, 14_000 / Math.max(w, ph))
  const W = w * k
  const H = ph * k
  const pdf = out.addPage([W, H])
  // Page units run top-down; PDF runs bottom-up.
  const Y = (y: number) => H - y * k

  let drewBackground = false
  if (page.background) {
    const src = await h.source(page.background.asset)
    if (src && page.background.page <= src.getPageCount()) {
      const [embedded] = await out.embedPdf(src, [page.background.page - 1]).catch(() => [null])
      if (embedded) {
        pdf.drawPage(embedded, { x: 0, y: 0, width: W, height: H })
        drewBackground = true
      }
    }
    if (!drewBackground) h.warnings.add('An imported PDF page could not be drawn under your writing, so its writing is on a blank page.')
  }
  if (!drewBackground) paper(pdf, page, w, ph, k, H)

  for (const o of page.objects ?? []) {
    if (o.kind === 'image') {
      const img = await h.picture(o.asset)
      if (img) pdf.drawImage(img, { x: o.x * k, y: Y(o.y + o.h), width: o.w * k, height: o.h * k })
    } else {
      const pad = o.fill ? STICKY_PAD : 0
      if (o.fill) pdf.drawRectangle({ x: o.x * k, y: Y(o.y + heightOf(o)), width: o.w * k, height: heightOf(o) * k, color: hex(o.fill) })
      text(pdf, fonts[(o.bold?1:0)+(o.italic?2:0)]!, { ...o, x: o.x + pad, y: o.y + pad, w: o.w - pad * 2 }, k, Y, h.warnings)
    }
  }

  for (const s of page.strokes) stroke(pdf, s, k, H)
}

function paper(pdf: PDFPage, page: Page, w: number, h: number, k: number, H: number): void {
  pdf.drawRectangle({ x: 0, y: 0, width: w * k, height: H, color: rgb(0.992, 0.992, 0.984) })
  const g = paperGeometry(page.template, w, h, page.spacing)
  const line = rgb(40 / 255, 60 / 255, 90 / 255)
  for (const r of g.h) pdf.drawLine({ start: { x: 0, y: H - r.at * k }, end: { x: w * k, y: H - r.at * k }, thickness: 0.5, color: line, opacity: r.strong ? 0.35 : 0.18 })
  for (const r of g.v) pdf.drawLine({ start: { x: r.at * k, y: 0 }, end: { x: r.at * k, y: H }, thickness: 0.5, color: line, opacity: r.strong ? 0.35 : 0.18 })
  for (const d of g.dots) pdf.drawCircle({ x: d.x * k, y: H - d.y * k, size: 0.7, color: line, opacity: 0.35 })
}

function stroke(pdf: PDFPage, s: Stroke, k: number, H: number): void {
  const highlighter = s.tool === 'highlighter'
  pdf.drawSvgPath(strokeSvgPath(s), {
    x: 0,
    y: H,
    scale: k,
    color: hex(s.color),
    borderWidth: 0,
    ...(highlighter ? { opacity: 0.35, blendMode: BlendMode.Multiply } : {}),
  })
}

/** Helvetica holds Latin text. Any other character is written as "?" and reported, never silently dropped. */
function safe(font: PDFFont, s: string): { text: string; lost: number } {
  let lost = 0
  let text = ''
  for (const ch of s) {
    try {
      font.encodeText(ch)
      text += ch
    } catch {
      text += '?'
      lost++
    }
  }
  return { text, lost }
}

function text(pdf: PDFPage, font: PDFFont, o: TextObject, k: number, Y: (y: number) => number, warnings: Set<string>): void {
  if (!o.text) return
  const size = o.size * k
  // Line breaks are handled here; everything else must be something the font can hold.
  const paras = o.text.replace(/\r/g, '').split('\n').map((t) => safe(font, t))
  if (paras.some((q) => q.lost)) warnings.add('Some characters outside Latin letters could not be written as text in the PDF and appear as "?".')
  const maxW = o.w * k
  let y = o.y
  const draw=(line:string)=>{
   const width=font.widthOfTextAtSize(line,size)
   const x=o.x*k+(maxW-width)*(o.align==='right'?1:o.align==='center'?.5:0)
   const baseline=Y(y)-size
   pdf.drawText(line,{x,y:baseline,size,font,color:hex(o.color)})
   if(o.underline&&line)pdf.drawLine({start:{x,y:baseline-2},end:{x:x+width,y:baseline-2},thickness:size/18,color:hex(o.color)})
  }
  for (const { text: para } of paras) {
    let line = ''
    for (const word of para.split(' ')) {
      const next = line ? `${line} ${word}` : word
      if (line && font.widthOfTextAtSize(next, size) > maxW) {
        draw(line)
        y += o.size * 1.25
        line = word
      } else line = next
    }
    draw(line)
    y += o.size * 1.25
  }
}
