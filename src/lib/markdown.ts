import { isRule, kindOf, MATH } from '@/lib/noteLines'
import { alignments, cellsOf, isDivider } from '@/lib/noteTable'

/**
 * A small Markdown reader for class notes. It builds a tree instead of HTML, so nothing a student
 * types can inject markup. Links only allow http, https and mailto. The editor draws the same syntax.
 */

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'bold' | 'italic' | 'strike' | 'mark'; c: Inline[] }
  | { t: 'code'; v: string }
  | { t: 'math'; v: string }
  | { t: 'link'; href: string; c: Inline[] }

export interface ListItem {
  ordered: boolean
  /** The number as typed, for an ordered item. */
  n?: number
  checked?: boolean
  c: Inline[]
  items: ListItem[]
}

export type Block =
  | { t: 'h'; level: 1 | 2 | 3; c: Inline[] }
  | { t: 'p'; c: Inline[] }
  | { t: 'list'; items: ListItem[] }
  | { t: 'quote'; c: Inline[] }
  | { t: 'callout'; name: string; title: Inline[]; body: Block[] }
  | { t: 'table'; align: ('left' | 'center' | 'right' | undefined)[]; head: Inline[][]; rows: Inline[][][] }
  | { t: 'code'; v: string }
  | { t: 'math'; v: string }
  | { t: 'hr' }

export const CALLOUTS: Record<string, string> = { definition: 'Definition', example: 'Example', important: 'Key idea', question: 'Question' }
export const calloutName = (kind: string): string => CALLOUTS[kind] ?? kind[0]!.toUpperCase() + kind.slice(1)

const INLINE =
  /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*)|(\b_[^_\s][^_]*_\b)|(\[([^\]]{1,500})\]\(((?:https?:\/\/|mailto:)[^\s)]+)\))|(~~[^~]+~~)|(==[^=\s](?:[^=]*[^=\s])?==)|(\[\[([^[\]\n]{1,200})\]\])|(\$)|(\\[!-/:-@[-`{-~])/

export function parseInline(src: string): Inline[] {
  const out: Inline[] = []
  const text = (v: string) => {
    const last = out.at(-1)
    if (last?.t === 'text') last.v += v
    else if (v) out.push({ t: 'text', v })
  }
  let rest = src
  while (rest.length > 0) {
    const m = INLINE.exec(rest)
    if (!m) {
      text(rest)
      break
    }
    if (m.index > 0) text(rest.slice(0, m.index))
    let token = m[0]
    if (m[1]) out.push({ t: 'code', v: token.slice(1, -1) })
    else if (m[2]) out.push({ t: 'bold', c: parseInline(token.slice(2, -2)) })
    else if (m[3] || m[4]) out.push({ t: 'italic', c: parseInline(token.slice(1, -1)) })
    else if (m[5] && m[6] !== undefined && m[7]) {
      out.push({ t: 'link', href: m[7], c: parseInline(m[6]) })
    } else if (m[8]) out.push({ t: 'strike', c: parseInline(token.slice(2, -2)) })
    else if (m[9]) out.push({ t: 'mark', c: parseInline(token.slice(2, -2)) })
    else if (m[10]) text(m[11] ?? '')
    else if (m[12]) {
      const eq = MATH.exec(rest.slice(m.index))
      if (eq) {
        token = eq[0]
        out.push({ t: 'math', v: eq[1] ?? eq[2] ?? '' })
      } else text('$')
    } else text(token.slice(1))
    rest = rest.slice(m.index + token.length)
  }
  return out
}

export function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n')
  const blocks: Block[] = []
  let i = 0

  const isTable = (at: number) => (lines[at] ?? '').includes('|') && isDivider(lines[at + 1] ?? '') && (lines[at + 1] ?? '').includes('|')
  const isBlockStart = (at: number) => {
    const line = lines[at] ?? ''
    const k = kindOf(line)
    return k.prefix > 0 || isRule(line) || /^(```|~~~|\$\$)/.test(line) || isTable(at)
  }

  while (i < lines.length) {
    const line = lines[i] ?? ''
    if (line.trim() === '') {
      i++
      continue
    }
    const fence = /^\s*(```|~~~)/.exec(line)?.[1]
    if (fence) {
      const body: string[] = []
      i++
      while (i < lines.length && !(lines[i] ?? '').trimStart().startsWith(fence)) body.push(lines[i++] ?? '')
      i++ // closing fence
      blocks.push({ t: 'code', v: body.join('\n') })
      continue
    }
    if (line.startsWith('$$')) {
      const first = line.trimEnd()
      if (first.length > 4 && first.endsWith('$$')) {
        blocks.push({ t: 'math', v: first.slice(2, -2).trim() })
        i++
        continue
      }
      const end = lines.findIndex((l, n) => n > i && l.trimEnd().endsWith('$$'))
      if (end > 0 && !first.slice(2).includes('$$')) {
        blocks.push({ t: 'math', v: [first, ...lines.slice(i + 1, end), lines[end]!.trimEnd()].join('\n').slice(2, -2).trim() })
        i = end + 1
        continue
      }
    }
    if (isRule(line)) {
      blocks.push({ t: 'hr' })
      i++
      continue
    }
    const k = kindOf(line)
    if (k.quote) {
      const body: string[] = []
      const from = i
      while (i < lines.length && /^>/.test(lines[i] ?? '') && (i === from || !kindOf(lines[i] ?? '').callout)) body.push((lines[i++] ?? '').replace(/^>\s?/, ''))
      if (k.callout) blocks.push({ t: 'callout', name: calloutName(k.callout), title: parseInline(line.slice(k.prefix)), body: parseMarkdown(body.slice(1).join('\n')) })
      else blocks.push({ t: 'quote', c: parseInline(body.join('\n')) })
      continue
    }
    if (k.heading) {
      blocks.push({ t: 'h', level: k.heading, c: parseInline(line.slice(k.prefix)) })
      i++
      continue
    }
    if (k.list) {
      const root: ListItem[] = []
      const stack: { indent: number; items: ListItem[] }[] = [{ indent: k.list.indent, items: root }]
      for (let l = k; l.list; l = kindOf(lines[i] ?? '')) {
        const { list } = l
        while (stack.length > 1 && stack.at(-1)!.indent > list.indent) stack.pop()
        const parent = stack.at(-1)!.items.at(-1)
        if (list.indent > stack.at(-1)!.indent && parent) stack.push({ indent: list.indent, items: parent.items })
        stack.at(-1)!.items.push({
          ordered: list.ordered,
          ...(list.ordered ? { n: parseInt(list.marker, 10) } : {}),
          ...(list.task ? { checked: list.done === true } : {}),
          c: parseInline((lines[i] ?? '').slice(l.prefix)),
          items: [],
        })
        i++
        if (i >= lines.length || kindOf(lines[i] ?? '').quote) break
      }
      blocks.push({ t: 'list', items: root })
      continue
    }
    if (isTable(i)) {
      const head = cellsOf(line).map((c) => parseInline(c.text))
      const align = alignments(lines[i + 1] ?? '')
      const rows: Inline[][][] = []
      i += 2
      while (i < lines.length && (lines[i] ?? '').includes('|') && (lines[i] ?? '').trim() !== '') {
        const cells = cellsOf(lines[i++] ?? '')
        rows.push(head.map((_, c) => parseInline(cells[c]?.text ?? '')))
      }
      blocks.push({ t: 'table', align, head, rows })
      continue
    }
    const para: string[] = [line]
    i++
    while (i < lines.length && (lines[i] ?? '').trim() !== '' && !isBlockStart(i)) para.push(lines[i++] ?? '')
    // A line break in a note is a line break: the editor shows it that way.
    blocks.push({ t: 'p', c: parseInline(para.join('\n')) })
  }
  return blocks
}

const LINE_START = /^(?:#{1,6}\s+|>\s*(?:\[![a-z]+\]\s*)?|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)+/i

/** One line of a note as plain words: no marks, and links by their text. */
export const plainLine = (line: string): string =>
  // No line shown as plain words needs more, and a pathological one must not hold up the list.
  line
    .slice(0, 2000)
    .trim()
    .replace(LINE_START, '')
    .replace(/\[\[([^[\]]+)\]\]/g, '$1')
    .replace(/\[([^\]]+)\]\((?:https?:|mailto:)[^)]*\)/g, '$1')
    .replace(/==|~~|[*_`]/g, '')
    .replace(/^\|\s*|\s*\|$/g, '')
    .replace(/\s*\|\s*/g, ' · ')
    .trim()

/** First plain-text line of a note, for list previews. Skips a line that just repeats `title`, and lines with no words. */
export function plainPreview(src: string, max = 90, title = ''): string {
  const skip = title.trim().toLowerCase()
  let at = 0
  while (at <= src.length) {
    const end = src.indexOf('\n', at)
    const text = plainLine(src.slice(at, end < 0 ? src.length : end))
    if (/[\p{L}\p{N}]/u.test(text) && text.toLowerCase() !== skip) return text.length > max ? `${text.slice(0, max - 1)}…` : text
    if (end < 0) break
    at = end + 1
  }
  return ''
}
