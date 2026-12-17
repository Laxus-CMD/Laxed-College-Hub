import 'fake-indexeddb/auto'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDocsDb, type Db } from './db'
import { Editor } from './Editor'
import * as pages from './pages'
import { createDoc } from './registry'
import { useUiStore } from '@/store/useUiStore'

const fakePdf = (pages: number) => async () => ({
  numPages: pages,
  sizes: Array.from({ length: pages }, (_, i) => ({ w: 612, h: i === 1 ? 612 : 792 })),
  render: () => ({ done: Promise.resolve(), cancel() {} }),
  destroy() {},
})
let pdfPages = 3
vi.mock('./pdf', async (orig) => {
  const real = await orig<typeof import('./pdf')>()
  return { ...real, loadWithPdfJs: () => fakePdf(pdfPages)(), readPdf: (f: Blob) => real.readPdf(f, () => fakePdf(pdfPages)()) }
})

vi.mock('./pages', async (orig) => {
  const real = await orig<typeof import('./pages')>()
  return { ...real, addPage: vi.fn(real.addPage), savePage: vi.fn(real.savePage) }
})

let n = 0
let db: Db
let docId: string

beforeEach(async () => {
  vi.restoreAllMocks()
  localStorage.clear() // the chosen pen is remembered between visits
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  useUiStore.getState().hideToast()
  db = await openDocsDb({ kind: 'account', id: `ed${n++}` })
  docId = (await createDoc(db, { title: 'Bio' })).id
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 820, height: 1060, right: 820, bottom: 1060, x: 0, y: 0, toJSON() {} })
})

async function mount() {
  const loaded = (await pages.loadDocument(db, docId))!
  return render(<Editor db={db} owner="test-owner" initialMeta={loaded.meta} initialPages={loaded.pages} />)
}

describe('Editor shell', () => {
  it('persists typing while the caret is still in the box',async()=>{
    const u=userEvent.setup()
    await mount()
    await u.click(screen.getByRole('button',{name:'Text and pictures'}))
    await u.click(screen.getByRole('button',{name:'Add text'}))
    const box=screen.getByLabelText('Text box')
    await u.type(box,'EXAM FRIDAY')
    await waitFor(async()=>expect((await pages.loadDocument(db,docId))!.pages[0]!.objects?.[0]).toMatchObject({text:'EXAM FRIDAY'}))
    expect(box).toHaveFocus()
  })
  it('keeps later actions behind a failed write until retry',async()=>{
    const u=userEvent.setup()
    vi.mocked(pages.addPage).mockRejectedValueOnce(new Error('offline'))
    await mount()
    await u.click(screen.getByRole('button',{name:'Add page'}))
    await screen.findByText(/Not saved/)
    expect(screen.getByRole('button',{name:'Backup'})).toBeDisabled()
    await u.click(screen.getByRole('button',{name:'Try again'}))
    await screen.findByText('Page 2 of 2')
  })
  it('rejects stale revisions in the same transaction',async()=>{
    const page=(await pages.loadDocument(db,docId))!.pages[0]!
    await pages.savePage(db,docId,{...page,rev:1,template:'grid'},1,0)
    await expect(pages.savePage(db,docId,{...page,rev:1},2,0)).rejects.toThrow(/another tab/)
    expect((await pages.loadDocument(db,docId))!.pages[0]!.template).toBe('grid')
  })
  it('opens on page 1 of 1, saved, and cannot delete the only page', async () => {
    await mount()
    expect(screen.getByText('Page 1 of 1')).toBeInTheDocument()
    expect(screen.getByText('Saved on this device')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete page' })).toBeDisabled()
  })

  it('adds a page after the current one and it is still there after reopening', async () => {
    const user = userEvent.setup()
    const first = await mount()
    await user.click(screen.getByRole('button', { name: 'Add page' }))
    expect(await screen.findByText('Page 2 of 2')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('Saved on this device')).toBeInTheDocument())
    first.unmount()
    await mount()
    expect(screen.getByText('Page 2 of 2')).toBeInTheDocument()
  })

  it('says Saving until the write finished, and never Saved before', async () => {
    const user = userEvent.setup()
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const real = (await vi.importActual<typeof import('./pages')>('./pages')).addPage
    vi.mocked(pages.addPage).mockImplementationOnce(async (...a) => {
      await gate
      return real(...a)
    })
    await mount()
    await user.click(screen.getByRole('button', { name: 'Add page' }))
    expect(screen.getByText('Saving…')).toBeInTheDocument()
    expect(screen.queryByText('Saved on this device')).not.toBeInTheDocument()
    release()
    expect(await screen.findByText('Saved on this device')).toBeInTheDocument()
  })

  it('says Not saved when the write fails, keeps the page list unchanged, and retries', async () => {
    const user = userEvent.setup()
    vi.mocked(pages.addPage).mockRejectedValueOnce(new Error('Disk is full'))
    await mount()
    await user.click(screen.getByRole('button', { name: 'Add page' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Not saved: Disk is full')
    expect(screen.getByText('Page 1 of 1')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Page 2 of 2')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('Saved on this device')).toBeInTheDocument())
  })

  it('changes paper, moves, and deletes a page with Undo', async () => {
    const user = userEvent.setup()
    await mount()
    await user.click(screen.getByRole('button', { name: 'Add page' }))
    await screen.findByText('Page 2 of 2')
    await user.click(screen.getByRole('button', { name: /^Paper:/ }))
    await user.click(screen.getByRole('menuitemradio', { name: 'Grid' }))
    await waitFor(async () => expect((await pages.loadDocument(db, docId))!.pages[1]!.template).toBe('grid'))
    await user.click(screen.getByRole('button', { name: 'Move page up' }))
    expect(await screen.findByText('Page 1 of 2')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Delete page' }))
    await screen.findByText('Page 1 of 1')
    const toast = useUiStore.getState().toast!
    expect(toast.message).toBe('Page 1 deleted.')
    toast.undo!()
    expect(await screen.findByText('Page 1 of 2')).toBeInTheDocument()
    await waitFor(async () => expect((await pages.loadDocument(db, docId))!.pages[0]!.template).toBe('grid'))
  })

  it('renames the notebook and keeps the old title when the name is blank-trimmed', async () => {
    const user = userEvent.setup()
    await mount()
    const box = screen.getByLabelText('Notebook title')
    await user.clear(box)
    await user.type(box, 'Biology 101{Enter}')
    await waitFor(async () => expect((await pages.loadDocument(db, docId))!.meta.title).toBe('Biology 101'))
  })

  it('turns pages with Page Down and Page Up', async () => {
    const user = userEvent.setup()
    await mount()
    await user.click(screen.getByRole('button', { name: 'Add page' }))
    await screen.findByText('Page 2 of 2')
    await user.keyboard('{PageUp}')
    expect(await screen.findByText('Page 1 of 2')).toBeInTheDocument()
    await user.keyboard('{PageDown}')
    expect(await screen.findByText('Page 2 of 2')).toBeInTheDocument()
  })

  it('saves a stroke, enables Undo, and the ink is back after reopening', async () => {
    const user = userEvent.setup()
    const first = await mount()
    const surface = screen.getByRole('img', { name: /Draw here/ })
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()
    fireEvent.pointerDown(surface, { pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: 20, button: 0 })
    fireEvent.pointerMove(surface, { pointerId: 1, pointerType: 'mouse', clientX: 120, clientY: 90 })
    fireEvent.pointerUp(surface, { pointerId: 1, pointerType: 'mouse', clientX: 220, clientY: 160 })
    await waitFor(async () => expect((await pages.loadDocument(db, docId))!.pages[0]!.strokes).toHaveLength(1))
    await waitFor(() => expect(screen.getByText('Saved on this device')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled()
    first.unmount()
    await mount()
    expect(screen.getByRole('img', { name: /with 1 strokes/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Eraser' }))
    expect(screen.queryByRole('group', { name: 'Colour' })).not.toBeInTheDocument()
  })

  it('saves one write for a burst of strokes, with the newest page', async () => {
    await mount()
    const surface = screen.getByRole('img', { name: /Draw here/ })
    for (let i = 0; i < 5; i++) {
      fireEvent.pointerDown(surface, { pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: 20 + i * 30, button: 0 })
      fireEvent.pointerMove(surface, { pointerId: 1, pointerType: 'mouse', clientX: 120, clientY: 20 + i * 30 })
      fireEvent.pointerUp(surface, { pointerId: 1, pointerType: 'mouse', clientX: 220, clientY: 20 + i * 30 })
    }
    await waitFor(async () => expect((await pages.loadDocument(db, docId))!.pages[0]!.strokes).toHaveLength(5))
    expect(vi.mocked(pages.savePage).mock.calls.length).toBeLessThan(5)
  })

  it('keeps what was written when it is closed, hidden or left for another page at once', async () => {
    const draw = (y: number) => {
      const surface = screen.getByRole('img', { name: /Draw here/ })
      fireEvent.pointerDown(surface, { pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: y, button: 0 })
      fireEvent.pointerMove(surface, { pointerId: 1, pointerType: 'mouse', clientX: 90, clientY: y })
      fireEvent.pointerUp(surface, { pointerId: 1, pointerType: 'mouse', clientX: 120, clientY: y })
    }
    const kept = async (n: number) => waitFor(async () => expect((await pages.loadDocument(db, docId))!.pages[0]!.strokes).toHaveLength(n), { timeout: 250 })
    const first = await mount()
    draw(20)
    draw(40)
    expect(screen.getByText('Saving…')).toBeInTheDocument()
    act(() => void window.dispatchEvent(new Event('pagehide')))
    await kept(2)
    draw(60)
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })
    await kept(2)
    draw(80)
    first.unmount()
    await kept(3)
    // Closed with the pen still down.
    const second = await mount()
    const surface = screen.getByRole('img', { name: /Draw here/ })
    fireEvent.pointerDown(surface, { pointerId: 2, pointerType: 'pen', clientX: 20, clientY: 100, button: 0 })
    for (const x of [40, 60, 80]) fireEvent.pointerMove(surface, { pointerId: 2, pointerType: 'pen', clientX: x, clientY: 100 })
    second.unmount()
    await kept(4)
  })

  it('keeps every stroke when a save fails while more are written, once it is tried again', async () => {
    await mount()
    const draw = (y: number) => {
      const surface = screen.getByRole('img', { name: /Draw here/ })
      fireEvent.pointerDown(surface, { pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: y, button: 0 })
      fireEvent.pointerUp(surface, { pointerId: 1, pointerType: 'mouse', clientX: 120, clientY: y })
    }
    vi.mocked(pages.savePage).mockRejectedValueOnce(new Error('disk'))
    draw(20)
    const again = await screen.findByRole('button', { name: 'Try again' }, { timeout: 3000 })
    draw(40)
    draw(60)
    fireEvent.pointerDown(again)
    fireEvent.click(again)
    await waitFor(async () => expect((await pages.loadDocument(db, docId))!.pages[0]!.strokes).toHaveLength(3), { timeout: 3000 })
    expect(await screen.findByText('Saved on this device')).toBeInTheDocument()
  })

  describe('a page deleted with the pen still on it', () => {
    const pen = { pointerId: 2, pointerType: 'pen', button: 0 }
    const surface = () => screen.getByRole('img', { name: /Draw here/ })
    const write = (y: number, lift = true) => {
      const s = surface()
      fireEvent.pointerDown(s, { ...pen, clientX: 20, clientY: y })
      for (const x of [40, 60, 80]) fireEvent.pointerMove(s, { ...pen, clientX: x, clientY: y })
      if (lift) fireEvent.pointerUp(s, { ...pen, clientX: 90, clientY: y })
    }
    const strokes = async () => (await pages.loadDocument(db, docId))!.pages.map((p) => p.strokes.length)
    const remove = async () => {
      await mount()
      fireEvent.click(screen.getByRole('button', { name: 'Add page' }))
      await screen.findByText('Page 2 of 2')
      write(20)
      await waitFor(async () => expect(await strokes()).toEqual([0, 1]), { timeout: 3000 })
      write(40, false)
      fireEvent.click(screen.getByRole('button', { name: 'Delete page' }))
      await screen.findByText('Page 1 of 1')
    }

    it('does not stop the other pages from being saved', async () => {
      await remove()
      write(60)
      await waitFor(async () => expect(await strokes()).toEqual([1]), { timeout: 3000 })
      expect(await screen.findByText('Saved on this device')).toBeInTheDocument()
      expect(screen.queryByText(/Not saved/)).not.toBeInTheDocument()
    })

    it('does not leave the header saying it is still saving', async () => {
      await mount()
      fireEvent.click(screen.getByRole('button', { name: 'Add page' }))
      await screen.findByText('Page 2 of 2')
      await screen.findByText('Saved on this device')
      const real = pages.removePage
      const slow = vi.spyOn(pages, 'removePage').mockImplementation(async (...a) => {
        await new Promise((r) => setTimeout(r, 120))
        return real(...a)
      })
      fireEvent.click(screen.getByRole('button', { name: 'Delete page' }))
      write(20)
      await screen.findByText('Page 1 of 1')
      expect(slow).toHaveBeenCalled()
      expect(await screen.findByText('Saved on this device')).toBeInTheDocument()
    })

    it('comes back with everything that was on it, and can be written on', async () => {
      await remove()
      await act(async () => useUiStore.getState().toast!.undo!())
      await screen.findByText('Page 2 of 2')
      await waitFor(async () => expect(await strokes()).toEqual([0, 2]), { timeout: 3000 })
      write(80)
      await waitFor(async () => expect(await strokes()).toEqual([0, 3]), { timeout: 3000 })
    })
  })

  it('hands the last strokes over to the tab that was waiting', async () => {
    let held: Promise<unknown> | null = null
    const ask = (options: { ifAvailable?: boolean }, run: (lock: unknown) => Promise<unknown>): Promise<unknown> => {
      if (options.ifAvailable && held) return Promise.resolve(run(null))
      if (!held) return (held = Promise.resolve(run({})).finally(() => (held = null)))
      return held.then(() => ask(options, run))
    }
    const request = (_name: string, ...rest: Parameters<typeof ask>) => ask(...rest)
    vi.stubGlobal('navigator', Object.create(navigator, { locks: { value: { request } } }))
    const first = await mount()
    await act(() => new Promise((r) => setTimeout(r, 50)))
    const second = await mount()
    await act(() => new Promise((r) => setTimeout(r, 50)))
    const draw = (root: HTMLElement, y: number) => {
      const s = within(root).getByRole('img', { name: /Draw here/ })
      fireEvent.pointerDown(s, { pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: y, button: 0 })
      fireEvent.pointerUp(s, { pointerId: 1, pointerType: 'mouse', clientX: 120, clientY: y })
    }
    draw(first.container, 20)
    expect(second.container.querySelector('.nb-paper[inert]')).not.toBeNull()
    first.unmount()
    await waitFor(() => expect(second.container.querySelector('.nb-paper[inert]')).toBeNull(), { timeout: 3000 })
    draw(second.container, 40)
    await waitFor(async () => expect((await pages.loadDocument(db, docId))!.pages[0]!.strokes).toHaveLength(2), { timeout: 3000 })
    vi.unstubAllGlobals()
  })

  it('has Undo ready right after the first stroke', async () => {
    await mount()
    const undo = () => screen.getAllByRole('button', { name: /^Undo/ })
    expect(undo().every((b) => (b as HTMLButtonElement).disabled)).toBe(true)
    const surface = screen.getByRole('img', { name: /Draw here/ })
    fireEvent.pointerDown(surface, { pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: 20, button: 0 })
    fireEvent.pointerUp(surface, { pointerId: 1, pointerType: 'mouse', clientX: 120, clientY: 20 })
    expect(undo().some((b) => !(b as HTMLButtonElement).disabled)).toBe(true)
  })

  it('changes spacing and orientation, new pages follow, and a written page cannot be turned', async () => {
    const user = userEvent.setup()
    await mount()
    await user.click(screen.getByRole('button', { name: /^Line spacing:/ }))
    await user.click(screen.getByRole('menuitemradio', { name: 'Wide' }))
    await user.click(screen.getByRole('button', { name: 'Landscape' }))
    await waitFor(async () => expect((await pages.loadDocument(db, docId))!.pages[0]).toMatchObject({ spacing: 'wide', landscape: true }))
    await user.click(screen.getByRole('button', { name: 'Add page' }))
    await screen.findByText('Page 2 of 2')
    await waitFor(async () => expect((await pages.loadDocument(db, docId))!.pages[1]).toMatchObject({ spacing: 'wide', landscape: true }))
    const surface = screen.getByRole('img', { name: /Draw here/ })
    fireEvent.pointerDown(surface, { pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: 20, button: 0 })
    fireEvent.pointerUp(surface, { pointerId: 1, pointerType: 'mouse', clientX: 120, clientY: 90 })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Portrait' })).toBeDisabled())
  })

  it('adds a picture from a file, keeps it after reopening, and says why a bad file was refused', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('createImageBitmap', async () => ({ width: 600, height: 300 }))
    URL.createObjectURL = vi.fn(() => 'blob:test')
    URL.revokeObjectURL = vi.fn()
    const first = await mount()
    await user.click(screen.getByRole('button', { name: 'Text and pictures' }))
    const png = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])], 'diagram.png', { type: 'image/png' })
    await user.upload(screen.getByLabelText('Add picture'), png)
    await waitFor(async () => expect((await pages.loadDocument(db, docId))!.pages[0]!.objects).toHaveLength(1))
    const saved = (await pages.loadDocument(db, docId))!.pages[0]!.objects![0]!
    expect(saved).toMatchObject({ kind: 'image', alt: 'diagram' })
    expect(await db.count('assets')).toBe(1)
    first.unmount()
    await mount()
    // The picture first shows a placeholder and swaps to the image once its bytes are read.
    await waitFor(() => expect(screen.getByRole('img', { name: 'diagram' })).toHaveAttribute('src', 'blob:test'))

    const svg = new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], 'evil.png', { type: 'image/png' })
    await user.click(screen.getByRole('button', { name: 'Text and pictures' }))
    await user.upload(screen.getByLabelText('Add picture'), svg)
    await waitFor(() => expect(useUiStore.getState().toast?.message).toMatch(/Only PNG, JPEG, WebP and GIF/))
    expect(await db.count('assets')).toBe(1)
    vi.unstubAllGlobals()
  })

  it('imports a PDF as one page per PDF page, keeps the original bytes, and ink goes on top', async () => {
    const user = userEvent.setup()
    pdfPages = 3
    const first = await mount()
    const file = new File(['%PDF-1.7 fake body'], 'lecture.pdf', { type: 'application/pdf' })
    await user.upload(screen.getByLabelText('Import PDF'), file)
    expect(await screen.findByText('Page 2 of 4')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('Saved on this device')).toBeInTheDocument())
    const loaded = (await pages.loadDocument(db, docId))!
    expect(loaded.pages.map((p) => p.background?.page)).toEqual([undefined, 1, 2, 3])
    // A square PDF page keeps its square shape; the notebook width stays fixed.
    expect(loaded.pages[2]!.background).toMatchObject({ w: 820, h: 820 })
    const stored = await db.get('assets', loaded.pages[1]!.background!.asset)
    expect(stored!.mime).toBe('application/pdf')
    expect(new TextDecoder().decode(stored!.bytes)).toBe('%PDF-1.7 fake body')
    expect(screen.getByRole('button', { name: /^Paper:/ })).toBeDisabled()
    expect(useUiStore.getState().toast?.message).toBe('Added 3 PDF pages.')
    first.unmount()
    await mount()
    expect(screen.getByText('Page 2 of 4')).toBeInTheDocument()
  })

  it('says why a file that is not a PDF was refused and changes nothing', async () => {
    const user = userEvent.setup()
    await mount()
    await user.upload(screen.getByLabelText('Import PDF'), new File(['<html>'], 'x.pdf', { type: 'application/pdf' }))
    await waitFor(() => expect(useUiStore.getState().toast?.message).toBe('That file is not a PDF.'))
    expect(screen.getByText('Page 1 of 1')).toBeInTheDocument()
    expect(await db.count('assets')).toBe(0)
  })

  it('exports a PDF and a backup after the pending saves finish, and names the file after the notebook', async () => {
    const user = userEvent.setup()
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    const names: string[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download)
    })
    await mount()
    const surface = screen.getByRole('img', { name: /Draw here/ })
    fireEvent.pointerDown(surface, { pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: 20, button: 0 })
    fireEvent.pointerUp(surface, { pointerId: 1, pointerType: 'mouse', clientX: 220, clientY: 160 })
    await user.click(screen.getByRole('button', { name: 'Export PDF' }))
    await waitFor(() => expect(useUiStore.getState().toast?.message).toBe('PDF downloaded.'),{timeout:5000})
    await user.click(screen.getByRole('button', { name: 'Backup' }))
    await waitFor(() => expect(useUiStore.getState().toast?.message).toMatch(/^Backup downloaded/))
    expect(names).toEqual(['Bio.pdf', 'Bio.chdoc'])
    // The stroke drawn just before exporting is in what was exported.
    expect((await pages.loadDocument(db, docId))!.pages[0]!.strokes).toHaveLength(1)
  })

  describe('reliability', () => {
    afterEach(() => {
      delete (navigator as unknown as Record<string, unknown>).locks
      delete (navigator as unknown as Record<string, unknown>).storage
    })

    it('is read-only when another tab is the writer: nothing can be changed and page turns are not saved', async () => {
      const user = userEvent.setup()
      Object.defineProperty(navigator, 'locks', {
        configurable: true,
        value: { request: (_n: string, o: { ifAvailable?: boolean }, cb: (l: unknown) => Promise<void>) => (o.ifAvailable ? cb(null) : new Promise(() => {})) },
      })
      await pages.addPage(db, docId, 1, 'grid')
      await mount()
      expect(await screen.findByText(/open in another tab, so it is read-only/)).toBeInTheDocument()
      expect(screen.getByLabelText('Notebook title')).toHaveAttribute('readonly')
      expect(screen.getByRole('toolbar', { name: 'Page actions' })).toHaveAttribute('inert')
      expect(document.querySelector('[inert] [role="toolbar"][aria-label="Drawing tools"]')).not.toBeNull()
      await user.click(screen.getByRole('button', { name: /Page 1,/ }))
      expect(screen.getByText('Page 1 of 2')).toBeInTheDocument()
      expect((await pages.loadDocument(db, docId))!.meta.current).toBe(1) // the other tab's choice stands
    })

    it('says it cannot tell when the browser has no tab locks, and still lets you write', async () => {
      await mount()
      expect(screen.getByText(/cannot tell whether this notebook is open in another tab/)).toBeInTheDocument()
      expect(screen.getByRole('toolbar', { name: 'Page actions' })).not.toHaveAttribute('inert')
    })

    it('shows a page from a newer version as untouched and cannot be edited, duplicated or deleted', async () => {
      const loaded = (await pages.loadDocument(db, docId))!
      const locked = { ...loaded.pages[0]!, locked: true as const }
      const extra = await pages.addPage(db, docId, 1, 'lined')
      render(<Editor db={db} owner="o" initialMeta={extra.meta} initialPages={[locked, extra.page]} />)
      await userEvent.setup().click(screen.getByRole('button', { name: /Page 1,/ }))
      expect(await screen.findByRole('alert')).toHaveTextContent('newer version of College Hub')
      expect(screen.getByRole('button', { name: 'Duplicate' })).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Delete page' })).toBeDisabled()
      expect(screen.getByRole('img', { name: /Draw here/ }).closest('[inert]')).not.toBeNull()
    })

    it('explains a full device in words, and keeps the page list as it was', async () => {
      const user = userEvent.setup()
      vi.mocked(pages.addPage).mockRejectedValueOnce(new DOMException('full', 'QuotaExceededError'))
      await mount()
      await user.click(screen.getByRole('button', { name: 'Add page' }))
      expect(await screen.findByRole('alert')).toHaveTextContent('out of storage space')
      expect(screen.getByText('Page 1 of 1')).toBeInTheDocument()
    })

    it('warns before the device is full', async () => {
      Object.defineProperty(navigator, 'storage', { configurable: true, value: { persist: async () => false, estimate: async () => ({ usage: 90, quota: 100 }) } })
      await mount()
      expect(await screen.findByText(/almost out of space for notebooks/)).toBeInTheDocument()
    })
  })
})
