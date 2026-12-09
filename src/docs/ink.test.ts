import { describe, expect, it } from 'vitest'
import { History, bytesPerPoint, decodePage, encodePage, newPage, segmentDistance, simplify, strokesHit, type Stroke } from './ink'

const stroke = (id: string, pts: number[], tool: Stroke['tool'] = 'pen'): Stroke => ({ id, tool, color: '#000', size: 3, pts })
const line = (id: string, y: number) => stroke(id, [0, y, 0.5, 50, y, 0.5, 100, y, 0.5])

describe('notebook model', () => {
  it('undoes and redoes adding strokes in order', () => {
    const page = newPage('p')
    const h = new History()
    h.add(page, line('a', 10))
    h.add(page, line('b', 20))
    expect(page.strokes.map((s) => s.id)).toEqual(['a', 'b'])
    expect(h.undo(page)).toBe(true)
    expect(page.strokes.map((s) => s.id)).toEqual(['a'])
    expect(h.redo(page)).toBe(true)
    expect(page.strokes.map((s) => s.id)).toEqual(['a', 'b'])
    // A new edit clears what could be redone.
    h.undo(page)
    h.add(page, line('c', 30))
    expect(h.canRedo).toBe(false)
  })

  it('erases a whole drag as one undo step and restores the strokes where they were', () => {
    const page = newPage('p')
    const h = new History()
    for (const [id, y] of [['a', 10], ['b', 20], ['c', 30]] as const) h.add(page, line(id, y))
    expect(h.erase(page, new Set(['a', 'c']))).toBe(2)
    expect(page.strokes.map((s) => s.id)).toEqual(['b'])
    h.undo(page)
    expect(page.strokes.map((s) => s.id)).toEqual(['a', 'b', 'c'])
    h.redo(page)
    expect(page.strokes.map((s) => s.id)).toEqual(['b'])
  })

  it('does nothing when the eraser touches nothing', () => {
    const page = newPage('p')
    const h = new History()
    h.add(page, line('a', 10))
    const before = page.rev
    expect(h.erase(page, new Set(['zzz']))).toBe(0)
    expect(page.rev).toBe(before)
  })

  it('finds strokes under the eraser, including single dots', () => {
    const strokes = [line('a', 10), line('b', 200), stroke('dot', [300, 300, 0.5])]
    expect([...strokesHit(strokes, 40, 14, 6)]).toEqual(['a'])
    expect([...strokesHit(strokes, 300, 305, 6)]).toEqual(['dot'])
    expect(strokesHit(strokes, 500, 500, 6).size).toBe(0)
    expect(segmentDistance(5, 5, 0, 0, 10, 0)).toBe(5)
  })

  it('drops points that do not change the line, and keeps the ends and the corners', () => {
    const pts: number[] = []
    for (let x = 0; x <= 100; x += 1) pts.push(x, 0, 0.5)
    pts.push(100, 50, 0.5)
    const out = simplify(pts, 0.5)
    expect(out.length / 3).toBe(3)
    expect(out.slice(0, 2)).toEqual([0, 0])
    expect(out.slice(-3, -1)).toEqual([100, 50])
  })

  it('encodes with a schema version, quantises, and refuses an unknown version', () => {
    const page = newPage('p', 'grid')
    new History().add(page, stroke('a', [0.123456, 1.987654, 0.456789, 5, 5, 0.5]))
    const enc = encodePage(page)
    expect(enc.schema).toBe(1)
    expect(enc.strokes[0]!.pts.slice(0, 3)).toEqual([0.1, 2, 0.46])
    expect(decodePage(enc).template).toBe('grid')
    expect(() => decodePage({ ...enc, schema: 2 as never })).toThrow(/Unsupported/)
    expect(bytesPerPoint(page)).toBeGreaterThan(0)
  })

  it('keeps paper separate from ink', () => {
    const page = newPage('p', 'dotted')
    new History().add(page, line('a', 10))
    const enc = encodePage(page)
    expect(Object.keys(enc.strokes[0]!)).toEqual(['id', 'tool', 'color', 'size', 'pts'])
    expect(enc.template).toBe('dotted')
  })
})
