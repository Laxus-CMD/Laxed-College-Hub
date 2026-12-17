import { describe, expect, it } from 'vitest'
import { History, decodePage, encodePage, newPage } from './ink'
import { MAX_OBJECTS, MAX_TEXT, assetsOf, cleanObject, cleanObjects, fitImage, keepOnPage, type ImageObject, type TextObject } from './objects'

const HASH = 'a'.repeat(64)
const text = (id = 't1', extra: Partial<TextObject> = {}): TextObject => ({ kind: 'text', id, x: 10, y: 20, w: 200, size: 18, color: '#1f2937', text: 'Hello', ...extra })
const image = (id = 'i1', extra: Partial<ImageObject> = {}): ImageObject => ({ kind: 'image', id, x: 0, y: 0, w: 100, h: 80, asset: HASH, alt: '', ...extra })

describe('cleanObject', () => {
  it('accepts good objects and returns only the known fields', () => {
    expect(cleanObject(text())).toEqual(text())
    expect(cleanObject({ ...image(), evil: '<script>' })).toEqual(image())
  })

  it.each([
    ['null', null],
    ['a string', 'x'],
    ['unknown kind', { ...text(), kind: 'video' }],
    ['no id', { ...text(), id: '' }],
    ['NaN position', { ...text(), x: NaN }],
    ['huge position', { ...text(), y: 1e9 }],
    ['tiny width', { ...text(), w: 1 }],
    ['text too long', { ...text(), text: 'x'.repeat(MAX_TEXT + 1) }],
    ['font too big', { ...text(), size: 500 }],
    ['css in colour', { ...text(), color: 'red; background:url(x)' }],
    ['non-hex asset', { ...image(), asset: '../../etc/passwd' }],
    ['short asset', { ...image(), asset: 'abc' }],
    ['image without height', { ...image(), h: undefined }],
    ['alt too long', { ...image(), alt: 'x'.repeat(501) }],
  ])('refuses %s', (_n, raw) => expect(cleanObject(raw)).toBeNull())
})

describe('cleanObjects', () => {
  it('drops bad entries and repeated ids, keeps order, and caps the count', () => {
    expect(cleanObjects([text('a'), { nope: 1 }, text('a', { text: 'dup' }), image('b')]).map((o) => o.id)).toEqual(['a', 'b'])
    expect(cleanObjects('x')).toEqual([])
    const many = Array.from({ length: MAX_OBJECTS + 50 }, (_, i) => text(`t${i}`))
    expect(cleanObjects(many)).toHaveLength(MAX_OBJECTS)
  })

  it('lists each picture asset once', () => {
    expect(assetsOf([text(), image('a'), image('b'), image('c', { asset: 'b'.repeat(64) })])).toEqual([HASH, 'b'.repeat(64)])
    expect(assetsOf(undefined)).toEqual([])
  })
})

describe('fitImage', () => {
  it('shrinks to fit, keeps the ratio, and never enlarges', () => {
    expect(fitImage(2000, 1000, 400, 400)).toEqual({ w: 400, h: 200 })
    expect(fitImage(100, 50, 400, 400)).toEqual({ w: 100, h: 50 })
    expect(fitImage(0, 0, 400, 400)).toEqual({ w: 24, h: 24 })
  })
})

describe('objects in a page', () => {
  it('survive encoding, and bad stored objects are dropped on load', () => {
    const page = { ...newPage('p'), objects: [text(), image()] }
    expect(decodePage(encodePage(page)).objects).toEqual([text(), image()])
    expect(encodePage(newPage('p'))).not.toHaveProperty('objects')
    const stored = { ...encodePage(page), objects: [text(), { kind: 'text', id: 'bad' }] as never }
    expect(decodePage(stored).objects).toEqual([text()])
  })

  it('add, update and remove are each one undo step, in order', () => {
    const page = newPage('p')
    const h = new History()
    h.addObject(page, text('a'))
    h.addObject(page, text('b'))
    expect(h.updateObject(page, text('a', { text: 'Changed' }))).toBe(true)
    expect(h.updateObject(page, text('a', { text: 'Changed' }))).toBe(false) // nothing changed: no step
    expect(h.removeObject(page, 'a')).toBe(true)
    expect(h.removeObject(page, 'zzz')).toBe(false)
    expect(page.objects!.map((o) => o.id)).toEqual(['b'])
    h.undo(page)
    expect(page.objects!.map((o) => o.id)).toEqual(['a', 'b'])
    expect((page.objects![0] as TextObject).text).toBe('Changed')
    h.undo(page)
    expect((page.objects![0] as TextObject).text).toBe('Hello')
    h.undo(page)
    h.undo(page)
    expect(page.objects).toEqual([])
    h.redo(page)
    h.redo(page)
    h.redo(page)
    h.redo(page)
    expect(page.objects!.map((o) => o.id)).toEqual(['b'])
  })

  it('does not disturb strokes', () => {
    const page = newPage('p')
    const h = new History()
    h.add(page, { id: 's', tool: 'pen', color: '#000', size: 2, pts: [0, 0, 1, 5, 5, 1] })
    h.addObject(page, text())
    h.undo(page)
    expect(page.strokes).toHaveLength(1)
    h.undo(page)
    expect(page.strokes).toHaveLength(0)
  })
})

describe('keepOnPage', () => {
  it('leaves an object whose centre is on the page', () => {
    expect(keepOnPage(text(), 820, 1060)).toEqual(text())
  })
  it('brings back an object dropped off an edge', () => {
    const gone = keepOnPage(text('t', { x: -900, y: 5000 }), 820, 1060)
    expect(gone.x + gone.w / 2).toBeGreaterThanOrEqual(0)
    expect(gone.y).toBeLessThanOrEqual(1060)
  })
})
