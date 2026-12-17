import { syntaxTree } from '@codemirror/language'
import { StateField, type EditorState, type Extension } from '@codemirror/state'
import { EditorView, showTooltip, type Tooltip } from '@codemirror/view'
import { Bold, Code, Highlighter, Italic, Link, Strikethrough } from 'lucide-react'
import { createRoot } from 'react-dom/client'
import { hasPhrase, insertLink, togglePhrase, type Phrase } from './commands'
import { safeUrl, touched } from './live'

/** Opens what a link points at. `wiki` is the title of another note. */
export type LinkTarget = { href: string } | { wiki: string }
export type OpenLink = (target: LinkTarget) => void

const mod = typeof navigator !== 'undefined' && /Mac|iP(hone|ad|od)/.test(navigator.platform) ? '⌘' : 'Ctrl+'
const BUTTONS: { phrase: Phrase; label: string; key: string; icon: typeof Bold }[] = [
  { phrase: 'bold', label: 'Bold', key: 'B', icon: Bold },
  { phrase: 'italic', label: 'Italic', key: 'I', icon: Italic },
  { phrase: 'mark', label: 'Highlight', key: 'Shift+H', icon: Highlighter },
  { phrase: 'strike', label: 'Strikethrough', key: 'Shift+X', icon: Strikethrough },
  { phrase: 'code', label: 'Code', key: 'E', icon: Code },
]

function Toolbar({ view }: { view: EditorView }) {
  return (
    <>
      {BUTTONS.map(({ phrase, label, key, icon: Icon }) => (
        <button
          key={phrase}
          type="button"
          tabIndex={-1}
          aria-label={label}
          aria-pressed={hasPhrase(view.state, phrase)}
          title={`${label} (${mod}${key})`}
          onClick={() => togglePhrase(phrase)(view)}
        >
          <Icon aria-hidden="true" />
        </button>
      ))}
      <button type="button" tabIndex={-1} aria-label="Link" title={`Link (${mod}K)`} onClick={() => insertLink(view)}>
        <Link aria-hidden="true" />
      </button>
    </>
  )
}

/** Appears over selected words, only where there is a mouse: a phone shows its own menu there and has the bar above the keyboard. */
function toolbar(state: EditorState): Tooltip | null {
  const { from, to } = state.selection.main
  if (from === to || !touched(state, from, to) || !state.sliceDoc(from, Math.min(to, from + 2000)).trim()) return null
  if (typeof window.matchMedia !== 'function' || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return null
  return {
    pos: from,
    above: true,
    create(view) {
      const dom = document.createElement('div')
      dom.className = 'nt-toolbar'
      dom.setAttribute('role', 'toolbar')
      dom.setAttribute('aria-label', 'Format')
      // A press here must not take the selection away from the text.
      dom.addEventListener('mousedown', (e) => e.preventDefault())
      const root = createRoot(dom)
      root.render(<Toolbar view={view} />)
      return {
        dom,
        update: (u) => {
          if (u.docChanged || u.selectionSet) root.render(<Toolbar view={view} />)
        },
        // After this update: React will not take a root down while something is rendering.
        destroy: () => void setTimeout(() => root.unmount()),
      }
    },
  }
}

export function linkAt(state: EditorState, pos: number): { from: number; to: number; target: LinkTarget } | null {
  for (const side of [1, -1] as const)
    for (let n: ReturnType<typeof syntaxTree>['topNode'] | null = syntaxTree(state).resolveInner(pos, side); n; n = n.parent) {
      if (n.name === 'WikiLink') return { from: n.from, to: n.to, target: { wiki: state.sliceDoc(n.from + 2, n.to - 2) } }
      const url = n.name === 'Link' ? n.getChild('URL') : n.name === 'URL' && n.parent?.name !== 'Link' ? n : null
      const href = url && safeUrl(state.sliceDoc(url.from, url.to))
      if (href) return { from: n.from, to: n.to, target: { href } }
    }
  return null
}

function linkCard(state: EditorState, open: OpenLink): Tooltip | null {
  const { main } = state.selection
  if (!main.empty || !touched(state, main.head, main.head)) return null
  const link = linkAt(state, main.head)
  if (!link) return null
  const { target } = link
  const text = 'wiki' in target ? target.wiki : target.href.replace(/^(https?:\/\/(www\.)?|mailto:)/, '').replace(/\/$/, '')
  return {
    pos: link.from,
    above: false,
    create() {
      const dom = document.createElement('div')
      dom.className = 'nt-link-card'
      const button = document.createElement('button')
      button.type = 'button'
      button.tabIndex = -1
      button.textContent = `Open ${text.length > 48 ? `${text.slice(0, 47)}…` : text}`
      button.addEventListener('mousedown', (e) => e.preventDefault())
      button.addEventListener('click', () => open(target))
      dom.append(button)
      return { dom }
    },
  }
}

/** The toolbar over a selection, and the "Open" button under a link the cursor is in. */
export function floating(open: OpenLink): Extension {
  const keyOf = (t: Tooltip | null, s: EditorState) =>
    !t ? '' : t.above ? `bar:${t.pos}` : `link:${t.pos}:${JSON.stringify(linkAt(s, s.selection.main.head)?.target)}`
  const field = StateField.define<{ tip: Tooltip | null; key: string }>({
    create: () => ({ tip: null, key: '' }),
    update(value, tr) {
      if (!tr.docChanged && !tr.selection && !tr.effects.length) return value
      const tip = toolbar(tr.state) ?? linkCard(tr.state, open)
      const key = keyOf(tip, tr.state)
      // The same card in the same place is kept, so it does not blink with every key.
      return key === value.key ? value : { tip, key }
    },
    provide: (f) => showTooltip.from(f, (v) => v.tip),
  })
  return [
    field,
    EditorView.domEventHandlers({
      mousedown(e, view) {
        if (!(e.metaKey || e.ctrlKey || view.state.readOnly) || e.button !== 0) return false
        const el = (e.target as HTMLElement).closest<HTMLElement>('.nt-link')
        if (!el || !view.contentDOM.contains(el)) return false
        e.preventDefault()
        if (el.dataset.wiki !== undefined) open({ wiki: el.dataset.wiki })
        else if (el.dataset.href) open({ href: el.dataset.href })
        return true
      },
    }),
  ]
}
