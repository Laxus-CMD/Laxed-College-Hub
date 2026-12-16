import { syntaxTree } from '@codemirror/language'
import { StateEffect, StateField, type EditorState, type Extension, type Range } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { parseInline } from '@/lib/markdown'
import { inlineDom } from './inlineDom'
import { calloutName, CALLOUTS } from '@/lib/markdown'
import { isRule, kindOf } from '@/lib/noteLines'
import { alignments, cellsOf } from '@/lib/noteTable'
import { calloutOf, listDepths } from './lines'
import { drawMath } from './math'

/**
 * Shows a note's Markdown as finished text while it stays Markdown underneath.
 *
 * Two rules keep the page still:
 * - What a line starts with (a bullet, a box, #, >) is always drawn, so moving the cursor through a note
 *   never moves the text.
 * - Marks inside a line (**bold**, links, equations) come back only while the cursor is in that phrase.
 */

const setFocus = StateEffect.define<boolean>()
const refresh = StateEffect.define<null>()
const focused = StateField.define<boolean>({
  create: () => false,
  update: (on, tr) => tr.effects.reduce((v, e) => (e.is(setFocus) ? e.value : v), on),
})

/** Whether the cursor is in this stretch, so its marks show. Never in a note that is only being read. */
export const touched = (state: EditorState, from: number, to: number): boolean =>
  !state.readOnly && state.field(focused, false) === true && state.selection.ranges.some((r) => r.to >= from && r.from <= to)

// --- Drawn pieces ------------------------------------------------------------

class Marker extends WidgetType {
  readonly kind: 'bullet' | 'number' | 'task'
  readonly text: string
  readonly done: boolean
  readonly locked: boolean
  constructor(kind: 'bullet' | 'number' | 'task', text: string, done: boolean, locked: boolean) {
    super()
    this.kind = kind
    this.text = text
    this.done = done
    this.locked = locked
  }
  override eq(o: Marker) {
    return o.kind === this.kind && o.text === this.text && o.done === this.done && o.locked === this.locked
  }
  toDOM() {
    const el = document.createElement('span')
    el.className = `nt-marker nt-${this.kind}`
    if (this.kind === 'number') el.textContent = this.text
    if (this.kind === 'task') {
      const box = document.createElement('span')
      box.className = 'nt-box'
      box.setAttribute('role', 'checkbox')
      box.setAttribute('aria-checked', String(this.done))
      box.setAttribute('aria-label', this.done ? 'Done' : 'Not done')
      if (this.locked) box.setAttribute('aria-disabled', 'true')
      el.append(box)
    }
    return el
  }
  override ignoreEvent() {
    return false
  }
}

class Label extends WidgetType {
  readonly text: string
  constructor(text: string) {
    super()
    this.text = text
  }
  override eq(o: Label) {
    return o.text === this.text
  }
  toDOM() {
    const el = document.createElement('span')
    el.className = 'nt-callout-name'
    el.textContent = this.text
    return el
  }
}

class Equation extends WidgetType {
  readonly tex: string
  readonly display: boolean
  readonly block: boolean
  constructor(tex: string, display: boolean, block: boolean) {
    super()
    this.tex = tex
    this.display = display
    this.block = block
  }
  override eq(o: Equation) {
    return o.tex === this.tex && o.display === this.display && o.block === this.block
  }
  toDOM(view: EditorView) {
    const el = document.createElement(this.block ? 'div' : 'span')
    el.className = this.block ? 'nt-math nt-math-block' : 'nt-math'
    drawMath(el, this.tex, this.display, () => view.requestMeasure())
    if (this.block)
      el.addEventListener('mousedown', (e) => {
        if (view.state.readOnly) return
        e.preventDefault()
        view.dispatch({ selection: { anchor: Math.min(view.state.doc.length, view.posAtDOM(el) + 3) } })
        view.focus()
      })
    return el
  }
  override get estimatedHeight() {
    return this.block ? 64 : -1
  }
  override ignoreEvent() {
    return this.block
  }
}

class Table extends WidgetType {
  readonly source: string
  constructor(source: string) {
    super()
    this.source = source
  }
  override eq(o: Table) {
    return o.source === this.source
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement('div')
    wrap.className = 'nt-table'
    const table = document.createElement('table')
    const rows = this.source.split('\n')
    const align = alignments(rows[1] ?? '')
    const columns = cellsOf(rows[0] ?? '').length
    let offset = 0
    rows.forEach((row, r) => {
      if (r !== 1) {
        const tr = document.createElement('tr')
        const cells = cellsOf(row)
        for (let c = 0; c < columns; c++) {
          const cell = cells[c]
          const td = document.createElement(r === 0 ? 'th' : 'td')
          if (r === 0) td.scope = 'col'
          if (align[c]) td.style.textAlign = align[c]!
          td.append(...inlineDom(parseInline(cell?.text ?? '')))
          td.dataset.at = String(offset + (cell?.to ?? row.length))
          tr.append(td)
        }
        table.append(tr)
      }
      offset += row.length + 1
    })
    wrap.append(table)
    wrap.addEventListener('mousedown', (e) => {
      if (view.state.readOnly) return
      e.preventDefault()
      const at = Number((e.target as HTMLElement).closest<HTMLElement>('[data-at]')?.dataset.at ?? 0)
      view.dispatch({ selection: { anchor: Math.min(view.state.doc.length, view.posAtDOM(wrap) + at) } })
      view.focus()
    })
    return wrap
  }
  override get estimatedHeight() {
    return (this.source.split('\n').length - 1) * 38
  }
  override ignoreEvent() {
    return true
  }
}

// --- Tables and equations that take whole lines --------------------------------

interface Blocks {
  deco: DecorationSet
  ranges: { from: number; to: number }[]
}

function buildBlocks(state: EditorState): Blocks {
  const deco: Range<Decoration>[] = []
  const ranges: Blocks['ranges'] = []
  for (let n = syntaxTree(state).topNode.firstChild; n; n = n.nextSibling) {
    if (n.name !== 'Table' && n.name !== 'BlockMath') continue
    const from = state.doc.lineAt(n.from).from
    const to = state.doc.lineAt(n.to).to
    if (touched(state, from, to)) continue
    const source = state.sliceDoc(from, to)
    let widget: WidgetType
    if (n.name === 'Table') widget = new Table(source)
    else {
      const tex = source.trim().replace(/^\$\$/, '').replace(/\$\$$/, '').trim()
      if (!source.trim().slice(2).endsWith('$$') || !tex) continue
      widget = new Equation(tex, true, true)
    }
    ranges.push({ from, to })
    deco.push(Decoration.replace({ widget, block: true }).range(from, to))
  }
  return { deco: Decoration.set(deco), ranges }
}

const blocks = StateField.define<Blocks>({
  create: buildBlocks,
  update(value, tr) {
    const changed = tr.docChanged || tr.selection || tr.effects.some((e) => e.is(setFocus)) || syntaxTree(tr.startState) !== syntaxTree(tr.state)
    return changed ? buildBlocks(tr.state) : value
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.deco),
})

// --- Lines and phrases -----------------------------------------------------------

const HIDE = Decoration.replace({})
const PHRASE: Record<string, string> = {
  StrongEmphasis: 'nt-strong',
  Emphasis: 'nt-em',
  Strikethrough: 'nt-strike',
  Highlight: 'nt-hl',
  InlineCode: 'nt-code',
}

function build(view: EditorView): { deco: DecorationSet; atomic: DecorationSet } {
  const { state } = view
  const { doc } = state
  const deco: Range<Decoration>[] = []
  const atomic: Range<Decoration>[] = []
  const drawn = state.field(blocks).ranges
  const isDrawn = (pos: number) => drawn.some((b) => pos >= b.from && pos <= b.to)
  const line = (at: number, cls: string, attributes?: Record<string, string>) => deco.push(Decoration.line({ class: cls, attributes }).range(at))
  const mark = (from: number, to: number, cls: string, attributes?: Record<string, string>) => {
    if (to > from) deco.push(Decoration.mark({ class: cls, attributes }).range(from, to))
  }

  for (const { from, to } of view.visibleRanges) {
    const literal: { from: number; to: number }[] = []
    syntaxTree(state).iterate({
      from,
      to,
      enter(node) {
        const { name } = node
        if (isDrawn(node.from) && name !== 'Document') return false
        if (name === 'FencedCode' || name === 'BlockMath') {
          literal.push({ from: node.from, to: node.to })
          const first = doc.lineAt(node.from).number
          const last = doc.lineAt(node.to).number
          const open = touched(state, node.from, node.to)
          for (let n = Math.max(first, doc.lineAt(from).number); n <= Math.min(last, doc.lineAt(to).number); n++) {
            const l = doc.line(n)
            const fence = n === first || (n === last && /^\s*(```|~~~|\$\$)/.test(l.text))
            line(l.from, `nt-pre${n === first ? ' nt-pre-first' : ''}${n === last ? ' nt-pre-last' : ''}${fence ? ' nt-fence' : ''}`)
            if (fence && !open && name === 'FencedCode') {
              const ticks = /^\s*(`{3,}|~{3,})/.exec(l.text)?.[0].length ?? 0
              if (ticks) deco.push(HIDE.range(l.from, l.from + ticks))
            }
          }
          return false
        }
        if (name === 'Table') {
          for (let n = doc.lineAt(node.from).number; n <= doc.lineAt(node.to).number; n++) line(doc.line(n).from, 'nt-table-source')
          return undefined
        }
        if (PHRASE[name]) {
          mark(node.from, node.to, PHRASE[name])
          return undefined
        }
        if (name === 'EmphasisMark' || name === 'CodeMark' || name === 'StrikethroughMark' || name === 'HighlightMark') {
          const parent = node.node.parent
          if (parent && PHRASE[parent.name]) {
            if (touched(state, parent.from, parent.to)) mark(node.from, node.to, 'nt-sign')
            else deco.push(HIDE.range(node.from, node.to))
          }
          return false
        }
        if (name === 'Escape') {
          if (!touched(state, node.from, node.to)) deco.push(HIDE.range(node.from, node.from + 1))
          return false
        }
        if (name === 'Tag') {
          mark(node.from, node.to, 'nt-tag')
          return false
        }
        if (name === 'WikiLink') {
          mark(node.from, node.to, 'nt-link nt-wiki', { 'data-wiki': state.sliceDoc(node.from + 2, node.to - 2) })
          if (!touched(state, node.from, node.to)) deco.push(HIDE.range(node.from, node.from + 2), HIDE.range(node.to - 2, node.to))
          return false
        }
        if (name === 'InlineMath') {
          const source = state.sliceDoc(node.from, node.to)
          const double = source.startsWith('$$')
          if (touched(state, node.from, node.to)) mark(node.from, node.to, 'nt-math-source')
          else deco.push(Decoration.replace({ widget: new Equation(source.slice(double ? 2 : 1, double ? -2 : -1), double, false) }).range(node.from, node.to))
          return false
        }
        if (name === 'Link') {
          const url = node.node.getChild('URL')
          const close = node.node.getChildren('LinkMark')[1]
          // [like this] with no address is just text in brackets.
          if (!url || !close) return undefined
          const href = safeUrl(state.sliceDoc(url.from, url.to))
          if (!href) return undefined
          mark(node.from, node.to, 'nt-link', { 'data-href': href })
          if (!touched(state, node.from, node.to)) deco.push(HIDE.range(node.from, node.from + 1), HIDE.range(close.from, node.to))
          return undefined
        }
        if (name === 'URL' && node.node.parent?.name !== 'Link') {
          const href = safeUrl(state.sliceDoc(node.from, node.to))
          if (href) mark(node.from, node.to, 'nt-link', { 'data-href': href })
        }
        return undefined
      },
    })

    const first = doc.lineAt(from).number
    const last = doc.lineAt(to).number
    const depths = listDepths(doc, first, last)
    for (let n = first; n <= last; n++) {
      const l = doc.line(n)
      if (isDrawn(l.from) || literal.some((r) => l.from >= doc.lineAt(r.from).from && l.from <= r.to)) continue
      const k = kindOf(l.text)
      const start = l.from + k.prefix
      const empty = l.to === start
      if (isRule(l.text)) {
        line(l.from, touched(state, l.from, l.to) ? 'nt-rule nt-rule-open' : 'nt-rule')
        continue
      }
      if (k.quote) {
        const callout = calloutOf(doc, n)
        const before = n > 1 && kindOf(doc.line(n - 1).text).quote > 0 && !k.callout
        const after = n < doc.lines && kindOf(doc.line(n + 1).text).quote > 0 && !kindOf(doc.line(n + 1).text).callout
        line(l.from, `${callout ? `nt-callout nt-callout-${CALLOUTS[callout] ? callout : 'note'}` : 'nt-quote'}${before ? '' : ' nt-first'}${after ? '' : ' nt-last'}`)
      }
      if (k.heading) line(l.from, `nt-h nt-h${k.heading}`, empty ? { 'data-empty': k.heading === 1 ? 'Heading' : k.heading === 2 ? 'Subheading' : 'Small heading' } : undefined)
      if (k.list) line(l.from, `nt-li${k.list.done ? ' nt-done' : ''}`, { style: `--d:${depths.get(n) ?? 0}`, ...(empty && k.list.task ? { 'data-empty': 'To do' } : {}) })
      if (k.prefix) {
        const widget = k.callout
          ? new Label(calloutName(k.callout))
          : k.list
            ? new Marker(k.list.task ? 'task' : k.list.ordered ? 'number' : 'bullet', k.list.marker, k.list.done === true, state.readOnly)
            : undefined
        const d = Decoration.replace(widget ? { widget } : {}).range(l.from, start)
        deco.push(d)
        atomic.push(d)
      }
    }
  }
  return { deco: Decoration.set(deco, true), atomic: Decoration.set(atomic, true) }
}

/** Only web and mail addresses are ever opened. "www." is the web. */
export function safeUrl(raw: string): string | null {
  const url = /^www\./i.test(raw) ? `https://${raw}` : raw
  return /^(https?:\/\/|mailto:)\S+$/i.test(url) ? url : null
}

const preview = ViewPlugin.fromClass(
  class {
    deco: DecorationSet
    atomic: DecorationSet
    pressing = false
    readonly up: () => void
    constructor(view: EditorView) {
      ;({ deco: this.deco, atomic: this.atomic } = build(view))
      this.up = () => {
        if (!this.pressing) return
        this.pressing = false
        view.dispatch({ effects: refresh.of(null) })
      }
      window.addEventListener('mouseup', this.up)
    }
    update(u: ViewUpdate) {
      const forced = u.docChanged || u.viewportChanged || u.transactions.some((t) => t.effects.some((e) => e.is(refresh))) || syntaxTree(u.startState) !== syntaxTree(u.state) || u.startState.readOnly !== u.state.readOnly
      // Showing marks under a pressed mouse would move the text being selected, so it waits for the release.
      if (!forced && (this.pressing || !(u.selectionSet || u.startState.field(focused) !== u.state.field(focused)))) return
      ;({ deco: this.deco, atomic: this.atomic } = build(u.view))
    }
    destroy() {
      window.removeEventListener('mouseup', this.up)
    }
  },
  {
    decorations: (v) => v.deco,
    provide: (p) => EditorView.atomicRanges.of((view) => view.plugin(p)?.atomic ?? Decoration.none),
    eventHandlers: {
      mousedown(e) {
        if (e.button === 0) this.pressing = true
      },
    },
  },
)

export const livePreview: Extension = [focused, EditorView.focusChangeEffect.of((_s, on) => setFocus.of(on)), blocks, preview]
