import 'fake-indexeddb/auto'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { openDocsDb, type Db } from './db'
import * as pages from './pages'
import { createDoc, getDoc } from './registry'
import Whiteboard from './Whiteboard'

let n = 0
let db: Db
let id = ''
beforeEach(async () => {
  vi.restoreAllMocks()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  localStorage.clear()
  db = await openDocsDb({ kind: 'account', id: `board${n++}` })
})

async function open(newer = false) {
  const meta = await createDoc(db, { kind: 'whiteboard', title: 'Plan' })
  id = meta.id
  const page = (await pages.loadDocument(db, id))!.pages[0]!
  if (newer) {
    await pages.savePage(db, id, { ...page, rev: 1 })
    const row = (await db.get('pages', [id, page.id]))!
    await db.put('pages', { ...row, data: { ...row.data, schema: 99 as never } })
  }
  render(<Whiteboard db={db} owner={`o${n}`} initialMeta={meta} initialPage={page} />)
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30))
  })
  const stage = document.querySelector('.brd-stage')!
  Object.assign(stage, { setPointerCapture() {}, releasePointerCapture() {}, hasPointerCapture: () => false })
  return stage
}
const drag = (stage: Element, pts: [number, number][], more: object = {}) => {
  const o = { pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1, isPrimary: true, ...more }
  fireEvent.pointerDown(stage, { ...o, clientX: pts[0]![0], clientY: pts[0]![1] })
  for (const [clientX, clientY] of pts.slice(1)) fireEvent.pointerMove(stage, { ...o, clientX, clientY })
  fireEvent.pointerUp(stage, { ...o, buttons: 0, clientX: pts.at(-1)![0], clientY: pts.at(-1)![1] })
}
const stored = async () => (await pages.loadDocument(db, id))!.pages[0]!
const line: [number, number][] = [[10, 10], [40, 12], [80, 20], [120, 30]]

describe('Whiteboard', () => {
  it('keeps what is drawn, and takes it back and puts it back', async () => {
    const stage = await open()
    drag(stage, line)
    await waitFor(async () => expect((await stored()).strokes).toHaveLength(1), { timeout: 3000 })
    await userEvent.click(screen.getByRole('button', { name: /^Undo/ }))
    await waitFor(async () => expect((await stored()).strokes).toHaveLength(0), { timeout: 3000 })
    await userEvent.click(screen.getByRole('button', { name: /^Redo/ }))
    await waitFor(async () => expect((await stored()).strokes).toHaveLength(1), { timeout: 3000 })
  })

  it('puts a sticky note where it is asked and types in it', async () => {
    const stage = await open()
    fireEvent.keyDown(document.body, { key: 'n' })
    drag(stage, [[200, 200], [200, 200]])
    const field = await screen.findByRole('textbox', { name: /note|text/i })
    fireEvent.change(field, { target: { value: 'Ask in class' } })
    await waitFor(async () => expect((await stored()).objects).toMatchObject([{ text: 'Ask in class', fill: expect.stringMatching(/^#/) }]), { timeout: 3000 })
  })

  it('writes the last change when it is closed at once', async () => {
    const stage = await open()
    drag(stage, line)
    document.body.innerHTML = ''
    act(() => void window.dispatchEvent(new Event('pagehide')))
    await waitFor(async () => expect((await stored()).strokes).toHaveLength(1))
  })

  it('writes at once when the app is hidden before the system takes the pen away', async () => {
    const stage = await open()
    const pen = { pointerId: 3, pointerType: 'pen', button: 0, buttons: 1, isPrimary: true }
    fireEvent.pointerDown(stage, { ...pen, clientX: 10, clientY: 10 })
    for (const x of [30, 50, 70]) fireEvent.pointerMove(stage, { ...pen, clientX: x, clientY: 12 })
    const see = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    fireEvent(document, new Event('visibilitychange'))
    fireEvent.pointerCancel(stage, { ...pen, clientX: 70, clientY: 12 })
    await waitFor(async () => expect((await stored()).strokes).toHaveLength(1), { timeout: 200 })
    see.mockRestore()
  })

  it('says so when it cannot be kept, and keeps trying to', async () => {
    const stage = await open()
    const real = pages.savePage
    const save = vi.spyOn(pages, 'savePage').mockRejectedValue(new Error('disk'))
    drag(stage, line)
    expect(await screen.findByRole('alert', {}, { timeout: 3000 })).toBeInTheDocument()
    save.mockImplementation(real)
    drag(stage, line)
    await waitFor(async () => expect((await stored()).strokes).toHaveLength(2), { timeout: 3000 })
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  })

  it('leaves one from a newer version of the app as it is', async () => {
    const stage = await open(true)
    const before = await db.getAll('pages')
    drag(stage, line)
    await act(() => new Promise((r) => setTimeout(r, 600)))
    expect(await db.getAll('pages')).toEqual(before)
  })

  it('takes a new name', async () => {
    await open()
    const title = screen.getByDisplayValue('Plan')
    await userEvent.click(title)
    expect(title).toHaveFocus()
    await userEvent.clear(title)
    await userEvent.type(title, 'Final plan{Enter}')
    await waitFor(async () => expect((await getDoc(db, id))!.title).toBe('Final plan'))
  })
})
