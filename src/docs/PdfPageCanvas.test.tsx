import 'fake-indexeddb/auto'
import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { putAsset } from './assets'
import { openDocsDb, type Db } from './db'
import { PdfPageCanvas } from './PdfPageCanvas'
import { releasePdf } from './pdfCache'
import type { PdfDocument } from './pdf'

let n = 0
let db: Db
beforeEach(async () => {
  releasePdf()
  db = await openDocsDb({ kind: 'account', id: `pdf${n++}` })
})

const bgFor = (asset: string, page = 1) => ({ asset, page, w: 820, h: 1060 })

function loader() {
  const render = vi.fn(() => ({ done: Promise.resolve(), cancel: vi.fn() }))
  const destroy = vi.fn()
  const load = vi.fn(async (): Promise<PdfDocument> => ({ numPages: 3, sizes: [], render, destroy }))
  return { load, render, destroy }
}

describe('PdfPageCanvas', () => {
  it('renders the page it is given, and reuses the open PDF when the page changes', async () => {
    const asset = await putAsset(db, new TextEncoder().encode('%PDF-1.7 a').buffer, 'application/pdf')
    const l = loader()
    const view = render(<PdfPageCanvas db={db} bg={bgFor(asset, 1)} load={l.load} />)
    expect(screen.getByRole('status')).toHaveTextContent('Opening the PDF page')
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument())
    expect(l.render).toHaveBeenCalledWith(1, expect.anything(), expect.any(Number))
    view.rerender(<PdfPageCanvas db={db} bg={bgFor(asset, 2)} load={l.load} />)
    await waitFor(() => expect(l.render).toHaveBeenCalledWith(2, expect.anything(), expect.any(Number)))
    expect(l.load).toHaveBeenCalledTimes(1)
  })

  it('lets go of the first PDF when another one is opened', async () => {
    const a = await putAsset(db, new TextEncoder().encode('%PDF-1.7 a').buffer, 'application/pdf')
    const b = await putAsset(db, new TextEncoder().encode('%PDF-1.7 b').buffer, 'application/pdf')
    const first = loader()
    const second = loader()
    const view = render(<PdfPageCanvas db={db} bg={bgFor(a)} load={first.load} />)
    await waitFor(() => expect(first.render).toHaveBeenCalled())
    view.rerender(<PdfPageCanvas db={db} bg={bgFor(b)} load={second.load} />)
    await waitFor(() => expect(second.render).toHaveBeenCalled())
    await waitFor(() => expect(first.destroy).toHaveBeenCalled())
  })

  it('says so, without losing anything, when the PDF bytes are gone or cannot be rendered', async () => {
    const l = loader()
    render(<PdfPageCanvas db={db} bg={bgFor('f'.repeat(64))} load={l.load} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Your writing on it is safe')
  })
})
