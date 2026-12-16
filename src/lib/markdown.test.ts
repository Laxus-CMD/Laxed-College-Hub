import { describe, expect, it } from 'vitest'
import { parseInline, parseMarkdown, plainPreview } from './markdown'

describe('parseInline', () => {
  it('reads bold, italic and code', () => {
    expect(parseInline('a **b** *c* `d`')).toEqual([
      { t: 'text', v: 'a ' },
      { t: 'bold', c: [{ t: 'text', v: 'b' }] },
      { t: 'text', v: ' ' },
      { t: 'italic', c: [{ t: 'text', v: 'c' }] },
      { t: 'text', v: ' ' },
      { t: 'code', v: 'd' },
    ])
  })

  it('links http and https only', () => {
    expect(parseInline('[docs](https://example.com/x)')).toEqual([
      { t: 'link', href: 'https://example.com/x', c: [{ t: 'text', v: 'docs' }] },
    ])
    const bad = parseInline('[x](javascript:alert(1))')
    expect(bad.some((n) => n.t === 'link')).toBe(false)
  })

  it('keeps raw HTML as plain text', () => {
    expect(parseInline('<script>alert(1)</script>')).toEqual([
      { t: 'text', v: '<script>alert(1)</script>' },
    ])
  })
})

describe('phrases from the editor', () => {
  it('reads highlight, strike, math and note links, and leaves prices alone', () => {
    expect(parseInline('==key== ~~old~~ $x^2$ [[Limits]]').map((n) => n.t)).toEqual(['mark', 'text', 'strike', 'text', 'math', 'text'])
    expect(parseInline('It was $5 and then $10.')).toEqual([{ t: 'text', v: 'It was $5 and then $10.' }])
    expect(parseInline('2 \\* 3')).toEqual([{ t: 'text', v: '2 * 3' }])
  })
})

describe('parseMarkdown', () => {
  it('reads headings, paragraphs and rules', () => {
    const b = parseMarkdown('# Title\n\nSome text\nsame paragraph\n\n---\n\n### Small')
    expect(b.map((x) => x.t)).toEqual(['h', 'p', 'hr', 'h'])
    expect(b[0]).toMatchObject({ t: 'h', level: 1 })
    expect(b[1]).toMatchObject({ t: 'p', c: [{ t: 'text', v: 'Some text\nsame paragraph' }] })
  })

  it('reads lists, checklists and numbered lists', () => {
    const b = parseMarkdown('- one\n- [x] done\n- [ ] todo\n\n1. first\n2. second')
    expect(b).toMatchObject([
      { t: 'list', items: [{ ordered: false }, { checked: true }, { checked: false }] },
      { t: 'list', items: [{ ordered: true, n: 1 }, { ordered: true, n: 2 }] },
    ])
  })

  it('nests lists by how far they are indented', () => {
    const [b] = parseMarkdown('- a\n  - b\n    1. c\n  - d\n- e')
    expect(b).toMatchObject({ items: [{ items: [{ items: [{ ordered: true }] }, { items: [] }] }, { items: [] }] })
  })

  it('reads tables, equations and callouts', () => {
    const b = parseMarkdown('| Case | Time |\n|---|--:|\n| Best \\| ok | **1** |\n\n$$\nx^2\n$$\n\n> [!definition] Heap\n> A tree.\n> - full')
    expect(b[0]).toMatchObject({ t: 'table', align: [undefined, 'right'], rows: [[[{ v: 'Best | ok' }], [{ t: 'bold' }]]] })
    expect(b[1]).toEqual({ t: 'math', v: 'x^2' })
    expect(b[2]).toMatchObject({ t: 'callout', name: 'Definition', title: [{ v: 'Heap' }], body: [{ t: 'p' }, { t: 'list' }] })
  })

  it('never loops or loses text on unfinished syntax', () => {
    for (const src of ['$$', '$$\nx', '```\nx', '> ', '- ', '|a|', '|a|\n|-|', '# ', '[[', '**', '> [!x]', '1.']) expect(() => parseMarkdown(src)).not.toThrow()
    expect(parseMarkdown('$$ open')).toMatchObject([{ t: 'p' }])
  })

  it('reads fenced code without parsing inside it', () => {
    const b = parseMarkdown('```\n# not a heading\n**nor bold**\n```\nafter')
    expect(b[0]).toEqual({ t: 'code', v: '# not a heading\n**nor bold**' })
    expect(b[1]?.t).toBe('p')
  })

  it('reads quotes and returns nothing for blank input', () => {
    expect(parseMarkdown('> a\n> b')[0]).toMatchObject({ t: 'quote' })
    expect(parseMarkdown('  \n\n')).toEqual([])
  })
})

describe('plainPreview', () => {
  it('strips markdown from the first line', () => {
    expect(plainPreview('## **Limits** and `continuity`\nmore')).toBe('Limits and continuity')
    expect(plainPreview('')).toBe('')
    expect(plainPreview('x'.repeat(200), 10)).toHaveLength(10)
  })

  it('skips a first line that only repeats the title', () => {
    expect(plainPreview('# Limits\n\nEpsilon and delta', 90, 'Limits')).toBe('Epsilon and delta')
    expect(plainPreview('# Limits', 90, 'Limits')).toBe('')
  })
})
