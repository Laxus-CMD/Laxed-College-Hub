import type { Db } from './db'
import { pageAssets } from './objects'
import { decodePage } from './ink'

/**
 * Pictures. Bytes are stored once, by the SHA-256 of their content, so adding the same picture twice costs nothing.
 * A file is checked by what it IS (its first bytes), never by its name or the type the browser reports.
 * SVG is refused: it can carry script.
 */

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024
/** Longest edge kept when a picture is stored. Bigger photos are scaled down to bound memory and storage. */
export const MAX_IMAGE_EDGE = 2400

export type ImageMime = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'

export function sniffImage(b: Uint8Array): ImageMime | null {
  const at = (i: number, ...v: number[]) => v.every((x, k) => b[i + k] === x)
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png'
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (at(0, 0x47, 0x49, 0x46, 0x38) && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61) return 'image/gif'
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp'
  return null
}

export async function sha256Hex(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource)
  return [...new Uint8Array(digest)].map((v) => v.toString(16).padStart(2, '0')).join('')
}

export async function putAsset(db: Db, bytes: ArrayBuffer, mime: string, now = Date.now()): Promise<string> {
  const hash = await sha256Hex(bytes)
  const tx = db.transaction('assets', 'readwrite')
  // Adding the same file again counts as new, so a cleanup does not take it before its page is saved.
  const had = await tx.store.get(hash)
  await tx.store.put(had ? { ...had, createdAt: now } : { hash, mime, bytes, size: bytes.byteLength, createdAt: now })
  await tx.done
  return hash
}

export const getAsset = (db: Db, hash: string) => db.get('assets', hash)

/**
 * Deletes pictures no page uses any more, if they were added before `before`. Never run while any notebook
 * is open for writing: Undo there can still bring one back. See `tidy`.
 */
export async function gcAssets(db: Db, before = Infinity): Promise<number> {
  const used=new Set<string>()
  const tx=db.transaction(['pages','assets'],'readwrite')
  const assets=tx.objectStore('assets')
  for(const row of await tx.objectStore('pages').getAll()){
    try {
      for (const h of pageAssets(decodePage(row.data))) used.add(h)
    } catch {
      // A page from a newer app version cannot be read here; keep everything rather than risk deleting its pictures.
      return 0
    }
  }
  let removed = 0
  for(const key of await assets.getAllKeys()){
    if (!used.has(key) && ((await assets.get(key))?.createdAt ?? 0) < before) {
      await assets.delete(key)
      removed++
    }
  }
  await tx.done
  return removed
}

export interface Decoded {
  width: number
  height: number
  /** Returns the picture scaled so its longest edge is at most `edge`, as bytes, or null if no scaling is needed. */
  scaled: (edge: number) => Promise<{ bytes: ArrayBuffer; mime: ImageMime } | null>
}

/** Reads a picture's size in the browser. Replaceable in tests. */
export async function decodeInBrowser(bytes: ArrayBuffer, mime: ImageMime): Promise<Decoded> {
  const bitmap = await createImageBitmap(new Blob([bytes], { type: mime }))
  return {
    width: bitmap.width,
    height: bitmap.height,
    async scaled(edge) {
      const k = edge / Math.max(bitmap.width, bitmap.height)
      if (k >= 1) return null
      const canvas = new OffscreenCanvas(Math.round(bitmap.width * k), Math.round(bitmap.height * k))
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      // Photos become JPEG; anything that may be transparent stays PNG.
      const out = mime === 'image/jpeg' ? 'image/jpeg' : 'image/png'
      const blob = await canvas.convertToBlob({ type: out, quality: 0.9 })
      return { bytes: await blob.arrayBuffer(), mime: out }
    },
  }
}

export class ImageRefused extends Error {}

export interface Prepared {
  bytes: ArrayBuffer
  mime: ImageMime
  width: number
  height: number
}

/** Checks and, if it is too large, scales a chosen file. Throws `ImageRefused` with a message fit to show. */
export async function prepareImage(file: Blob, decode: (b: ArrayBuffer, m: ImageMime) => Promise<Decoded> = decodeInBrowser): Promise<Prepared> {
  if (file.size === 0) throw new ImageRefused('That file is empty.')
  if (file.size > MAX_IMAGE_BYTES) throw new ImageRefused('That picture is larger than 10 MB.')
  const bytes = await file.arrayBuffer()
  const mime = sniffImage(new Uint8Array(bytes, 0, Math.min(16, bytes.byteLength)))
  if (!mime) throw new ImageRefused('Only PNG, JPEG, WebP and GIF pictures can be added.')
  let d: Decoded
  try {
    d = await decode(bytes, mime)
  } catch {
    throw new ImageRefused('That picture could not be read.')
  }
  if (!(d.width > 0) || !(d.height > 0) || d.width * d.height > 100_000_000) throw new ImageRefused('That picture is too large to open safely.')
  const scaled = await d.scaled(MAX_IMAGE_EDGE).catch(() => null)
  if (!scaled) return { bytes, mime, width: d.width, height: d.height }
  const k = MAX_IMAGE_EDGE / Math.max(d.width, d.height)
  return { bytes: scaled.bytes, mime: scaled.mime, width: Math.round(d.width * k), height: Math.round(d.height * k) }
}
