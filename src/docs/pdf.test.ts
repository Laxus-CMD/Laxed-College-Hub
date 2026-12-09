import { describe, expect, it, vi } from 'vitest'
import { MAX_PDF_BYTES, PdfRefused, looksLikePdf, readPdf, type PdfDocument } from './pdf'
import { MAX_PDF_PAGES, cleanBackground } from './objects'
import { encodePage, decodePage, newPage, pageSize } from './ink'

const bytes = (s: string) => new TextEncoder().encode(s)
const pdfFile = (extra = '') => new Blob([bytes('%PDF-1.7\n' + extra)])
const fake = (sizes: { w: number; h: number }[], destroy = vi.fn()) => async (): Promise<PdfDocument> => ({ numPages: sizes.length, sizes, render: () => ({ done: Promise.resolve(), cancel() {} }), destroy })

describe('looksLikePdf', () => {
  it('finds the header, even after a little leading junk', () => {
    expect(looksLikePdf(bytes('%PDF-1.4'))).toBe(true)
    expect(looksLikePdf(bytes('\n\n  %PDF-1.4'))).toBe(true)
    expect(looksLikePdf(bytes('<html>'))).toBe(false)
    expect(looksLikePdf(bytes(' '.repeat(2000) + '%PDF-'))).toBe(false)
  })
})

describe('readPdf', () => {
  it('sizes each page to the notebook width, keeping its shape', async () => {
    const r = await readPdf(pdfFile(), fake([{ w: 612, h: 792 }, { w: 792, h: 612 }]))
    expect(r.pages).toEqual([
      { page: 1, w: 820, h: Math.round(820 * (792 / 612)) },
      { page: 2, w: 820, h: Math.round(820 * (612 / 792)) },
    ])
  })

  it('limits absurdly tall or wide pages', async () => {
    const r = await readPdf(pdfFile(), fake([{ w: 10, h: 10000 }, { w: 10000, h: 10 }]))
    expect(r.pages.map((p) => p.h)).toEqual([3280, 205])
  })

  it('refuses a file that is not a PDF, empty, too large, or has no or too many pages, with a plain message', async () => {
    await expect(readPdf(new Blob([bytes('GIF89a')]), fake([{ w: 1, h: 1 }]))).rejects.toThrow('That file is not a PDF.')
    await expect(readPdf(new Blob([]), fake([]))).rejects.toThrow(/empty/)
    await expect(readPdf(new Blob([new Uint8Array(MAX_PDF_BYTES + 1)]), fake([]))).rejects.toThrow(/50 MB/)
    await expect(readPdf(pdfFile(), fake([]))).rejects.toThrow(/no pages/)
    const many = Array.from({ length: MAX_PDF_PAGES + 1 }, () => ({ w: 1, h: 1 }))
    await expect(readPdf(pdfFile(), fake(many))).rejects.toThrow(/Up to 200/)
    await expect(readPdf(pdfFile(), fake([{ w: 0, h: 5 }]))).rejects.toBeInstanceOf(PdfRefused)
  })

  it('passes on the engine refusing a password-protected or damaged file', async () => {
    const locked = async () => {
      throw new PdfRefused('That PDF is password protected. Remove the password and try again.')
    }
    await expect(readPdf(pdfFile(), locked)).rejects.toThrow(/password/)
  })

  it('always lets go of the document, whether it was accepted or refused', async () => {
    const destroy = vi.fn()
    await readPdf(pdfFile(), fake([{ w: 1, h: 1 }], destroy))
    await readPdf(pdfFile(), fake([], destroy)).catch(() => {})
    expect(destroy).toHaveBeenCalledTimes(2)
  })
})

describe('PDF background in a page', () => {
  const bg = { asset: 'd'.repeat(64), page: 3, w: 820, h: 1100 }
  it('decides the page size, and survives encoding', () => {
    const page = { ...newPage('p'), background: bg, landscape: true }
    expect(pageSize(page)).toEqual({ w: 820, h: 1100 })
    expect(decodePage(encodePage(page)).background).toEqual(bg)
    expect(encodePage(newPage('p'))).not.toHaveProperty('background')
  })
  it.each([
    ['bad hash', { ...bg, asset: 'xyz' }],
    ['page zero', { ...bg, page: 0 }],
    ['fractional page', { ...bg, page: 1.5 }],
    ['page past the limit', { ...bg, page: MAX_PDF_PAGES + 1 }],
    ['absurd size', { ...bg, w: 99999 }],
    ['not an object', 'x'],
  ])('refuses %s', (_n, raw) => expect(cleanBackground(raw)).toBeNull())
})
