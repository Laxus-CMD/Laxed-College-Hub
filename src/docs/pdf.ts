import { PORTRAIT } from './ink'
import { MAX_PDF_PAGES, type PdfBackground } from './objects'

/**
 * PDF import and display. A PDF is untrusted input: it is checked by its first bytes, size and page count, opened only
 * by pdf.js (in its own worker), with scripting and eval paths off, and from bytes in memory, never from a URL.
 * The original bytes are stored untouched; annotations are ink on top, so "preserve the source" holds by construction.
 */

export const MAX_PDF_BYTES = 50 * 1024 * 1024

export class PdfRefused extends Error {}

/** `%PDF-` within the first 1 KiB, as the format allows. */
export function looksLikePdf(bytes: Uint8Array): boolean {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024))
  return head.includes('%PDF-')
}

export interface PdfDocument {
  numPages: number
  /** Page sizes in PDF points. */
  sizes: { w: number; h: number }[]
  text?:(page:number)=>Promise<string>
  render: (page: number, canvas: HTMLCanvasElement, cssWidth: number) => { done: Promise<void>; cancel: () => void }
  destroy: () => void
}

/** The loader is injectable so tests do not need a real PDF engine. */
export type PdfLoader = (bytes: ArrayBuffer) => Promise<PdfDocument>

export const loadWithPdfJs: PdfLoader = async (bytes) => {
  const pdfjs = await import('pdfjs-dist')
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = worker
  let task
  let doc
  try {
    task = pdfjs.getDocument({
      // A copy: pdf.js hands the buffer to its worker, which would empty ours.
      data: new Uint8Array(bytes.slice(0)),
      enableXfa: false,
      useSystemFonts: false,
      disableAutoFetch: true,
      disableStream: true,
    })
    doc = await task.promise
  } catch (err) {
    if ((err as { name?: string })?.name === 'PasswordException') throw new PdfRefused('That PDF is password protected. Remove the password and try again.')
    throw new PdfRefused('That PDF could not be read. It may be damaged.')
  }
  const sizes: { w: number; h: number }[] = []
  for (let i = 1; i <= Math.min(doc.numPages, MAX_PDF_PAGES); i++) {
    const v = (await doc.getPage(i)).getViewport({ scale: 1 })
    sizes.push({ w: v.width, h: v.height })
  }
  return {
    numPages: doc.numPages,
    sizes,
    async text(pageNo){
      const page=await doc.getPage(pageNo)
      const content=await page.getTextContent()
      return content.items.map(item=>'str' in item?item.str:'').join(' ').slice(0,12000)
    },
    render(pageNo, canvas, cssWidth) {
      let task: { promise: Promise<void>; cancel: () => void } | null = null
      let cancelled = false
      const done = (async () => {
        const page = await doc.getPage(pageNo)
        if (cancelled) return
        const base = page.getViewport({ scale: 1 })
        const dpr = Math.min(3, window.devicePixelRatio || 1)
        const viewport = page.getViewport({ scale: (cssWidth / base.width) * dpr })
        canvas.width = Math.round(viewport.width)
        canvas.height = Math.round(viewport.height)
        task = page.render({ canvas, viewport })
        await task.promise
      })()
      return {
        done,
        cancel: () => {
          cancelled = true
          task?.cancel()
        },
      }
    },
    destroy: () => void task.destroy(),
  }
}

export interface PdfImport {
  bytes: ArrayBuffer
  /** One background per PDF page, in page units, not yet tied to an asset. */
  pages: Omit<PdfBackground, 'asset'>[]
}

/** Checks a chosen file and reads its page sizes. Throws `PdfRefused` with a message fit to show. */
export async function readPdf(file: Blob, load: PdfLoader = loadWithPdfJs): Promise<PdfImport> {
  if (file.size === 0) throw new PdfRefused('That file is empty.')
  if (file.size > MAX_PDF_BYTES) throw new PdfRefused('That PDF is larger than 50 MB.')
  const bytes = await file.arrayBuffer()
  if (!looksLikePdf(new Uint8Array(bytes))) throw new PdfRefused('That file is not a PDF.')
  const doc = await load(bytes)
  try {
    if (doc.numPages < 1) throw new PdfRefused('That PDF has no pages.')
    if (doc.numPages > MAX_PDF_PAGES) throw new PdfRefused(`That PDF has ${doc.numPages} pages. Up to ${MAX_PDF_PAGES} can be imported at once.`)
    const pages:PdfImport['pages'] = doc.sizes.map((s, i) => {
      if (!(s.w > 0) || !(s.h > 0)) throw new PdfRefused(`Page ${i + 1} of that PDF has no size.`)
      // Fitted to the notebook's width; a very tall or wide page is limited so it stays usable.
      const ratio = Math.max(0.25, Math.min(4, s.h / s.w))
      return { page: i + 1, w: PORTRAIT.w, h: Math.round(PORTRAIT.w * ratio) }
    })
    if(doc.text)for(const page of pages){
      const text=await doc.text(page.page).catch(()=>'')
      if(text)page.text=text
    }
    return { bytes, pages }
  } finally {
    doc.destroy()
  }
}
