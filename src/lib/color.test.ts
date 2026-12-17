import { describe, expect, it } from 'vitest'
import { contrast, hexToHsv, hsvToHex, parseHex } from './color'
import { AUTO_COLORS, COURSE_COLORS, nextCourseColor, suggestedColors } from './courseColors'

describe('colors', () => {
  it.each([['#A66F7D', '#a66f7d'], [' a66f7d ', '#a66f7d'], ['#abc', '#aabbcc'], ['#abcd', null], ['teal', null], ['', null], ['#a66f7d80', null]])('reads %j', (text, hex) => {
    expect(parseHex(text)).toBe(hex)
  })

  it('comes back as the same hex from the spectrum', () => {
    for (const hex of ['#000000', '#ffffff', '#808080', '#ff0000', '#00ff00', '#0000ff', '#f0dde0', '#010203', ...COURSE_COLORS.map((c) => c.value)]) {
      expect(hsvToHex(hexToHsv(hex)!)).toBe(hex)
    }
    expect(hsvToHex({ h: 360, s: 1, v: 1 })).toBe('#ff0000')
  })
})

describe('course colors', () => {
  it('are all different, and all offered to new courses', () => {
    expect(new Set(COURSE_COLORS.map((c) => c.value)).size).toBe(24)
    expect(new Set(COURSE_COLORS.map((c) => c.name)).size).toBe(24)
    expect([...AUTO_COLORS].sort()).toEqual(COURSE_COLORS.map((c) => c.value).sort())
  })

  it('that new courses get first show on light and on dark', () => {
    for (const c of AUTO_COLORS.slice(0, 12)) for (const bg of ['#ffffff', '#1f1f22']) expect(contrast(c, bg), `${c} on ${bg}`).toBeGreaterThanOrEqual(3)
  })

  it('are offered six at a time, its own first and others’ last', () => {
    const few = suggestedColors('#8BD19A', AUTO_COLORS.slice(0, 2))
    expect(few).toEqual(['#8bd19a', ...AUTO_COLORS.slice(2, 7)])
    expect(suggestedColors('#123456', [])).toEqual(AUTO_COLORS.slice(0, 6))
    expect(new Set(suggestedColors(AUTO_COLORS[0]!, [...AUTO_COLORS])).size).toBe(6)
  })

  it('go to new courses without repeating until they run out', () => {
    const used: string[] = []
    for (let i = 0; i < 24; i++) used.push(nextCourseColor(used).toUpperCase())
    expect(new Set(used).size).toBe(24)
    expect(nextCourseColor(used)).toBe(AUTO_COLORS[0])
    // One that was let go is free again.
    expect(nextCourseColor(used.slice(0, 3).filter((_, i) => i !== 1))).toBe(AUTO_COLORS[1])
  })
})
