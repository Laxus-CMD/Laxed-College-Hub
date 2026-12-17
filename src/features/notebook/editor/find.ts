import { closeSearchPanel, findNext, findPrevious, getSearchQuery, search, SearchQuery, setSearchQuery } from '@codemirror/search'
import type { Extension } from '@codemirror/state'
import type { EditorView, Panel, ViewUpdate } from '@codemirror/view'

const LIMIT = 999

/** Find in this note. The browser's own find only sees the lines on screen of a long note, so Ctrl+F opens this. */
function panel(view: EditorView): Panel {
  const dom = document.createElement('div')
  dom.className = 'nt-find'
  dom.setAttribute('role', 'search')
  const input = document.createElement('input')
  input.type = 'text'
  input.placeholder = 'Find in note'
  input.setAttribute('aria-label', 'Find in note')
  input.setAttribute('main-field', 'true')
  input.value = getSearchQuery(view.state).search
  const count = document.createElement('span')
  count.className = 'nt-find-count'
  count.setAttribute('role', 'status')
  const button = (label: string, text: string, run: () => void) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = text
    b.setAttribute('aria-label', label)
    b.title = label
    b.addEventListener('click', run)
    return b
  }
  const close = () => {
    closeSearchPanel(view)
    view.focus()
  }
  const tally = () => {
    const q = getSearchQuery(view.state)
    if (!q.search) {
      count.textContent = ''
      return
    }
    const { main } = view.state.selection
    let total = 0
    let at = 0
    const cursor = q.getCursor(view.state)
    for (let m = cursor.next(); !m.done && total < LIMIT; m = cursor.next()) {
      total++
      if (m.value.from === main.from && m.value.to === main.to) at = total
    }
    count.textContent = total === 0 ? 'None' : at ? `${at} of ${total}` : `${total}${total === LIMIT ? '+' : ''}`
  }
  input.addEventListener('input', () => {
    view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: input.value, literal: true })) })
    if (input.value) findNext(view)
  })
  dom.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target === input) {
      e.preventDefault()
      ;(e.shiftKey ? findPrevious : findNext)(view)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close()
    }
  })
  dom.append(input, count, button('Previous', '↑', () => findPrevious(view)), button('Next', '↓', () => findNext(view)), button('Close find', '✕', close))
  return {
    dom,
    top: true,
    mount: () => {
      input.select()
      tally()
    },
    update: (u: ViewUpdate) => {
      if (u.docChanged || u.selectionSet || u.transactions.some((t) => t.effects.some((e) => e.is(setSearchQuery)))) tally()
    },
  }
}

export const find: Extension = search({ top: true, createPanel: panel, literal: true })
