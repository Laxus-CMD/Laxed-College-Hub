import { syntaxTree } from '@codemirror/language'
import { EditorSelection, type ChangeSpec, type EditorState, type Line, type StateCommand, type TransactionSpec } from '@codemirror/state'
import { EditorView, type Command } from '@codemirror/view'
import { kindOf, width } from '@/lib/noteLines'
import { cellsOf, formatTable } from '@/lib/noteTable'
import { lineKind } from './lines'

// --- Phrases -------------------------------------------------------------------

export type Phrase = 'bold' | 'italic' | 'strike' | 'mark' | 'code'
const PHRASES: Record<Phrase, { node: string; sign: string }> = {
  bold: { node: 'StrongEmphasis', sign: '**' },
  italic: { node: 'Emphasis', sign: '*' },
  strike: { node: 'Strikethrough', sign: '~~' },
  mark: { node: 'Highlight', sign: '==' },
  code: { node: 'InlineCode', sign: '`' },
}

function around(state: EditorState, name: string, from: number, to: number) {
  for (const side of [1, -1] as const)
    for (let n: ReturnType<typeof syntaxTree>['topNode'] | null = syntaxTree(state).resolveInner(side === 1 ? from : to, side); n; n = n.parent)
      if (n.name === name && n.from <= from && n.to >= to) return n
  return null
}

export const hasPhrase = (state: EditorState, phrase: Phrase): boolean => {
  const { from, to } = state.selection.main
  return around(state, PHRASES[phrase].node, from, to) !== null
}

/** Bold and the rest: on for plain text, off for text that already has it. With no selection it takes the word at the cursor. */
export const togglePhrase =
  (phrase: Phrase): StateCommand =>
  ({ state, dispatch }) => {
    if (state.readOnly) return false
    const { node, sign } = PHRASES[phrase]
    const w = sign.length
    const spec = state.changeByRange((range) => {
      const on = around(state, node, range.from, range.to)
      if (on) {
        const changes = state.changes([
          { from: on.from, to: on.from + w },
          { from: on.to - w, to: on.to },
        ])
        return { changes, range: range.map(changes) }
      }
      let { from, to } = range
      if (range.empty) {
        const word = state.wordAt(range.head)
        if (!word) return { changes: { from, insert: sign + sign }, range: EditorSelection.cursor(from + w) }
        ;({ from, to } = word)
      }
      // Marks must touch the words, so spaces at the ends of the selection stay outside.
      const text = state.sliceDoc(from, to)
      from += text.length - text.trimStart().length
      to -= text.length - text.trimEnd().length
      if (from >= to) return { range }
      // A phrase lives in one block, so a selection over several lines marks each line's own words.
      const changes: ChangeSpec[] = []
      for (let pos = from; pos <= to; ) {
        const line = state.doc.lineAt(pos)
        const a = Math.max(from, line.from + lineKind(state, line).prefix)
        const b = Math.min(to, line.to)
        if (state.sliceDoc(a, b).trim()) changes.push({ from: a, insert: sign }, { from: b, insert: sign })
        pos = line.to + 1
      }
      const set = state.changes(changes)
      return { changes: set, range: range.empty ? EditorSelection.cursor(range.head + w) : EditorSelection.range(set.mapPos(from, 1), set.mapPos(to, -1)) }
    })
    dispatch(state.update(spec, { userEvent: 'input.format', scrollIntoView: true }))
    return true
  }

const WEB = /^(https?:\/\/|www\.|mailto:)\S+$/i

/** Turns the selection into a link. With an address it is done; without, the cursor waits where the address goes. */
export function insertLink(view: EditorView, url = ''): boolean {
  const { state } = view
  const { from, to } = state.selection.main
  if (state.readOnly || state.doc.lineAt(from).number !== state.doc.lineAt(to).number) return false
  const text = state.sliceDoc(from, to)
  if (!url && WEB.test(text)) {
    view.dispatch({ changes: [{ from, insert: '[' }, { from: to, insert: `](${text})` }], selection: { anchor: from + 1 }, userEvent: 'input.format' })
    return true
  }
  const insert = `[${text}](${url})`
  const end = from + insert.length
  view.dispatch({ changes: { from, to, insert }, selection: { anchor: !text ? from + 1 : url ? end : end - 1 }, userEvent: 'input.format', scrollIntoView: true })
  return true
}

// --- Line kinds ------------------------------------------------------------------

export type LineStyle = 'text' | 'h1' | 'h2' | 'h3' | 'bullet' | 'number' | 'task' | 'quote'
const START: Record<LineStyle, string> = { text: '', h1: '# ', h2: '## ', h3: '### ', bullet: '- ', number: '1. ', task: '- [ ] ', quote: '> ' }

export function styleAt(state: EditorState): LineStyle {
  const k = lineKind(state, state.doc.lineAt(state.selection.main.head))
  if (k.list) return k.list.task ? 'task' : k.list.ordered ? 'number' : 'bullet'
  if (k.heading) return `h${k.heading}`
  return k.quote ? 'quote' : 'text'
}

function selectedLines(state: EditorState): Line[] {
  const out: Line[] = []
  const { from, to } = state.selection.main
  for (let pos = from; pos <= to; ) {
    const line = state.doc.lineAt(pos)
    // A selection that ends at the start of a line does not include that line.
    if (!(line.from === to && to > from && out.length)) out.push(line)
    pos = line.to + 1
  }
  return out
}

/** Makes the selected lines a heading, a list and so on; choosing what they already are makes them plain again. */
export const setLines =
  (style: LineStyle): StateCommand =>
  ({ state, dispatch }) => {
    if (state.readOnly) return false
    const lines = selectedLines(state).filter((l, _i, all) => all.length === 1 || l.text.trim())
    if (!lines.length) return false
    const next = style !== 'text' && lines.every((l) => styleOf(state, l) === style) ? 'text' : style
    let n = 0
    const changes = lines.map((l) => {
      const k = lineKind(state, l)
      const indent = k.list && /^(bullet|number|task)$/.test(next) ? (/^[ \t]*/.exec(l.text)?.[0] ?? '') : ''
      return { from: l.from, to: l.from + k.prefix, insert: indent + (next === 'number' ? `${++n}. ` : START[next]) }
    })
    const set = state.changes(changes)
    dispatch(state.update({ changes: set, selection: state.selection.map(set, 1), userEvent: 'input.format', scrollIntoView: true }))
    return true
  }
function styleOf(state: EditorState, line: Line): LineStyle {
  return styleAt(state.update({ selection: { anchor: line.from } }).state)
}

/** Ticks or unticks the line's box. A plain list item gets a box first. */
export function toggleTask(view: EditorView, pos = view.state.selection.main.head): boolean {
  const { state } = view
  if (state.readOnly) return false
  const line = state.doc.lineAt(pos)
  const { list, prefix } = lineKind(state, line)
  if (!list) return setLines('task')(view)
  if (!list.task) {
    view.dispatch({ changes: { from: line.from + prefix, insert: '[ ] ' }, userEvent: 'input.format' })
    return true
  }
  const at = line.from + line.text.lastIndexOf('[', prefix - 1) + 1
  view.dispatch({ changes: { from: at, to: at + 1, insert: list.done ? ' ' : 'x' }, userEvent: 'input.task' })
  return true
}

// --- Enter, Tab and the start of a line --------------------------------------------

const lineOf = (state: EditorState, n: number): Line | null => (n >= 1 && n <= state.doc.lines ? state.doc.line(n) : null)

/** Numbers the items after `line` on from it, for as long as the list runs. */
function renumber(state: EditorState, line: Line, indent: number, last: number): ChangeSpec[] {
  const out: ChangeSpec[] = []
  let was = last - 1
  for (let l = lineOf(state, line.number + 1), n = last + 1; l; l = lineOf(state, l.number + 1)) {
    const { list } = lineKind(state, l)
    if (!list || list.indent < indent) break
    if (list.indent > indent) continue
    if (!list.ordered) break
    const digits = /\d+/.exec(l.text)!
    // Numbers that did not follow on (years, question numbers) were chosen, and stay.
    if (Number(digits[0]) !== ++was) break
    if (was !== n) out.push({ from: l.from + digits.index, to: l.from + digits.index + digits[0].length, insert: String(n) })
    n++
  }
  return out
}

export const enter: StateCommand = ({ state, dispatch }) => {
  const { main } = state.selection
  if (state.readOnly || state.selection.ranges.length > 1) return false
  const line = state.doc.lineAt(main.from)
  const before = line.text.slice(0, main.from - line.from)
  // ``` or $$ alone on a line: finish the pair, with the cursor between.
  const open = /^\s*(```\w*|\$\$)$/.exec(before)
  if (open && main.empty && before === line.text && !closes(state, line, open[1]!.startsWith('$') ? '$$' : '```')) {
    dispatch(state.update({ changes: { from: main.from, insert: `\n\n${open[1]!.startsWith('$') ? '$$' : '```'}` }, selection: { anchor: main.from + 1 }, userEvent: 'input' }))
    return true
  }
  const k = lineKind(state, line)
  if (!k.prefix || main.from < line.from + k.prefix || k.heading) return false
  const start = line.from + k.prefix
  if (main.empty && line.to === start) {
    // Enter on an empty item steps out: one level up, then out of the list.
    const parent = k.list && k.list.indent > 0 ? parentOf(state, line, k.list.indent) : null
    const insert = parent ? parent.text.slice(0, kindOf(parent.text).prefix).replace(/\d+/, (n) => String(Number(n) + 1)).replace(/\[[xX]\]/, '[ ]') : ''
    dispatch(state.update({ changes: { from: line.from, to: line.to, insert }, selection: { anchor: line.from + insert.length }, userEvent: 'input' }))
    return true
  }
  let next = line.text.slice(0, k.prefix).replace(/\[[xX]\]/, '[ ]')
  if (k.callout) next = '> '
  let after: ChangeSpec[] = []
  if (k.list?.ordered) {
    const n = parseInt(k.list.marker, 10) + 1
    next = next.replace(/\d+/, String(n))
    after = renumber(state, line, k.list.indent, n)
  }
  const insert = `\n${next}`
  dispatch(state.update({ changes: [{ from: main.from, to: main.to, insert }, ...after.filter((c) => (c as { from: number }).from > main.to)], selection: { anchor: main.from + insert.length }, userEvent: 'input', scrollIntoView: true }))
  return true
}

function closes(state: EditorState, line: Line, sign: string): boolean {
  // An odd number of fences up to here means this one opens a block; any later one closes it.
  let count = 0
  for (let n = 1; n <= line.number; n++) if (state.doc.line(n).text.trimStart().startsWith(sign)) count++
  if (count % 2 === 0) return true
  for (let n = line.number + 1; n <= state.doc.lines; n++) if (state.doc.line(n).text.trim() === sign) return true
  return false
}

function parentOf(state: EditorState, line: Line, indent: number): Line | null {
  for (let l = lineOf(state, line.number - 1); l; l = lineOf(state, l.number - 1)) {
    const { list } = lineKind(state, l)
    if (!list) {
      if (l.text.trim()) return null
      continue
    }
    if (list.indent < indent) return l
  }
  return null
}

/** Moves the selected items, with everything under them, one level in or out. */
const shift =
  (out: boolean): StateCommand =>
  ({ state, dispatch }) => {
    const lines = selectedLines(state)
    const first = lines[0]!
    const { list } = lineKind(state, first)
    if (state.readOnly || !list) return false
    let target: number
    if (out) {
      const parent = list.indent > 0 ? parentOf(state, first, list.indent) : null
      target = parent ? lineKind(state, parent).list!.indent : 0
    } else {
      // Under the item above at the same level, exactly where its text starts. The first item has nothing to go under.
      let above: Line | null = null
      for (let l = lineOf(state, first.number - 1); l; l = lineOf(state, l.number - 1)) {
        const k = lineKind(state, l).list
        if (!k || k.indent < list.indent) break
        if (k.indent === list.indent) {
          above = l
          break
        }
      }
      if (!above) return true
      target = list.indent + lineKind(state, above).list!.marker.length + 1
    }
    const delta = target - list.indent
    if (!delta) return true
    for (let l = lineOf(state, lines.at(-1)!.number + 1); l; l = lineOf(state, l.number + 1)) {
      const k = lineKind(state, l).list
      if (!k || k.indent <= list.indent) break
      lines.push(l)
    }
    const changes = lines
      .filter((l) => lineKind(state, l).list)
      .map((l) => {
        const space = /^[ \t]*/.exec(l.text)![0]
        return { from: l.from, to: l.from + space.length, insert: ' '.repeat(Math.max(0, width(space) + delta)) }
      })
    const set = state.changes(changes)
    dispatch(state.update({ changes: set, selection: state.selection.map(set, 1), userEvent: out ? 'delete.dedent' : 'input.indent' }))
    return true
  }
export const indent = shift(false)
export const outdent = shift(true)

/** Arrow left from the first letter goes to the line above, over the bullet, which is not a place to type. */
export const left: Command = (view) => {
  const { main } = view.state.selection
  if (!main.empty) return false
  const line = view.state.doc.lineAt(main.head)
  const { prefix } = lineKind(view.state, line)
  if (!prefix || main.head !== line.from + prefix || line.number === 1) return false
  view.dispatch({ selection: { anchor: line.from - 1 }, scrollIntoView: true, userEvent: 'select' })
  return true
}

/** Backspace right after a bullet, box or # makes the line plain and keeps its words. */
export const backspace: StateCommand = ({ state, dispatch }) => {
  const { main } = state.selection
  if (!main.empty || state.readOnly) return false
  const line = state.doc.lineAt(main.head)
  const { prefix } = lineKind(state, line)
  if (!prefix || main.head !== line.from + prefix) return false
  dispatch(state.update({ changes: { from: line.from, to: line.from + prefix }, userEvent: 'delete.backward' }))
  return true
}

/** Keeps the cursor out of the drawn start of a line, wherever a click or a key would have put it. */
export function clampToText(state: EditorState, head: number): number {
  const line = state.doc.lineAt(head)
  const { prefix } = lineKind(state, line)
  return Math.max(head, line.from + prefix)
}

// --- Tables ------------------------------------------------------------------------

function tableAt(state: EditorState, pos: number): { from: number; to: number; rows: string[]; row: number } | null {
  for (let n: ReturnType<typeof syntaxTree>['topNode'] | null = syntaxTree(state).resolveInner(pos, -1); n; n = n.parent) {
    if (n.name !== 'Table') continue
    // Inside a quote or a list every row has a start of its own. Those stay as they were typed.
    if (n.parent?.name !== 'Document') return null
    const from = state.doc.lineAt(n.from).from
    const to = state.doc.lineAt(n.to).to
    return { from, to, rows: state.sliceDoc(from, to).split('\n'), row: state.doc.lineAt(pos).number - state.doc.lineAt(from).number }
  }
  return null
}

/** Tab in a table: line the columns up and go to the next cell, adding a row after the last one. */
const moveCell =
  (by: 1 | -1): StateCommand =>
  ({ state, dispatch }) => {
    const head = state.selection.main.head
    const t = tableAt(state, head)
    if (!t || state.readOnly) return false
    const line = state.doc.lineAt(head)
    const columns = cellsOf(t.rows[0]!).length
    let col = Math.max(0, cellsOf(line.text).findIndex((c) => head - line.from <= c.to))
    let { row } = t
    const step = () => {
      col += by
      if (col >= columns) [col, row] = [0, row + 1]
      else if (col < 0) [col, row] = [columns - 1, row - 1]
    }
    step()
    if (row === 1) row += by
    if (row < 0) return true
    const rows = [...t.rows]
    if (row >= rows.length) rows.push(`|${'  |'.repeat(columns)}`)
    const next = formatTable(rows)
    const cell = cellsOf(next[row]!)[col]!
    const start = t.from + next.slice(0, row).reduce((n, r) => n + r.length + 1, 0)
    dispatch(state.update({ changes: { from: t.from, to: t.to, insert: next.join('\n') }, selection: { anchor: start + cell.from, head: start + cell.to }, userEvent: 'input', scrollIntoView: true }))
    return true
  }
export const nextCell = moveCell(1)
export const previousCell = moveCell(-1)

/** Enter in a table: the first cell of a new row below. */
export const newRow: StateCommand = ({ state, dispatch }) => {
  const t = tableAt(state, state.selection.main.head)
  if (!t || t.row < 1 || state.readOnly) return false
  const line = state.doc.lineAt(state.selection.main.head)
  const columns = cellsOf(t.rows[0]!).length
  // Enter on an empty last row leaves the table, as it does in a list.
  if (t.row === t.rows.length - 1 && cellsOf(line.text).every((c) => !c.text)) {
    dispatch(state.update({ changes: { from: line.from, to: line.to, insert: '' }, selection: { anchor: line.from }, userEvent: 'input' }))
    return true
  }
  const insert = `\n|${'   |'.repeat(columns)}`
  dispatch(state.update({ changes: { from: line.to, insert }, selection: { anchor: line.to + 3 }, userEvent: 'input', scrollIntoView: true }))
  return true
}

// --- Blocks from the "/" menu ---------------------------------------------------------

/** Puts a block on its own lines and selects the part to type over, marked «like this». */
export function blockAt(state: EditorState, from: number, to: number, template: string): TransactionSpec {
  const line = state.doc.lineAt(from)
  const lead = state.sliceDoc(line.from, from).trim() ? '\n\n' : line.number > 1 && state.doc.line(line.number - 1).text.trim() ? '\n' : ''
  const tail = state.sliceDoc(to, line.to).trim() ? '\n\n' : ''
  const a = template.indexOf('«')
  const b = template.indexOf('»')
  const text = template.replace(/[«»]/g, '')
  const at = from + lead.length
  return {
    changes: { from, to, insert: lead + text + tail },
    selection: a < 0 ? { anchor: at + text.length } : { anchor: at + a, head: at + b - 1 },
    userEvent: 'input.complete',
    scrollIntoView: true,
  }
}
