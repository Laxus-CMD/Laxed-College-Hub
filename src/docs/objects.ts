/**
 * Things on a page that are not ink: text boxes and pictures. Pure types and checks, no DOM.
 * Images are referenced by the SHA-256 of their bytes; the bytes live in the `assets` store, never in the page.
 */

export interface TextObject {
  kind: 'text'
  id: string
  x: number
  y: number
  /** Width in page units. The box grows downward with its text. */
  w: number
  size: number
  color: string
  text: string
  bold?:boolean
  italic?:boolean
  underline?:boolean
  align?:'left'|'center'|'right'
  /** Set on a sticky note: the color of its paper. */
  fill?: string
  /** How tall it last was on screen, so it can be drawn and picked without a page to measure it on. */
  h?: number
}

export interface ImageObject {
  kind: 'image'
  id: string
  x: number
  y: number
  w: number
  h: number
  /** Lowercase hex SHA-256 of the stored bytes. */
  asset: string
  /** What the picture shows, for screen readers. May be empty. */
  alt: string
}

export type PageObject = TextObject | ImageObject

/** A page that shows one page of an imported PDF underneath its ink. The PDF itself is never modified. */
export interface PdfBackground {
  /** SHA-256 of the stored PDF bytes. */
  asset: string
  /** 1-based page number inside that PDF. */
  page: number
  text?:string
  /** Page size in page units: the PDF page fitted to the notebook's width. */
  w: number
  h: number
}

export const MAX_PDF_PAGES = 200

export function cleanBackground(raw: unknown): PdfBackground | null {
  if (typeof raw !== 'object' || raw === null) return null
  const b = raw as Record<string, unknown>
  if (typeof b.asset !== 'string' || !SHA256.test(b.asset)) return null
  if (!Number.isInteger(b.page) || (b.page as number) < 1 || (b.page as number) > MAX_PDF_PAGES) return null
  if (!num(b.w, 100, 4000) || !num(b.h, 100, 8000)) return null
  return { asset: b.asset, page: b.page as number,...(str(b.text,12000)?{text:b.text}:{}), w: b.w, h: b.h }
}

export const MAX_OBJECTS = 200
export const MAX_TEXT = 5000
export const MIN_TEXT_SIZE = 8
export const MAX_TEXT_SIZE = 96
export const MIN_BOX = 24
export const MAX_COORD = 10_000
const SHA256 = /^[0-9a-f]{64}$/
const COLOR = /^#[0-9a-fA-F]{6}$/

const num = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max

/** Accepts one stored object or returns null. Stored pages and imported files are not trusted. */
export function cleanObject(raw: unknown): PageObject | null {
  if (typeof raw !== 'object' || raw === null) return null
  const o = raw as Record<string, unknown>
  if (!str(o.id, 80) || !o.id || !num(o.x, -MAX_COORD, MAX_COORD) || !num(o.y, -MAX_COORD, MAX_COORD) || !num(o.w, MIN_BOX, MAX_COORD)) return null
  if (o.kind === 'text') {
    if (!str(o.text, MAX_TEXT) || !num(o.size, MIN_TEXT_SIZE, MAX_TEXT_SIZE) || typeof o.color !== 'string' || !COLOR.test(o.color)) return null
    return { kind: 'text', id: o.id, x: o.x, y: o.y, w: o.w, size: o.size, color: o.color, text: o.text, ...(o.bold===true?{bold:true}:{}), ...(o.italic===true?{italic:true}:{}), ...(o.underline===true?{underline:true}:{}), ...(o.align==='center'||o.align==='right'?{align:o.align as 'center'|'right'}:{}), ...(typeof o.fill === 'string' && COLOR.test(o.fill) ? { fill: o.fill } : {}), ...(num(o.h, 1, MAX_COORD) ? { h: o.h } : {}) }
  }
  if (o.kind === 'image') {
    if (!num(o.h, MIN_BOX, MAX_COORD) || typeof o.asset !== 'string' || !SHA256.test(o.asset) || !str(o.alt, 500)) return null
    return { kind: 'image', id: o.id, x: o.x, y: o.y, w: o.w, h: o.h, asset: o.asset, alt: o.alt }
  }
  return null
}

/** Keeps the valid objects, drops the rest, ignores repeated ids, and stops at the page's limit. */
export function cleanObjects(raw: unknown): PageObject[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: PageObject[] = []
  for (const r of raw) {
    const o = cleanObject(r)
    if (!o || seen.has(o.id)) continue
    seen.add(o.id)
    out.push(o)
    if (out.length >= MAX_OBJECTS) break
  }
  return out
}

/** Asset hashes a page's pictures need. */
export const assetsOf = (objects: readonly PageObject[] | undefined): string[] =>
  [...new Set((objects ?? []).flatMap((o) => (o.kind === 'image' ? [o.asset] : [])))]

/** Every stored file a page needs: its pictures and its PDF. */
export const pageAssets = (page: { objects?: readonly PageObject[]; background?: PdfBackground }): string[] =>
  [...new Set([...assetsOf(page.objects), ...(page.background ? [page.background.asset] : [])])]

/** Fits a picture of the given pixel size into a box of at most `maxW` x `maxH`, never enlarging it. */
export function fitImage(pxW: number, pxH: number, maxW: number, maxH: number): { w: number; h: number } {
  if (!(pxW > 0) || !(pxH > 0)) return { w: MIN_BOX, h: MIN_BOX }
  const k = Math.min(1, maxW / pxW, maxH / pxH)
  return { w: Math.max(MIN_BOX, Math.round(pxW * k)), h: Math.max(MIN_BOX, Math.round(pxH * k)) }
}

/** Moves an object back so its centre is on the page. */
export function keepOnPage(o: PageObject, w: number, h: number): PageObject {
  const bh = o.kind === 'image' ? o.h : 24
  const cx = o.x + o.w / 2
  const cy = o.y + bh / 2
  return { ...o, x: o.x + Math.max(0, -cx) - Math.max(0, cx - w), y: o.y + Math.max(0, -cy) - Math.max(0, cy - h) }
}
