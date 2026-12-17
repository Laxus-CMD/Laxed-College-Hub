import { act, fireEvent, render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { History, newPage, type Page } from './ink'
import { InkSurface, type InkControls, type Pen } from './InkSurface'

const pen: Pen = { tool: 'pen', color: '#2563eb', size: 3, stylusOnly: false }

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 820, height: 1060, right: 820, bottom: 1060, x: 0, y: 0, toJSON() {} })
})

function setup(initial: Pen = pen, start: Page = newPage('p1')) {
  let p = initial
  const commits: Page[] = []
  const history = new History()
  const controls = createRef<InkControls>()
  let current = start
  const ui = () => <main><InkSurface db={null} page={current} history={history} pen={p} controls={controls} onCommit={(n) => { commits.push(n); current = n }} /></main>
  const view = render(ui())
  const canvas = () => screen.getByRole('img')
  const rerender = () => view.rerender(ui())
  const usePen = (next: Pen) => {
    p = next
    rerender()
  }
  const show = (page: Page) => {
    current = page
    rerender()
  }
  return { commits, history, controls, canvas, rerender, usePen, show }
}

const stroke = (el: Element, from: [number, number], to: [number, number], type = 'mouse', id = 1) => {
  fireEvent.pointerDown(el, { pointerId: id, pointerType: type, clientX: from[0], clientY: from[1], button: 0 })
  fireEvent.pointerMove(el, { pointerId: id, pointerType: type, clientX: (from[0] + to[0]) / 2, clientY: (from[1] + to[1]) / 2 })
  fireEvent.pointerMove(el, { pointerId: id, pointerType: type, clientX: to[0], clientY: to[1] })
  fireEvent.pointerUp(el, { pointerId: id, pointerType: type, clientX: to[0], clientY: to[1] })
}

describe('InkSurface', () => {
  it('commits one stroke when the pen lifts, never before', () => {
    const { commits, canvas } = setup()
    fireEvent.pointerDown(canvas(), { pointerId: 1, pointerType: 'mouse', clientX: 10, clientY: 10, button: 0 })
    fireEvent.pointerMove(canvas(), { pointerId: 1, pointerType: 'mouse', clientX: 50, clientY: 50 })
    expect(commits).toHaveLength(0)
    fireEvent.pointerUp(canvas(), { pointerId: 1, pointerType: 'mouse', clientX: 90, clientY: 90 })
    expect(commits).toHaveLength(1)
    expect(commits[0]!.strokes).toHaveLength(1)
    expect(commits[0]!.strokes[0]).toMatchObject({ tool: 'pen', color: '#2563eb', size: 3 })
    expect(commits[0]!.rev).toBe(1)
  })

  it('never edits the page it was given', () => {
    const start = newPage('p1')
    const { commits, canvas } = setup(pen, start)
    stroke(canvas(), [10, 10], [100, 100])
    expect(start.strokes).toHaveLength(0)
    expect(commits[0]).not.toBe(start)
  })

  it('draws a highlighter wider than the pen size', () => {
    const { commits, canvas } = setup({ ...pen, tool: 'highlighter' })
    stroke(canvas(), [10, 10], [100, 10])
    expect(commits[0]!.strokes[0]).toMatchObject({ tool: 'highlighter', size: 12 })
  })

  it('ignores a finger in stylus-only mode but a pen still draws', () => {
    const { commits, canvas } = setup({ ...pen, stylusOnly: true })
    stroke(canvas(), [10, 10], [100, 100], 'touch', 1)
    expect(commits).toHaveLength(0)
    stroke(canvas(), [10, 10], [100, 100], 'pen', 2)
    expect(commits).toHaveLength(1)
  })

  it('with a pen for writing, a finger moves the page instead', () => {
    const t = setup({ ...pen, stylusOnly: true })
    const c = t.canvas()
    const main = c.closest('main')!
    expect(c.style.touchAction).toBe('none')
    fireEvent.pointerDown(c, { pointerId: 1, isPrimary: true, pointerType: 'touch', clientX: 100, clientY: 300, button: 0 })
    fireEvent.pointerMove(c, { pointerId: 1, isPrimary: true, pointerType: 'touch', clientX: 100, clientY: 220 })
    expect(main.scrollTop).toBe(80)
    fireEvent.pointerUp(c, { pointerId: 1, isPrimary: true, pointerType: 'touch', clientX: 100, clientY: 220 })
    expect(t.commits).toHaveLength(0)
  })

  it('ignores the right mouse button', () => {
    const { commits, canvas } = setup()
    fireEvent.pointerDown(canvas(), { pointerId: 1, pointerType: 'mouse', clientX: 10, clientY: 10, button: 2 })
    fireEvent.pointerUp(canvas(), { pointerId: 1, pointerType: 'mouse', clientX: 10, clientY: 10 })
    expect(commits).toHaveLength(0)
  })

  it('a cancelled stroke leaves nothing behind', () => {
    const { commits, canvas } = setup()
    fireEvent.pointerDown(canvas(), { pointerId: 1, pointerType: 'pen', clientX: 10, clientY: 10, button: 0 })
    fireEvent.pointerCancel(canvas(), { pointerId: 1, pointerType: 'pen' })
    expect(commits).toHaveLength(0)
  })

  it('a pen the system takes away in the middle of a letter leaves what it wrote', () => {
    const { commits, canvas } = setup()
    fireEvent.pointerDown(canvas(), { pointerId: 1, pointerType: 'pen', clientX: 10, clientY: 10, button: 0 })
    for (const x of [30, 50, 70]) fireEvent.pointerMove(canvas(), { pointerId: 1, pointerType: 'pen', clientX: x, clientY: 20 })
    fireEvent.pointerCancel(canvas(), { pointerId: 1, pointerType: 'pen' })
    expect(commits).toHaveLength(1)
  })

  it('a pen whose lift never came loses neither stroke', () => {
    const { commits, canvas } = setup()
    fireEvent.pointerDown(canvas(), { pointerId: 1, pointerType: 'pen', clientX: 10, clientY: 10, button: 0 })
    for (const x of [30, 50, 70]) fireEvent.pointerMove(canvas(), { pointerId: 1, pointerType: 'pen', clientX: x, clientY: 20 })
    stroke(canvas(), [10, 200], [90, 200], 'pen', 2)
    expect(commits.at(-1)!.strokes).toHaveLength(2)
  })

  it('ends where the pen lifted, not at the last move before it', () => {
    const { commits, canvas } = setup()
    fireEvent.pointerDown(canvas(), { pointerId: 1, pointerType: 'pen', clientX: 10, clientY: 10, button: 0 })
    for (const x of [30, 50]) fireEvent.pointerMove(canvas(), { pointerId: 1, pointerType: 'pen', clientX: x, clientY: 10 })
    fireEvent.pointerUp(canvas(), { pointerId: 1, pointerType: 'pen', clientX: 64, clientY: 12 })
    expect(commits[0]!.strokes[0]!.pts.slice(-3, -1)).toEqual([64, 12])
  })

  it('an older page of its own that arrives late does not take back the stroke after it', () => {
    const { commits, canvas, show } = setup()
    stroke(canvas(), [10, 10], [90, 10])
    stroke(canvas(), [10, 50], [90, 50])
    show(commits[0]!)
    stroke(canvas(), [10, 90], [90, 90])
    expect(commits.at(-1)!.strokes).toHaveLength(3)
  })

  it('erases a whole stroke as one step, and undo and redo bring it back and away', () => {
    const t = setup()
    stroke(t.canvas(), [100, 100], [300, 100])
    t.rerender()
    t.usePen({ ...pen, tool: 'eraser' })
    stroke(t.canvas(), [150, 95], [250, 95])
    expect(t.commits).toHaveLength(2)
    expect(t.commits[1]!.strokes).toHaveLength(0)
    t.controls.current!.undo()
    expect(t.commits.at(-1)!.strokes).toHaveLength(1)
    t.controls.current!.redo()
    expect(t.commits.at(-1)!.strokes).toHaveLength(0)
  })

  it('an eraser pass that touches nothing commits nothing', () => {
    const t = setup({ ...pen, tool: 'eraser' })
    stroke(t.canvas(), [500, 500], [600, 500])
    expect(t.commits).toHaveLength(0)
  })

  it('undo with nothing to undo commits nothing', () => {
    const { commits, controls } = setup()
    controls.current!.undo()
    expect(commits).toHaveLength(0)
  })

  it('keeps two quick strokes: the second builds on the first even before React re-renders', () => {
    const { commits, canvas } = setup()
    stroke(canvas(), [10, 10], [100, 10])
    stroke(canvas(), [10, 50], [100, 50])
    expect(commits[1]!.strokes).toHaveLength(2)
  })

  describe('held still', () => {
    const wobbly = (c: Element) => {
      fireEvent.pointerDown(c, { pointerId: 1, pointerType: 'mouse', clientX: 100, clientY: 100, button: 0 })
      for (let i = 1; i <= 20; i++) fireEvent.pointerMove(c, { pointerId: 1, pointerType: 'mouse', clientX: 100 + i * 15, clientY: 100 + Math.sin(i) * 5 })
    }
    const ys = (p: Page) => new Set(p.strokes[0]!.pts.filter((_, i) => i % 3 === 1))
    it('a wobbly line is straightened, and its end follows the pen until it lifts', () => {
      vi.useFakeTimers()
      const t = setup()
      wobbly(t.canvas())
      vi.advanceTimersByTime(600)
      fireEvent.pointerMove(t.canvas(), { pointerId: 1, pointerType: 'mouse', clientX: 500, clientY: 104 })
      fireEvent.pointerUp(t.canvas(), { pointerId: 1, pointerType: 'mouse', clientX: 500, clientY: 104 })
      vi.useRealTimers()
      expect(t.commits).toHaveLength(1)
      expect(ys(t.commits[0]!).size).toBe(1)
      expect(t.commits[0]!.strokes[0]!.pts.at(-3)).toBeCloseTo(500, 0)
    })
    it('lifted at once, it stays as it was drawn', () => {
      const t = setup()
      wobbly(t.canvas())
      fireEvent.pointerUp(t.canvas(), { pointerId: 1, pointerType: 'mouse', clientX: 400, clientY: 104 })
      expect(ys(t.commits[0]!).size).toBeGreaterThan(3)
    })
  })

  it('a fast eraser misses nothing between two reports', () => {
    const t = setup()
    stroke(t.canvas(), [400, 50], [400, 60])
    t.usePen({ ...pen, tool: 'eraser', radius: 4 })
    stroke(t.canvas(), [100, 55], [700, 55])
    expect(t.commits.at(-1)!.strokes).toHaveLength(0)
  })

    describe('selection', () => {
    const boxAround = (t: ReturnType<typeof setup>) => {
      const c = t.canvas()
      fireEvent.pointerDown(c, { pointerId: 9, pointerType: 'mouse', clientX: 50, clientY: 50, button: 0 })
      for (const [x, y] of [[200, 100], [400, 300]]) fireEvent.pointerMove(c, { pointerId: 9, pointerType: 'mouse', clientX: x, clientY: y })
      fireEvent.pointerUp(c, { pointerId: 9, pointerType: 'mouse', clientX: 400, clientY: 300 })
    }
    const withStroke = () => {
      const t = setup()
      stroke(t.canvas(), [100, 100], [300, 200])
      t.usePen({ ...pen, tool: 'select' })
      return t
    }

    it('a box around a stroke selects it and shows handles', () => {
      const t = withStroke()
      boxAround(t)
      expect(screen.getByRole('group', { name: /1 stroke selected/ })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Rotate selection' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Resize selection' })).toBeInTheDocument()
    })

    it('a box around nothing selects nothing, and the selection only shows with the select tool', () => {
      const t = withStroke()
      const c = t.canvas()
      fireEvent.pointerDown(c, { pointerId: 9, pointerType: 'mouse', clientX: 600, clientY: 600, button: 0 })
      for (const [x, y] of [[650, 650], [700, 700]]) fireEvent.pointerMove(c, { pointerId: 9, pointerType: 'mouse', clientX: x, clientY: y })
      fireEvent.pointerUp(c, { pointerId: 9, pointerType: 'mouse', clientX: 700, clientY: 700 })
      expect(screen.queryByRole('group', { name: /selected/ })).not.toBeInTheDocument()
      boxAround(t)
      expect(screen.getByRole('group', { name: /selected/ })).toBeInTheDocument()
      t.usePen(pen)
      expect(screen.queryByRole('group', { name: /selected/ })).not.toBeInTheDocument()
    })

    it('dragging the selection moves the stroke as one undoable step', () => {
      const t = withStroke()
      boxAround(t)
      const before = t.commits.at(-1)!.strokes[0]!.pts.slice(0, 2)
      const body = screen.getByRole('group', { name: /selected/ })
      fireEvent.pointerDown(body, { pointerId: 3, pointerType: 'mouse', clientX: 150, clientY: 150, button: 0 })
      fireEvent.pointerMove(body, { pointerId: 3, pointerType: 'mouse', clientX: 200, clientY: 180 })
      expect(t.commits).toHaveLength(1) // nothing committed until the pen lifts
      fireEvent.pointerUp(body, { pointerId: 3, pointerType: 'mouse', clientX: 250, clientY: 200 })
      expect(t.commits).toHaveLength(2)
      const after = t.commits.at(-1)!.strokes[0]!.pts
      expect(after[0]! - before[0]!).toBeCloseTo(100, 0)
      expect(after[1]! - before[1]!).toBeCloseTo(50, 0)
      t.controls.current!.undo()
      expect(t.commits.at(-1)!.strokes[0]!.pts.slice(0, 2)).toEqual(before)
    })

    it('resizing about the top-left corner and rotating both commit one step', () => {
      const t = withStroke()
      boxAround(t)
      const grow = screen.getByRole('button', { name: 'Resize selection' })
      fireEvent.pointerDown(grow, { pointerId: 4, pointerType: 'mouse', clientX: 300, clientY: 200, button: 0 })
      fireEvent.pointerMove(grow, { pointerId: 4, pointerType: 'mouse', clientX: 500, clientY: 300 })
      fireEvent.pointerUp(grow, { pointerId: 4, pointerType: 'mouse', clientX: 500, clientY: 300 })
      expect(t.commits).toHaveLength(2)
      expect(t.commits[1]!.strokes[0]!.size).toBeGreaterThan(3)
      const turn = screen.getByRole('button', { name: 'Rotate selection' })
      fireEvent.pointerDown(turn, { pointerId: 5, pointerType: 'mouse', clientX: 300, clientY: 80, button: 0 })
      fireEvent.pointerMove(turn, { pointerId: 5, pointerType: 'mouse', clientX: 600, clientY: 200 })
      fireEvent.pointerUp(turn, { pointerId: 5, pointerType: 'mouse', clientX: 600, clientY: 200 })
      expect(t.commits).toHaveLength(3)
    })

    it('a drag that does not move commits nothing', () => {
      const t = withStroke()
      boxAround(t)
      const body = screen.getByRole('group', { name: /selected/ })
      fireEvent.pointerDown(body, { pointerId: 3, pointerType: 'mouse', clientX: 150, clientY: 150, button: 0 })
      fireEvent.pointerUp(body, { pointerId: 3, pointerType: 'mouse', clientX: 150, clientY: 150 })
      expect(t.commits).toHaveLength(1)
    })

    it('a tap takes the stroke under it, and a tap beside lets go', () => {
      const t = withStroke()
      stroke(t.canvas(), [200, 150], [200, 150])
      expect(screen.getByRole('group', { name: /1 stroke selected/ })).toBeInTheDocument()
      stroke(t.canvas(), [700, 900], [700, 900])
      expect(screen.queryByRole('group', { name: /selected/ })).not.toBeInTheDocument()
    })

    it('copies and recolors what is chosen', () => {
      const t = withStroke()
      boxAround(t)
      t.controls.current!.recolorSelection('#dc2626')
      t.rerender()
      act(() => t.controls.current!.duplicateSelection())
      t.rerender()
      expect(t.commits.at(-1)!.strokes.map((s) => s.color)).toEqual(['#dc2626', '#dc2626'])
      expect(screen.getByRole('group', { name: /1 stroke selected/ })).toBeInTheDocument()
    })

        it('delete removes the selection as one undo step, and it can be undone', () => {
      const t = withStroke()
      boxAround(t)
      t.controls.current!.deleteSelection()
      expect(t.commits.at(-1)!.strokes).toHaveLength(0)
      t.controls.current!.undo()
      expect(t.commits.at(-1)!.strokes).toHaveLength(1)
    })

    it('a stroke dropped far off the page is brought back so it can still be grabbed', () => {
      const t = withStroke()
      boxAround(t)
      const body = screen.getByRole('group', { name: /selected/ })
      fireEvent.pointerDown(body, { pointerId: 3, pointerType: 'mouse', clientX: 150, clientY: 150, button: 0 })
      fireEvent.pointerMove(body, { pointerId: 3, pointerType: 'mouse', clientX: 150, clientY: 5000 })
      fireEvent.pointerUp(body, { pointerId: 3, pointerType: 'mouse', clientX: 150, clientY: 5000 })
      const y = t.commits.at(-1)!.strokes[0]!.pts[1]!
      expect(y).toBeLessThanOrEqual(1060 + 60)
    })
  })

  describe('text and pictures', () => {
    const objectsPen: Pen = { ...pen, tool: 'objects' }
    const HASH = 'c'.repeat(64)

    it('adds a text box, which can be typed in, and the typing is one undo step', () => {
      const t = setup(objectsPen)
      expect(t.controls.current!.addText()).toBe(true)
      t.rerender()
      expect(t.commits).toHaveLength(1)
      const box = screen.getByRole('textbox', { name: 'Text box' })
      fireEvent.change(box, { target: { value: 'Mitochondria' } })
      fireEvent.blur(box)
      expect(t.commits).toHaveLength(2)
      expect(t.commits[1]!.objects![0]).toMatchObject({ kind: 'text', text: 'Mitochondria' })
      t.controls.current!.undo()
      expect((t.commits.at(-1)!.objects![0] as { text: string }).text).toBe('')
    })

    it('blurring a box whose text did not change commits nothing', () => {
      const t = setup(objectsPen)
      t.controls.current!.addText()
      t.rerender()
      fireEvent.blur(screen.getByRole('textbox', { name: 'Text box' }))
      expect(t.commits).toHaveLength(1)
    })

    it('adds a picture scaled to fit, with its alt text, and refuses past the page limit', () => {
      const t = setup(objectsPen)
      expect(t.controls.current!.addImage({ asset: HASH, width: 4000, height: 2000, alt: 'Cell diagram' })).toBe(true)
      t.rerender()
      const img = t.commits[0]!.objects![0]!
      expect(img).toMatchObject({ kind: 'image', asset: HASH, alt: 'Cell diagram' })
      expect(img.w).toBeLessThanOrEqual(820 * 0.6)
      expect(img.w / (img as { h: number }).h).toBeCloseTo(2, 1)
      const full = { ...newPage('p1'), objects: Array.from({ length: 200 }, (_, i) => ({ kind: 'text' as const, id: `t${i}`, x: 1, y: 1, w: 50, size: 12, color: '#000000', text: '' })) }
      const f = setup(objectsPen, full)
      expect(f.controls.current!.addText()).toBe(false)
      expect(f.controls.current!.addImage({ asset: HASH, width: 10, height: 10, alt: '' })).toBe(false)
    })

    it('dragging an object by its handle moves it as one step; the toolbar delete removes the selected one', () => {
      const t = setup(objectsPen)
      t.controls.current!.addText()
      t.rerender()
      const start = t.commits[0]!.objects![0]!
      const handle = document.querySelector('[title="Drag to move"]')!
      fireEvent.pointerDown(handle, { pointerId: 2, pointerType: 'mouse', clientX: 100, clientY: 100, button: 0 })
      fireEvent.pointerMove(handle, { pointerId: 2, pointerType: 'mouse', clientX: 160, clientY: 140 })
      fireEvent.pointerUp(handle, { pointerId: 2, pointerType: 'mouse', clientX: 160, clientY: 140 })
      expect(t.commits).toHaveLength(2)
      const moved = t.commits[1]!.objects![0]!
      expect(moved.x - start.x).toBeCloseTo(60, 0)
      expect(moved.y - start.y).toBeCloseTo(40, 0)
      t.controls.current!.deleteSelection()
      expect(t.commits.at(-1)!.objects).toEqual([])
      t.controls.current!.undo()
      expect(t.commits.at(-1)!.objects).toHaveLength(1)
    })

    it('shows objects under the ink when the tool is not on, and leaves drawing alone', () => {
      const withText = { ...newPage('p1'), objects: [{ kind: 'text' as const, id: 't', x: 5, y: 5, w: 100, size: 20, color: '#000000', text: 'Notes here' }] }
      const t = setup(pen, withText)
      expect(screen.getByText('Notes here')).toBeInTheDocument()
      expect(screen.queryByRole('textbox', { name: 'Text box' })).not.toBeInTheDocument()
      stroke(t.canvas(), [10, 10], [100, 100])
      expect(t.commits[0]!.strokes).toHaveLength(1)
      expect(t.commits[0]!.objects).toHaveLength(1)
    })

    it('ignores drawing while the text and pictures tool is on', () => {
      const t = setup(objectsPen)
      stroke(t.canvas(), [10, 10], [100, 100])
      expect(t.commits).toHaveLength(0)
    })
  })
})
