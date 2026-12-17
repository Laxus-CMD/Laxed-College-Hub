import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { contrast } from '@/lib/color'
import { COURSE_COLORS } from '@/lib/courseColors'
import { taskLook } from '@/features/calendar/eventStyle'
import type { Task } from '@/types'
import { THEMES, themeId, type Mode, type ThemeId } from '@/lib/themes'
import { THEME_STORAGE_KEY, useThemeStore } from '@/store/useThemeStore'

const IDS = THEMES.flatMap((t) => (['light', 'dark'] as Mode[]).map((m) => themeId(t.id, m)))
const TOKENS = [
  'bg-page', 'bg-sidebar', 'bg-surface', 'bg-raised', 'bg-reading', 'bg-subtle', 'bg-selected', 'bg-thumb', 'border-default', 'text-primary', 'text-secondary', 'text-muted',
  'accent-primary', 'accent-hover', 'accent-contrast', 'accent-text',
]

const css = readFileSync('public/themes.css', 'utf8')
function palette(id: ThemeId): Record<string, string> {
  const block = css.split(`[data-theme='${id}'] {`)[1]?.split('}')[0] ?? ''
  return Object.fromEntries([...block.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [m[1]!, m[2]!]))
}

const blend = (a: string, b: string, part: number) =>
  '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * part + parseInt(b.slice(i, i + 2), 16) * (1 - part)).toString(16).padStart(2, '0')).join('')

describe('theme palettes', () => {
  it.each(IDS)('%s has every color', (id) => {
    expect(Object.keys(palette(id)).sort()).toEqual([...TOKENS].sort())
  })

  it.each(IDS)('%s is readable', (id) => {
    const p = palette(id)
    for (const bg of TOKENS.filter((t) => t.startsWith('bg-') && t !== 'bg-thumb')) {
      for (const text of ['text-primary', 'text-secondary', 'text-muted', 'accent-text']) {
        expect(contrast(p[text]!, p[bg]!), `${text} on ${bg}`).toBeGreaterThanOrEqual(4.5)
      }
      const status = css.split(id.endsWith('dark') ? 'color-scheme: dark;' : 'color-scheme: light;')[1]!.split('}')[0]!
      for (const [, name, hex] of status.matchAll(/--(status-[a-z]+): (#[0-9a-f]{6});/g)) {
        expect(contrast(hex!, p[bg]!), `${name} on ${bg}`).toBeGreaterThanOrEqual(4.5)
      }
    }
    expect(contrast(blend(p['text-primary']!, p['bg-thumb']!, 0.8), p['bg-thumb']!), 'a count on a tab').toBeGreaterThanOrEqual(4.5)
    for (const button of ['accent-primary', 'accent-hover']) {
      expect(contrast(p['accent-contrast']!, p[button]!), `text on ${button}`).toBeGreaterThanOrEqual(4.5)
    }
  })
})

/** A color in OKLab: lightness, then green to red, then blue to yellow. */
function oklab(hex: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}
const apart = (a: string, b: string) => {
  const [x, y] = [oklab(a), oklab(b)]
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])
}
/** The same color, between two lightnesses: what "oklch(from color min(l, most) c h)" and "max(l, least)" do. */
function within(hex: string, least: number, limit: number): string {
  const [l, a, b] = oklab(hex)
  const most = Math.min(limit, Math.max(least, l))
  if (most === l) return hex
  const [x, y, z] = [most + 0.3963377774 * a + 0.2158037573 * b, most - 0.1055613458 * a - 0.0638541728 * b, most - 0.0894841775 * a - 1.291485548 * b].map((v) => v ** 3) as [number, number, number]
  const rgb = [4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z, -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z, -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z]
  return '#' + rgb.map((v) => Math.min(1, Math.max(0, v))).map((v) => Math.round((v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055) * 255).toString(16).padStart(2, '0')).join('')
}
const colorful = (hex: string) => Math.hypot(oklab(hex)[1], oklab(hex)[2])

describe('classes on the calendar', () => {
  const styles = readFileSync('src/index.css', 'utf8').replaceAll('\r\n', '\n')
  const deep = (rule: string) => Number(styles.split(`\n${rule} {`)[1]!.match(/--deep: (\d+)%/)![1]) / 100
  const mix = blend

  it('wear the color that is kept readable, not the raw one', () => {
    const background = (rule: string) => styles.split(`\n${rule} {`)[1]!.split('}')[0]!.match(/background: (.*);/)![1]
    expect(background('.evt')).toBe('color-mix(in srgb, var(--block) var(--deep), var(--color-surface))')
    expect(background('.evt-chip')).toBe('color-mix(in srgb, var(--block) var(--deep, 22%), var(--color-surface))')
    expect(styles).toContain('.evt:not([data-live]):hover {')
    expect(styles).toContain('.evt:not([data-past], [data-live]) .evt-sub {')
    const exam = taskLook({ kind: 'assignment', category: 'exam', done: false } as Task, '#ffffff')
    expect(exam.className).toContain('evt-chip')
    expect(exam.style).toEqual({ '--c': '#ffffff', '--deep': '28%' })
  })

  const most = Number(styles.match(/\.evt-chip\),\n  \[data-wear='dark'\] \{\n    --block: oklch\(from var\(--c\) min\(l, ([\d.]+)\)/)![1])
  const least = Number(styles.match(/\.evt-chip,\n  \[data-wear='light'\] \{\n    --block: oklch\(from var\(--c\) max\(l, ([\d.]+)\)/)![1])

  it.each(IDS)('are in color and readable in %s, whatever the course’s color', (id) => {
    const p = palette(id)
    const own = id.endsWith('-dark') ? "[data-theme$='-dark'] .evt" : '.evt'
    for (const { name, value: full } of [...COURSE_COLORS, { name: 'white', value: '#ffffff' }, { name: 'yellow', value: '#ffff00' }, { name: 'black', value: '#000000' }, { name: 'blue', value: '#0000ff' }, { name: 'green', value: '#00ff00' }]) {
      const value = id.endsWith('-dark') ? within(full, 0, most) : within(full, least, 1)
      const block = mix(value, p['bg-surface']!, deep(own))
      if (COURSE_COLORS.some((c) => c.name === name)) expect(apart(block, p['bg-surface']!), `${name} stands out`).toBeGreaterThan(0.06)
      // Task chips and month lines, with the time in ink at 80%.
      for (const part of [0.18, 0.22, 0.28]) {
        const bg = mix(value, p['bg-surface']!, part)
        expect(contrast(mix(p['text-primary']!, bg, 0.8), bg), `${name}, chip ${part}`).toBeGreaterThanOrEqual(4.5)
      }
      // The class going on now keeps its depth under the pointer, and its time at full strength. Others deepen by 6%.
      for (const [rule, more, strength] of [[own, 0, 0.9], [own, 0.06, 0.9], [`${own}[data-live]`, 0, 1]] as const) {
        const bg = mix(value, p['bg-surface']!, deep(rule) + more)
        const text = mix(mix(full, p['text-primary']!, 0.1), bg, strength)
        expect(contrast(text, bg), `${name}, ${rule} +${more}`).toBeGreaterThanOrEqual(4.5)
      }
      const past = mix(p['text-primary']!, p['bg-surface']!, 0.78)
      expect(contrast(past, mix(value, p['bg-surface']!, deep(`${own}[data-past]`))), `${name}, over`).toBeGreaterThanOrEqual(4.5)
    }
  })
})

describe('dark themes', () => {
  const dark = IDS.filter((id) => id.endsWith('-dark'))

  it('can be told apart without their accent', () => {
    for (const [i, a] of dark.entries()) {
      for (const b of dark.slice(i + 1)) {
        expect(apart(palette(a)['bg-sidebar']!, palette(b)['bg-sidebar']!), `sidebars of ${a} and ${b}`).toBeGreaterThan(0.03)
        expect(apart(palette(a)['bg-selected']!, palette(b)['bg-selected']!), `selected rows of ${a} and ${b}`).toBeGreaterThan(0.035)
      }
    }
  })

  it.each(dark)('%s steps up from page to card to popover, with the quietest color under long text', (id) => {
    const p = palette(id)
    const light = (t: string) => oklab(p[t]!)[0]
    expect(light('bg-surface')).toBeGreaterThan(light('bg-page') + 0.03)
    expect(light('bg-raised')).toBeGreaterThan(light('bg-surface') + 0.03)
    if (id === 'monochrome-dark') {
      for (const t of TOKENS) expect(colorful(p[t]!), t).toBeLessThan(0.01)
      return
    }
    expect(colorful(p['bg-sidebar']!)).toBeGreaterThan(colorful(p['bg-surface']!))
    expect(colorful(p['bg-reading']!)).toBeLessThan(colorful(p['bg-page']!) * 0.6)
  })
})

/** Runs a page's own inline script, as the browser does before the first paint. */
function firstPaint(page: string): string | undefined {
  const code = /<script>([\s\S]*?)<\/script>/.exec(readFileSync(page, 'utf8'))?.[1] ?? ''
  delete document.documentElement.dataset.theme
  document.head.innerHTML = '<meta name="theme-color" content="">'
  new Function(code)()
  return document.documentElement.dataset.theme
}
const save = (state: unknown) => localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify({ state, version: 1 }))
const systemDark = (matches: boolean) =>
  vi.stubGlobal('matchMedia', () => ({ matches, addEventListener() {}, removeEventListener() {} }))

describe.each(['index.html', 'public/privacy.html', 'public/terms.html'])('before the first paint of %s', (page) => {
  beforeEach(() => localStorage.clear())
  afterEach(() => vi.unstubAllGlobals())

  it.each(IDS)('shows a saved %s', (id) => {
    const [family, theme] = id.split('-')
    save({ family, theme })
    expect(firstPaint(page)).toBe(id)
    if (page === 'index.html') {
      expect(document.querySelector('meta')?.getAttribute('content')).toBe(palette(id)['bg-page'])
    }
  })

  it('starts with Ceremonial Matcha, even on a dark device', () => {
    systemDark(true)
    expect(firstPaint(page)).toBe('matcha-light')
  })

  it('follows the device only when asked to', () => {
    systemDark(true)
    save({ family: 'navy', theme: 'system' })
    expect(firstPaint(page)).toBe('navy-dark')
    systemDark(false)
    expect(firstPaint(page)).toBe('navy-light')
  })

  it.each([
    ['a choice from before there were themes', { theme: 'dark' }, 'matcha-dark'],
    ['unknown values', { family: 'x" y', theme: 'neon' }, 'matcha-light'],
    ['nothing useful', null, 'matcha-light'],
  ])('copes with %s, the same way as the app', async (_what, state, id) => {
    save(state)
    expect(firstPaint(page)).toBe(id)
    await useThemeStore.persist.rehydrate()
    const s = useThemeStore.getState()
    expect(`${s.family}-${s.theme}`).toBe(id)
  })

  it('copes with broken storage', () => {
    localStorage.setItem(THEME_STORAGE_KEY, '{oops')
    expect(firstPaint(page)).toBe('matcha-light')
  })
})
