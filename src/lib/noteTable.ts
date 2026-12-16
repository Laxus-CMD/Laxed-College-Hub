/** Markdown tables: reading cells with their places in the text, and lining the columns up again. */
export interface Cell {
  text: string
  /** Offsets in the row's line, without the spaces around the text. */
  from: number
  to: number
}

export function cellsOf(row: string): Cell[] {
  const out: Cell[] = []
  let start = /^\s*\|/.exec(row)?.[0].length ?? 0
  const push = (end: number) => {
    const raw = row.slice(start, end)
    const lead = raw.length - raw.trimStart().length
    const text = raw.trim()
    const from = text ? start + lead : Math.min(start + 1, end)
    out.push({ text: text.replace(/\\\|/g, '|'), from, to: from + text.length })
  }
  for (let i = start; i < row.length; i++) {
    if (row[i] === '\\') i++
    else if (row[i] === '|') {
      push(i)
      start = i + 1
    }
  }
  if (row.slice(start).trim()) push(row.length)
  return out
}

export const isDivider = (row: string) => row.includes('-') && /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/.test(row.trim())

export function alignments(divider: string): ('left' | 'center' | 'right' | undefined)[] {
  return cellsOf(divider).map(({ text }) => (/^:-*:$/.test(text) ? 'center' : text.endsWith(':') ? 'right' : text.startsWith(':') ? 'left' : undefined))
}

/** One long cell does not push every row out to its width. */
const WIDEST = 40

/** The same table with every column as wide as its widest cell, and every row with every column. */
export function formatTable(rows: string[]): string[] {
  const cells = rows.map((r) => cellsOf(r).map((c) => c.text.replace(/\|/g, '\\|')))
  const columns = Math.max(...cells.map((c) => c.length))
  const widths = Array.from({ length: columns }, (_, i) => Math.min(WIDEST, Math.max(3, ...cells.map((c, r) => (r === 1 ? 3 : [...(c[i] ?? '')].length)))))
  return cells.map((c, r) => {
    const parts = widths.map((w, i) => {
      const t = c[i] ?? (r === 1 ? '---' : '')
      if (r !== 1) return t + ' '.repeat(Math.max(0, w - [...t].length))
      return (t.startsWith(':') ? ':' : '-') + '-'.repeat(w - 2) + (t.length > 1 && t.endsWith(':') ? ':' : '-')
    })
    return `| ${parts.join(' | ')} |`
  })
}
