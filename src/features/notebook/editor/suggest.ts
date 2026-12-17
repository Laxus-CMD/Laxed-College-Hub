import { autocompletion, pickedCompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete'
import type { Extension } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { blockAt, setLines, type LineStyle } from './commands'
import { isLiteral } from './lines'

/** What the editor needs to know about the other notes. Read when a menu opens, so it is never stale. */
export interface NoteIndex {
  titles: () => string[]
  tags: () => string[]
}

interface Item extends Completion {
  glyph?: string
  /** Other words a student might type for it. */
  also?: string
}

const style =
  (s: LineStyle) =>
  (view: EditorView, _c: Completion, from: number, to: number): void => {
    view.dispatch({ changes: { from, to }, userEvent: 'input.complete' })
    setLines(s)(view)
  }
const block =
  (template: string) =>
  (view: EditorView, c: Completion, from: number, to: number): void => {
    view.dispatch({ ...blockAt(view.state, from, to, template), annotations: pickedCompletion.of(c) })
  }

const BLOCKS: Item[] = [
  { label: 'Heading', also: 'h1 title', glyph: 'H1', apply: style('h1') },
  { label: 'Subheading', also: 'h2', glyph: 'H2', apply: style('h2') },
  { label: 'Small heading', also: 'h3', glyph: 'H3', apply: style('h3') },
  { label: 'Checklist', also: 'todo task box', glyph: '☑', apply: style('task') },
  { label: 'Bulleted list', also: 'bullets points', glyph: '•', apply: style('bullet') },
  { label: 'Numbered list', also: 'ordered steps', glyph: '1.', apply: style('number') },
  { label: 'Definition', also: 'callout term', glyph: 'D', apply: block('> [!definition] «Term»\n> ') },
  { label: 'Key idea', also: 'callout important box', glyph: '!', apply: block('> [!important] «Key idea»') },
  { label: 'Example', also: 'callout', glyph: 'E', apply: block('> [!example] «Example»') },
  { label: 'Question', also: 'callout ask', glyph: '?', apply: block('> [!question] «Question»') },
  { label: 'Equation', also: 'math latex formula', glyph: '∑', apply: block('$$\n«x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}»\n$$') },
  { label: 'Table', also: 'grid columns', glyph: '▦', apply: block('| «Column» | Column | Column |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |') },
  { label: 'Code', also: 'snippet program', glyph: '‹›', apply: block('```\n«code»\n```') },
  { label: 'Quote', also: 'citation', glyph: '❝', apply: style('quote') },
  { label: 'Divider', also: 'line rule separator', glyph: '—', apply: block('---\n') },
  {
    label: 'Link to a note',
    also: 'wiki reference',
    glyph: '[[',
    apply: (view, _c, from, to) => view.dispatch({ changes: { from, to, insert: '[[' }, selection: { anchor: from + 2 }, userEvent: 'input.type' }),
  },
]

function blocks(cx: CompletionContext): CompletionResult | null {
  const m = cx.matchBefore(/(?:^|\s)\/[\p{L}\d][\p{L}\d ]{0,23}$|(?:^|\s)\/$/u)
  if (!m || isLiteral(cx.state, cx.pos)) return null
  const from = m.from + m.text.indexOf('/')
  const q = cx.state.sliceDoc(from + 1, cx.pos).toLowerCase()
  const starts = (s: string) => s.toLowerCase().split(' ').some((w) => w.startsWith(q))
  const options = BLOCKS.filter((b) => !q || b.label.toLowerCase().startsWith(q) || starts(b.label) || starts(b.also ?? ''))
  // Nothing matches, so it is an ordinary slash, as in a path. Get out of the way.
  return options.length ? { from, options, filter: false } : null
}

const others =
  (index: NoteIndex) =>
  (cx: CompletionContext): CompletionResult | null => {
    if (isLiteral(cx.state, cx.pos)) return null
    const wiki = cx.matchBefore(/\[\[[^[\]\n]{0,120}$/)
    if (wiki) {
      const from = wiki.from + 2
      const typed = cx.state.sliceDoc(from, cx.pos).trim()
      const q = typed.toLowerCase()
      const apply = (view: EditorView, c: Completion, a: number, b: number) => {
        const end = view.state.sliceDoc(b, b + 2) === ']]' ? b + 2 : b
        view.dispatch({ changes: { from: a, to: end, insert: `${c.label}]]` }, selection: { anchor: a + c.label.length + 2 }, userEvent: 'input.complete' })
      }
      const titles = index.titles()
      const options: Item[] = titles
        .filter((t) => t.toLowerCase().includes(q))
        .sort((a, b) => Number(b.toLowerCase().startsWith(q)) - Number(a.toLowerCase().startsWith(q)))
        .slice(0, 8)
        .map((label) => ({ label, apply }))
      if (typed && !titles.some((t) => t.toLowerCase() === q)) options.push({ label: typed, glyph: '+', apply })
      return options.length ? { from, options, filter: false } : null
    }
    const tag = cx.matchBefore(/(?:^|\s)#[\p{L}\p{N}_/-]{1,40}$/u)
    if (!tag) return null
    const from = tag.from + tag.text.indexOf('#')
    const q = cx.state.sliceDoc(from, cx.pos).toLowerCase()
    const options = index
      .tags()
      .filter((t) => t.toLowerCase().startsWith(q) && t.toLowerCase() !== q)
      .slice(0, 6)
      .map((label) => ({ label, apply: `${label} ` }))
    return options.length ? { from, options, filter: false } : null
  }

export const suggestions = (index: NoteIndex): Extension =>
  autocompletion({
    override: [blocks, others(index)],
    icons: false,
    activateOnTypingDelay: 40,
    tooltipClass: () => 'nt-menu',
    optionClass: () => 'nt-option',
    addToOptions: [
      {
        position: 20,
        render: (c) => {
          const { glyph } = c as Item
          if (!glyph) return null
          const el = document.createElement('span')
          el.className = 'nt-glyph'
          el.setAttribute('aria-hidden', 'true')
          el.textContent = glyph
          return el
        },
      },
    ],
  })
