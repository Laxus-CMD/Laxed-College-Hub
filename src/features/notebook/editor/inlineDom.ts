import type { Inline } from '@/lib/markdown'

const TAG = { bold: 'strong', italic: 'em', strike: 's', mark: 'mark' } as const

/** Parsed text as page elements. Text only ever goes in as text, so nothing typed can become markup. */
export function inlineDom(nodes: Inline[]): Node[] {
  return nodes.map((n) => {
    if (n.t === 'text') return document.createTextNode(n.v)
    if (n.t === 'code' || n.t === 'math') {
      const el = document.createElement('code')
      el.textContent = n.v
      return el
    }
    if (n.t === 'link') {
      const a = document.createElement('a')
      a.href = n.href
      a.target = '_blank'
      a.rel = 'noopener noreferrer'
      a.append(...inlineDom(n.c))
      return a
    }
    const el = document.createElement(TAG[n.t])
    el.append(...inlineDom(n.c))
    return el
  })
}
