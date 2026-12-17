import { redo, undo } from '@codemirror/commands'
import { startCompletion } from '@codemirror/autocomplete'
import type { EditorView } from '@codemirror/view'
import { Bold, Heading, Highlighter, IndentDecrease, IndentIncrease, List, ListChecks, Plus, Redo2, Undo2 } from 'lucide-react'
import { useEffect, useState, type ComponentType } from 'react'
import { createPortal } from 'react-dom'
import { hasPhrase, indent, outdent, setLines, styleAt, togglePhrase } from './editor/commands'

/** How much of the bottom of the window the keyboard covers. */
function useKeyboardInset(): number {
  const [inset, setInset] = useState(0)
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const update = () => setInset(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)))
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  }, [])
  return inset
}

/** Writing tools just above the keyboard, where the thumbs are. They scroll sideways; nothing hides in a second menu. */
export function PhoneBar({ view }: { view: EditorView }) {
  const inset = useKeyboardInset()
  const { state } = view
  const style = styleAt(state)
  const list = style === 'bullet' || style === 'task' || style === 'number'
  const insert = () => {
    const { from, to } = state.selection.main
    const line = state.doc.lineAt(from)
    const space = from > line.from && !/\s/.test(state.sliceDoc(from - 1, from)) ? ' ' : ''
    view.dispatch({ changes: { from, to, insert: `${space}/` }, selection: { anchor: from + space.length + 1 }, userEvent: 'input.type' })
    startCompletion(view)
  }
  const button = (label: string, Icon: ComponentType<{ className?: string }>, run: () => void, on?: boolean) => (
    <button key={label} type="button" aria-label={label} aria-pressed={on} onClick={run} className="grid h-11 min-w-11 shrink-0 cursor-pointer place-items-center rounded-xl text-muted active:bg-fill-strong aria-pressed:bg-accent/12 aria-pressed:text-accent">
      <Icon className="size-5" />
    </button>
  )
  return createPortal(
    <div
      role="toolbar"
      aria-label="Writing tools"
      // Keeps the keyboard up: a press here never takes the cursor out of the note.
      onMouseDown={(e) => e.preventDefault()}
      style={{ bottom: inset }}
      className="fixed inset-x-0 z-40 flex gap-0.5 overflow-x-auto border-t border-line bg-raised px-2 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {button('Insert', Plus, insert)}
      {button('Checklist', ListChecks, () => setLines('task')(view), style === 'task')}
      {button('Bulleted list', List, () => setLines('bullet')(view), style === 'bullet')}
      {button('Heading', Heading, () => setLines(style === 'h2' ? 'text' : 'h2')(view), style === 'h2')}
      {button('Bold', Bold, () => togglePhrase('bold')(view), hasPhrase(state, 'bold'))}
      {button('Highlight', Highlighter, () => togglePhrase('mark')(view), hasPhrase(state, 'mark'))}
      {list ? button('Move in', IndentIncrease, () => indent(view)) : null}
      {list ? button('Move out', IndentDecrease, () => outdent(view)) : null}
      {button('Undo', Undo2, () => undo(view))}
      {button('Redo', Redo2, () => redo(view))}
    </div>,
    document.body,
  )
}
