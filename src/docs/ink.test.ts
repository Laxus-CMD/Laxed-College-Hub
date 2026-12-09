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

import { boundsOf, compose, keepCentreOn, move, polygonContains, rotateAbout, scaleAbout, strokesInPolygon, transformStroke, type Affine } from './ink'

const mk = (id: string, pts: number[], size = 2): Stroke => ({ id, tool: 'pen', color: '#000', size, pts })
const near = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 6))

describe('selection and transforms', () => {
  it('moves, scales and rotates points; pressure and id stay', () => {
    const s = mk('a', [10, 20, 0.7, 30, 20, 0.9])
    near(transformStroke(s, move(5, -5)).pts, [15, 15, 0.7, 35, 15, 0.9])
    near(transformStroke(s, scaleAbout(2, 10, 20)).pts, [10, 20, 0.7, 50, 20, 0.9])
    near(transformStroke(s, rotateAbout(Math.PI / 2, 10, 20)).pts, [10, 20, 0.7, 10, 40, 0.9])
    expect(transformStroke(s, move(1, 1)).id).toBe('a')
    expect(transformStroke(s, scaleAbout(3, 0, 0)).size).toBeCloseTo(6)
  })

  it('composes in order: first the left transform, then the right', () => {
    const m: Affine = compose(move(10, 0), scaleAbout(2, 0, 0))
    near(transformStroke(mk('a', [1, 1, 0.5]), m).pts, [22, 2, 0.5])
  })

  it('keeps pen size inside sane limits', () => {
    expect(transformStroke(mk('a', [0, 0, 1], 2), scaleAbout(0.0001, 0, 0)).size).toBe(0.5)
    expect(transformStroke(mk('a', [0, 0, 1], 100), scaleAbout(100, 0, 0)).size).toBe(200)
  })

  it('tests a point against a polygon', () => {
    const sq = [0, 0, 10, 0, 10, 10, 0, 10]
    expect(polygonContains(sq, 5, 5)).toBe(true)
    expect(polygonContains(sq, 15, 5)).toBe(false)
    expect(polygonContains(sq, -1, 5)).toBe(false)
  })

  it('selects strokes mostly inside the lasso, ignores a lasso that is not a shape', () => {
    const inside = mk('in', [1, 1, 1, 2, 2, 1, 3, 3, 1])
    const out = mk('out', [50, 50, 1, 60, 60, 1])
    const half = mk('half', [5, 5, 1, 6, 6, 1, 50, 50, 1, 60, 60, 1])
    const sq = [0, 0, 10, 0, 10, 10, 0, 10]
    expect([...strokesInPolygon([inside, out, half], sq)]).toEqual(['in', 'half'])
    expect([...strokesInPolygon([inside], sq, 0.9)]).toEqual(['in'])
    expect(strokesInPolygon([inside], [0, 0, 10, 10]).size).toBe(0)
  })

  it('bounds include thickness; nothing has no bounds', () => {
    expect(boundsOf([])).toBeNull()
    expect(boundsOf([mk('a', [10, 10, 1, 30, 20, 1], 4)])).toEqual({ x: 8, y: 8, w: 24, h: 14 })
  })

  it('transform is one undo step and redo brings it back; other strokes are untouched', () => {
    const page = newPage('p')
    const h = new History()
    h.add(page, mk('a', [0, 0, 1, 10, 0, 1]))
    h.add(page, mk('b', [0, 50, 1, 10, 50, 1]))
    expect(h.transform(page, new Set(['a']), move(100, 0))).toBe(1)
    expect(page.strokes[0]!.pts[0]).toBe(100)
    expect(page.strokes[1]!.pts[0]).toBe(0)
    h.undo(page)
    expect(page.strokes[0]!.pts[0]).toBe(0)
    h.redo(page)
    expect(page.strokes[0]!.pts[0]).toBe(100)
    expect(h.transform(page, new Set(['nope']), move(1, 1))).toBe(0)
  })

  it('undo goes back through add, transform and erase in order', () => {
    const page = newPage('p')
    const h = new History()
    h.add(page, mk('a', [0, 0, 1, 10, 0, 1]))
    h.transform(page, new Set(['a']), move(5, 5))
    h.erase(page, new Set(['a']))
    expect(page.strokes).toHaveLength(0)
    h.undo(page)
    expect(page.strokes[0]!.pts[0]).toBe(5)
    h.undo(page)
    expect(page.strokes[0]!.pts[0]).toBe(0)
    h.undo(page)
    expect(page.strokes).toHaveLength(0)
  })
})

describe('keepCentreOn', () => {
  it('leaves a box whose centre is on the page', () => {
    expect(keepCentreOn({ x: -50, y: 10, w: 100, h: 20 }, 820, 1060)).toEqual([1, 0, 0, 1, 0, 0])
  })
  it('pulls a box lost off an edge back so its centre is on the page', () => {
    expect(keepCentreOn({ x: -200, y: 10, w: 100, h: 20 }, 820, 1060)).toEqual([1, 0, 0, 1, 150, 0])
    expect(keepCentreOn({ x: 900, y: 1200, w: 100, h: 100 }, 820, 1060)).toEqual([1, 0, 0, 1, -130, -190])
  })
})

import { pageSize, SPACINGS } from './ink'

describe('paper settings', () => {
  it('encodes a plain page exactly as before, and only writes paper settings that differ', () => {
    const plain = encodePage(newPage('p'))
    expect(plain).not.toHaveProperty('spacing')
    expect(plain).not.toHaveProperty('landscape')
    const custom = encodePage({ ...newPage('p'), spacing: 'wide', landscape: true })
    expect(custom).toMatchObject({ spacing: 'wide', landscape: true })
  })

  it('round trips spacing and orientation, and ignores values it does not know', () => {
    const back = decodePage(encodePage({ ...newPage('p'), spacing: 'compact', landscape: true }))
    expect(back).toMatchObject({ spacing: 'compact', landscape: true })
    const odd = decodePage({ ...encodePage(newPage('p')), spacing: 'huge' as never, landscape: 'yes' as never })
    expect(odd.spacing).toBeUndefined()
    expect(odd.landscape).toBeUndefined()
    expect(SPACINGS).toEqual(['compact', 'normal', 'wide'])
  })

  it('swaps the page size for landscape', () => {
    expect(pageSize({})).toEqual({ w: 820, h: 1060 })
    expect(pageSize({ landscape: true })).toEqual({ w: 1060, h: 820 })
  })

  it('keeps ink independent of the paper', () => {
    const p = { ...newPage('p'), strokes: [stroke('a', [10, 10, 1, 20, 20, 1])] }
    const a = encodePage(p).strokes
    const b = encodePage({ ...p, template: 'grid', spacing: 'wide' }).strokes
    expect(b).toEqual(a)
  })
})
