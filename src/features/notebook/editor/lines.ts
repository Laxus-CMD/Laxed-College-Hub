import { syntaxTree } from '@codemirror/language'
import type { EditorState, Line, Text } from '@codemirror/state'
import { kindOf, type LineKind } from '@/lib/noteLines'

/** Inside a code block or an equation every character means itself. */
export function isLiteral(state: EditorState, pos: number): boolean {
  for (let n: ReturnType<typeof syntaxTree>['topNode'] | null = syntaxTree(state).resolveInner(pos, 1); n; n = n.parent)
    if (n.name === 'FencedCode' || n.name === 'BlockMath') return true
  return false
}

/** The kind of a line as it counts in the document: plain inside code and equations. */
export const lineKind = (state: EditorState, line: Line): LineKind => (isLiteral(state, line.from) ? { prefix: 0, quote: 0 } : kindOf(line.text))

const LOOK_BACK = 400

/** How deep each list line sits, worked out from the items above it, so 2, 3 or 4 spaces all nest the way they look. */
export function listDepths(doc: Text, first: number, last: number): Map<number, number> {
  let n = first
  while (n > 1 && first - n < LOOK_BACK && (kindOf(doc.line(n - 1).text).list || doc.line(n - 1).text.trim() === '')) n--
  const out = new Map<number, number>()
  let stack: number[] = []
  for (; n <= last; n++) {
    const text = doc.line(n).text
    const { list } = kindOf(text)
    if (!list) {
      if (text.trim() !== '') stack = []
      continue
    }
    while (stack.length && stack.at(-1)! > list.indent) stack.pop()
    if (stack.at(-1) !== list.indent) stack.push(list.indent)
    out.set(n, stack.length - 1)
  }
  return out
}

/** The kind of callout a quoted line belongs to, or undefined for an ordinary quote. */
export function calloutOf(doc: Text, n: number): string | undefined {
  for (let i = n; i >= 1 && n - i < LOOK_BACK; i--) {
    const k = kindOf(doc.line(i).text)
    if (!k.quote) return undefined
    if (k.callout) return k.callout
  }
  return undefined
}
