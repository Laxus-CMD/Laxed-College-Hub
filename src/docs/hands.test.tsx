import 'fake-indexeddb/auto'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { openDocsDb, type Db } from './db'
import { Editor } from './Editor'
import { History, newPage, type Page } from './ink'
import { InkSurface, type Pen } from './InkSurface'
import * as pages from './pages'
import { createDoc } from './registry'
import { AnyColor } from './SizeBar'
import Whiteboard from './Whiteboard'

/** A pen, the palm of the hand that holds it, and the fingers of the other one, all on the glass at once. */

let n = 0
let db: Db
let id = ''
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)))
const stored = async () => (await pages.loadDocument(db, id))!.pages[0]!
type Kind = 'pointerDown' | 'pointerMove' | 'pointerUp' | 'pointerCancel'
const on = (el: Element, kind: Kind, pointerId: number, pointerType: string, clientX: number, clientY: number, isPrimary = true) =>
  fireEvent[kind](el, { pointerId, pointerType, clientX, clientY, button: 0, buttons: kind === 'pointerUp' ? 0 : 1, isPrimary })
const write = (el: Element, pointer: number, y: number) => {
  on(el, 'pointerDown', pointer, 'pen', 10, y)
  for (const x of [40, 80, 120, 160]) on(el, 'pointerMove', pointer, 'pen', x, y + x / 10)
  on(el, 'pointerUp', pointer, 'pen', 160, y + 16)
}

beforeEach(async () => {
  vi.restoreAllMocks()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  localStorage.clear()
  db = await openDocsDb({ kind: 'account', id: `hands${n++}` })
})

describe('on a whiteboard', () => {
  const open = async () => {
    const meta = await createDoc(db, { kind: 'whiteboard' })
    id = meta.id
    render(<Whiteboard db={db} owner={`h${n}`} initialMeta={meta} initialPage={await stored()} />)
    await wait(30)
    return document.querySelector('.brd-stage')!
  }

  it('the pen writes with a palm already down', async () => {
    const s = await open()
    write(s, 5, 50)
    await wait(400)
    on(s, 'pointerDown', 1, 'touch', 300, 300)
    write(s, 6, 200)
    on(s, 'pointerUp', 1, 'touch', 300, 300)
    await waitFor(async () => expect((await stored()).strokes).toHaveLength(2), { timeout: 3000 })
  })

  it('a palm that lands in two places neither ends the stroke nor undoes the last one', async () => {
    const s = await open()
    write(s, 5, 50)
    on(s, 'pointerDown', 6, 'pen', 10, 100)
    on(s, 'pointerMove', 6, 'pen', 80, 110)
    on(s, 'pointerDown', 1, 'touch', 300, 300)
    on(s, 'pointerDown', 2, 'touch', 330, 300, false)
    on(s, 'pointerMove', 6, 'pen', 150, 120)
    on(s, 'pointerUp', 6, 'pen', 150, 120)
    on(s, 'pointerUp', 1, 'touch', 300, 300)
    on(s, 'pointerUp', 2, 'touch', 330, 300, false)
    await waitFor(async () => expect((await stored()).strokes).toHaveLength(2), { timeout: 3000 })
  })

  it('goes on taking strokes after a pen came down in the middle of a pinch', async () => {
    const s = await open()
    on(s, 'pointerDown', 1, 'touch', 300, 300)
    on(s, 'pointerDown', 2, 'touch', 400, 300, false)
    on(s, 'pointerMove', 2, 'touch', 450, 300, false)
    write(s, 5, 50)
    on(s, 'pointerUp', 1, 'touch', 300, 300)
    on(s, 'pointerUp', 2, 'touch', 450, 300, false)
    for (let i = 0; i < 3; i++) write(s, 10 + i, 100 + i * 30)
    await waitFor(async () => expect((await stored()).strokes).toHaveLength(4), { timeout: 3000 })
  })

  it('fingers draw until there is a pen, and again when told to', async () => {
    const s = await open()
    const finger = (pointer: number) => {
      on(s, 'pointerDown', pointer, 'touch', 10, 400)
      for (const x of [60, 120]) on(s, 'pointerMove', pointer, 'touch', x, 420)
      on(s, 'pointerUp', pointer, 'touch', 120, 420)
    }
    finger(1)
    write(s, 5, 50)
    await wait(400)
    finger(2)
    await waitFor(async () => expect((await stored()).strokes).toHaveLength(2), { timeout: 3000 })
    fireEvent.click(screen.getByRole('button', { name: 'Only the pen writes' }))
    finger(3)
    await waitFor(async () => expect((await stored()).strokes).toHaveLength(3), { timeout: 3000 })
  })

  it('a cancelled stroke leaves nothing, and the next one is taken', async () => {
    const s = await open()
    on(s, 'pointerDown', 1, 'mouse', 10, 10)
    on(s, 'pointerMove', 1, 'mouse', 90, 10)
    on(s, 'pointerCancel', 1, 'mouse', 90, 10)
    write(s, 5, 50)
    await waitFor(async () => expect((await stored()).strokes).toHaveLength(1), { timeout: 3000 })
  })

  it('a stroke held still becomes a straight line', async () => {
    const s = await open()
    on(s, 'pointerDown', 1, 'mouse', 50, 100)
    for (let i = 1; i <= 20; i++) on(s, 'pointerMove', 1, 'mouse', 50 + i * 12, 100 + Math.sin(i) * 4)
    await wait(600)
    on(s, 'pointerUp', 1, 'mouse', 290, 103)
    await waitFor(async () => expect((await stored()).strokes).toHaveLength(1), { timeout: 3000 })
    expect(new Set((await stored()).strokes[0]!.pts.filter((_, i) => i % 3 === 1)).size).toBe(1)
  })

  describe('text nobody kept', () => {
    const box = async () => {
      const s = await open()
      fireEvent.keyDown(document.body, { key: 't' })
      on(s, 'pointerDown', 1, 'mouse', 200, 200)
      on(s, 'pointerUp', 1, 'mouse', 200, 200)
      return screen.findByRole('textbox', { name: 'Text' })
    }
    const gone = async () => {
      fireEvent.keyDown(document.body, { key: 'y', ctrlKey: true })
      await wait(600)
      expect((await stored()).objects ?? []).toEqual([])
    }
    it('typed, then cleared a while later', async () => {
      const f = await box()
      fireEvent.change(f, { target: { value: 'hello' } })
      await wait(1300)
      fireEvent.change(f, { target: { value: '' } })
      fireEvent.blur(f)
      await gone()
    })
    it('typed and cleared at once', async () => {
      const f = await box()
      fireEvent.change(f, { target: { value: 'h' } })
      fireEvent.change(f, { target: { value: '' } })
      fireEvent.blur(f)
      await gone()
    })
    it('never typed in', async () => {
      fireEvent.blur(await box())
      await gone()
    })
  })

  it('undo takes back an empty new box and nothing before it', async () => {
    const s = await open()
    write(s, 5, 50)
    fireEvent.keyDown(document.body, { key: 't' })
    on(s, 'pointerDown', 1, 'mouse', 200, 200)
    on(s, 'pointerUp', 1, 'mouse', 200, 200)
    const f = await screen.findByRole('textbox', { name: 'Text' })
    const undo = screen.getByRole('button', { name: /^Undo/ })
    // What a browser does: the press moves the focus unless it is told not to.
    if (fireEvent.mouseDown(undo)) f.blur()
    fireEvent.click(undo)
    await wait(600)
    expect((await stored()).objects ?? []).toEqual([])
    expect((await stored()).strokes).toHaveLength(1)
  })

  it('undo of a new box with words in it leaves no empty one, and redo brings the words back', async () => {
    const s = await open()
    fireEvent.keyDown(document.body, { key: 't' })
    on(s, 'pointerDown', 1, 'mouse', 200, 200)
    on(s, 'pointerUp', 1, 'mouse', 200, 200)
    const f = await screen.findByRole('textbox', { name: 'Text' })
    fireEvent.change(f, { target: { value: 'hello' } })
    fireEvent.click(screen.getByRole('button', { name: /^Undo/ }))
    await wait(600)
    expect((await stored()).objects ?? []).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: /^Redo/ }))
    await waitFor(async () => expect((await stored()).objects).toMatchObject([{ text: 'hello' }]), { timeout: 3000 })
  })

  it('a press on the title gets to the title', async () => {
    await open()
    expect(fireEvent.mouseDown(screen.getByRole('textbox', { name: /title|name/i }))).toBe(true)
    expect(fireEvent.mouseDown(screen.getByRole('button', { name: /^Undo/ }))).toBe(false)
  })

  it('a pinch begun too soon after the pen leaves no mark, and the next finger draws', async () => {
    const s = await open()
    write(s, 5, 50)
    fireEvent.click(screen.getByRole('button', { name: 'Only the pen writes' }))
    on(s, 'pointerDown', 1, 'touch', 300, 300)
    await wait(400)
    on(s, 'pointerDown', 2, 'touch', 400, 300, false)
    for (const x of [440, 480]) on(s, 'pointerMove', 2, 'touch', x, 300, false)
    on(s, 'pointerUp', 2, 'touch', 480, 300, false)
    on(s, 'pointerUp', 1, 'touch', 300, 300)
    on(s, 'pointerDown', 3, 'touch', 10, 400)
    for (const x of [60, 120]) on(s, 'pointerMove', 3, 'touch', x, 420)
    on(s, 'pointerUp', 3, 'touch', 120, 420)
    await wait(600)
    expect((await stored()).strokes).toHaveLength(2)
  })

  it('puts a note on the board with the keyboard alone, but not from the size bar', async () => {
    await open()
    const tool = screen.getByRole('button', { name: /^Shape/ })
    tool.focus()
    fireEvent.click(tool)
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'Enter' })
    await wait(600)
    expect((await stored()).strokes).toHaveLength(0)
    expect(tool).not.toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' })
    await waitFor(async () => expect((await stored()).strokes).toHaveLength(1), { timeout: 3000 })
  })

  it('arrow keys with nothing left to move keep what can be redone', async () => {
    await open()
    fireEvent.keyDown(document.body, { key: 'n' })
    fireEvent.keyDown(document.body, { key: 'Enter' })
    const f = await screen.findByRole('textbox', { name: 'Sticky note text' })
    fireEvent.blur(f)
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })
    fireEvent.keyDown(document.body, { key: 'ArrowLeft' })
    expect(screen.getByRole('button', { name: /^Redo/ })).toBeEnabled()
  })

  it('only looks while another tab has it, then starts from what that tab left', async () => {
    let grant = () => {}
    const request = (_name: string, options: unknown, run?: (lock: unknown) => Promise<unknown>) => {
      const work = (typeof options === 'function' ? options : run) as (lock: unknown) => Promise<unknown>
      const now = typeof options === 'object' && (options as { ifAvailable?: boolean }).ifAvailable
      return now ? Promise.resolve(work(null)) : new Promise((r) => (grant = () => r(work({}))))
    }
    vi.stubGlobal('navigator', Object.create(navigator, { locks: { value: { request } } }))
    const s = await open()
    write(s, 5, 50)
    await wait(600)
    const page = await stored()
    expect(page.strokes).toHaveLength(0)
    await pages.savePage(db, id, { ...page, rev: 1, strokes: [{ id: 'theirs', tool: 'pen', color: '#000000', size: 3, pts: [0, 0, 0.5, 9, 9, 0.5] }] })
    await act(async () => grant())
    await wait(100)
    fireEvent.keyDown(document.body, { key: 'p' })
    write(s, 6, 150)
    await waitFor(async () => expect((await stored()).strokes.map((k) => k.id)[0]).toBe('theirs'))
    await waitFor(async () => expect((await stored()).strokes).toHaveLength(2), { timeout: 3000 })
    vi.unstubAllGlobals()
  })
})

describe('on a notebook page', () => {
  const pen: Pen = { tool: 'pen', color: '#2563eb', size: 3, stylusOnly: true }
  const open = (p: Pen, start: Page = newPage('p')) => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 820, height: 1060, right: 820, bottom: 1060, x: 0, y: 0, toJSON() {} })
    const commits: Page[] = []
    render(
      <main>
        <InkSurface db={null} page={start} history={new History()} pen={p} onCommit={(next) => commits.push(next)} />
      </main>,
    )
    return { commits, c: screen.getByRole('img') }
  }

  it('the pen writes with a palm already down', () => {
    const { commits, c } = open(pen)
    on(c, 'pointerDown', 1, 'touch', 500, 800)
    write(c, 5, 50)
    expect(commits[0]!.strokes[0]!.pts.length).toBeGreaterThan(5)
  })
  it('a palm that lands in two places does not end the stroke', () => {
    const { commits, c } = open({ ...pen, stylusOnly: false })
    on(c, 'pointerDown', 5, 'pen', 10, 50)
    on(c, 'pointerDown', 1, 'touch', 500, 800)
    on(c, 'pointerDown', 2, 'touch', 540, 800, false)
    on(c, 'pointerMove', 5, 'pen', 180, 60)
    on(c, 'pointerUp', 5, 'pen', 180, 60)
    expect(commits).toHaveLength(1)
  })
  it.each(['pen', 'eraser', 'select'] as const)('a pinch with the %s in hand changes nothing', (tool) => {
    const { commits, c } = open({ ...pen, tool, stylusOnly: false }, { ...newPage('p'), strokes: [{ id: 'a', tool: 'pen', color: '#000000', size: 3, pts: [300, 300, 0.5, 320, 300, 0.5] }] })
    on(c, 'pointerDown', 1, 'touch', 200, 300)
    on(c, 'pointerDown', 2, 'touch', 600, 300, false)
    for (const x of [230, 270, 310]) on(c, 'pointerMove', 1, 'touch', x, 300)
    on(c, 'pointerUp', 1, 'touch', 310, 300)
    on(c, 'pointerUp', 2, 'touch', 600, 300, false)
    expect(commits).toHaveLength(0)
  })
})

describe('any color', () => {
  const setup = () => {
    const picked: string[] = []
    const view = render(<AnyColor value="#000000" onPick={(c) => picked.push(c)} grab={() => (c) => picked.push(`grabbed ${c}`)} />)
    const field = screen.getByLabelText('Any color') as HTMLInputElement
    const set = (v: string) => {
      field.value = v
      field.dispatchEvent(new Event('input', { bubbles: true }))
    }
    return { picked, view, field, set }
  }
  it('counts once, however many are tried', () => {
    const t = setup()
    for (const c of ['#111111', '#222222', '#333333']) t.set(c)
    expect(t.picked).toEqual([])
    t.field.dispatchEvent(new Event('change', { bubbles: true }))
    expect(t.picked).toEqual(['grabbed #333333'])
  })
  it('still counts when the press that closes the picker takes it off the page', () => {
    const t = setup()
    t.set('#222222')
    t.view.unmount()
    expect(t.picked).toEqual(['grabbed #222222'])
  })
})

it('a color that arrives as another tool is chosen does not bring the old tool back', async () => {
  const meta = await createDoc(db, { title: 'N' })
  render(<Editor db={db} owner={`c${n}`} initialMeta={meta} initialPages={(await pages.loadDocument(db, meta.id))!.pages} />)
  await wait(50)
  const field = screen.getByLabelText('Any color') as HTMLInputElement
  field.value = '#123456'
  field.dispatchEvent(new Event('input', { bubbles: true }))
  fireEvent.click(screen.getByRole('button', { name: 'Eraser' }))
  await wait(20)
  expect(screen.getByRole('button', { name: 'Eraser' })).toHaveAttribute('aria-pressed', 'true')
})

describe('only the pen writes', () => {
  const open = async () => {
    const meta = await createDoc(db, { title: 'N' })
    const loaded = (await pages.loadDocument(db, meta.id))!
    const view = render(<Editor db={db} owner={`e${n}`} initialMeta={meta} initialPages={loaded.pages} />)
    await wait(50)
    return view
  }
  const toggle = () => screen.getByRole('button', { name: 'Only the pen writes' })
  it('from the first pen on, through other tools and other notebooks, until told otherwise', async () => {
    const first = await open()
    expect(screen.queryByRole('button', { name: 'Only the pen writes' })).not.toBeInTheDocument()
    on(document.querySelector('.nb-paper canvas[role=img]')!, 'pointerDown', 3, 'pen', 10, 10)
    expect(toggle()).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Select' }))
    first.unmount()
    const second = await open()
    expect(toggle()).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(toggle())
    second.unmount()
    await open()
    on(document.querySelector('.nb-paper canvas[role=img]')!, 'pointerDown', 4, 'pen', 10, 10)
    expect(toggle()).toHaveAttribute('aria-pressed', 'false')
  })
  it('a pen that lifts over the tools still frees the fingers to pinch', async () => {
    await open()
    const main = document.querySelector('.nb-scroll')!
    const zoom = () => document.querySelector('.nb-root, main')!.ownerDocument.body.textContent!.match(/\d+%/)?.[0]
    const before = zoom()
    on(main, 'pointerDown', 3, 'pen', 5, 5)
    on(document.body, 'pointerUp', 3, 'pen', 5, 900)
    await wait(400)
    const two = (d: number) => [{ clientX: 100, clientY: 100 }, { clientX: 100 + d, clientY: 100 }]
    fireEvent.touchStart(main, { touches: two(100) })
    fireEvent.touchMove(main, { touches: two(180) })
    await wait(50)
    expect(before).toBeDefined()
    expect(zoom()).not.toBe(before)
  })
})
