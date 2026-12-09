import { fireEvent, render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { History, newPage, type Page } from './ink'
import { InkSurface, type InkControls, type Pen } from './InkSurface'

const pen: Pen = { tool: 'pen', color: '#2563eb', size: 3, stylusOnly: false }

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 820, height: 1060, right: 820, bottom: 1060, x: 0, y: 0, toJSON() {} })
})

function setup(initial: Pen = pen, start: Page = newPage('p1')) {
  let p = initial
  const commits: Page[] = []
  const history = new History()
  const controls = createRef<InkControls>()
  let current = start
  const ui = () => <InkSurface page={current} history={history} pen={p} controls={controls} onCommit={(n) => { commits.push(n); current = n }} />
  const view = render(ui())
  const canvas = () => screen.getByRole('img')
  const rerender = () => view.rerender(ui())
  const usePen = (next: Pen) => {
    p = next
    rerender()
  }
  return { commits, history, controls, canvas, rerender, usePen }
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
})
