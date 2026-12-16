import { undo } from '@codemirror/commands'
import { forceParsing, syntaxTree } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_NOTE_CHARS } from '@/sync/doc'
import { backspace, enter, indent, insertLink, newRow, nextCell, outdent, setLines, styleAt, togglePhrase, toggleTask } from './commands'
import { noteLanguage } from './language'
import NoteEditor, { type NoteEditorProps } from './NoteEditor'
import { htmlToMarkdown, markdownToHtml } from './richText'

// jsdom has no layout; CodeMirror only needs these to exist.
const noRects = () => [] as unknown as DOMRectList
Range.prototype.getClientRects = noRects
Range.prototype.getBoundingClientRect = () => new DOMRect()

/** `|` is the cursor; two of them are a selection. */
function at(text: string): EditorState {
  const a = text.indexOf('|')
  const b = text.indexOf('|', a + 1)
  const doc = text.replace(/\|/g, '')
  return EditorState.create({ doc, selection: b < 0 ? { anchor: a } : { anchor: a, head: b - 1 }, extensions: [noteLanguage] })
}
function show(state: EditorState): string {
  const { from, to } = state.selection.main
  const s = state.doc.toString()
  return from === to ? `${s.slice(0, from)}|${s.slice(from)}` : `${s.slice(0, from)}|${s.slice(from, to)}|${s.slice(to)}`
}
function run(text: string, command: (t: { state: EditorState; dispatch: (tr: { state: EditorState }) => void }) => boolean): string {
  let state = at(text)
  command({ state, dispatch: (tr) => (state = tr.state) })
  return show(state)
}

describe('keys in lists', () => {
  it('continues a list, and leaves it on an empty item', () => {
    expect(run('- one|', enter)).toBe('- one\n- |')
    expect(run('- [x] one|', enter)).toBe('- [x] one\n- [ ] |')
    expect(run('- one\n- |', enter)).toBe('- one\n|')
    expect(run('- one\n  - |', enter)).toBe('- one\n- |')
    expect(run('> said|', enter)).toBe('> said\n> |')
    expect(run('- on|e', enter)).toBe('- on\n- |e')
  })

  it('keeps numbers in order when an item is added in the middle', () => {
    expect(run('1. a|\n2. b\n3. c', enter)).toBe('1. a\n2. |\n3. b\n4. c')
    expect(run('1. a|\n   - x\n2. b', enter)).toBe('1. a\n2. |\n   - x\n3. b')
  })

  it('nests under the item above with everything below it, and back', () => {
    expect(run('- a\n- b|\n  - c', indent)).toBe('- a\n  - b|\n    - c')
    expect(run('1. a\n2. b|', indent)).toBe('1. a\n   2. b|')
    expect(run('- a|', indent)).toBe('- a|')
    expect(run('- a\n  - b|', outdent)).toBe('- a\n- b|')
  })

  it('makes a line plain with Backspace at its start, and keeps the words', () => {
    expect(run('- |one', backspace)).toBe('|one')
    expect(run('## |Title', backspace)).toBe('|Title')
    expect(run('- [ ] |one', backspace)).toBe('|one')
    expect(run('- o|ne', backspace)).toBe('- o|ne')
  })

  it('leaves code alone', () => {
    expect(run('```\n- a|\n```', enter)).toBe('```\n- a|\n```')
    expect(run('```|', enter)).toBe('```\n|\n```')
  })
})

describe('formatting', () => {
  it('turns bold on and off for the word or the selection', () => {
    expect(run('a wo|rd', togglePhrase('bold'))).toBe('a **wo|rd**')
    expect(run('a **wo|rd**', togglePhrase('bold'))).toBe('a wo|rd')
    expect(run('a |two words| b', togglePhrase('mark'))).toBe('a ==|two words|== b')
    expect(run('a |two | b', togglePhrase('bold'))).toBe('a **|two|**  b')
    expect(run('|- one\n- two|', togglePhrase('bold'))).toContain('- **one')
  })

  it('changes what a line is without touching its words', () => {
    expect(run('one|', setLines('h2'))).toBe('## one|')
    expect(run('## one|', setLines('h2'))).toBe('one|')
    expect(run('|a\nb|', setLines('number'))).toBe('1. |a\n2. b|')
    expect(run('- a|', setLines('task'))).toBe('- [ ] a|')
    expect(styleAt(at('1. a|'))).toBe('number')
  })
})

describe('tables', () => {
  it('moves by cell, lines the columns up, and adds a row at the end', () => {
    const t = '|Case|T|\n|---|---|\n|Best|1|'
    // The helper uses | for the cursor, so place it by hand.
    let state = EditorState.create({ doc: t, selection: { anchor: 3 }, extensions: [noteLanguage] })
    const go = (c: typeof nextCell) => c({ state, dispatch: (tr) => (state = tr.state) })
    go(nextCell)
    expect(state.doc.toString()).toBe('| Case | T   |\n| ---- | --- |\n| Best | 1   |')
    expect(state.sliceDoc(state.selection.main.from, state.selection.main.to)).toBe('T')
    go(nextCell)
    expect(state.sliceDoc(state.selection.main.from, state.selection.main.to)).toBe('Best')
    go(nextCell)
    go(nextCell)
    expect(state.doc.lines).toBe(4)
    go(newRow)
    expect(state.doc.lines).toBe(4)
    expect(state.doc.line(4).text).toBe('')
  })
})

describe('moving text between apps', () => {
  it('keeps the structure of pasted text and drops the rest', () => {
    const html =
      '<b id="docs-internal-guid-1" style="font-weight:normal"><h2><span style="font-weight:400">Heaps</span></h2><p>A <span style="font-weight:700">complete</span> tree.</p><ul><li><p>max</p><ul><li><p>root</p></li></ul></li><li>min</li></ul></b>'
    expect(htmlToMarkdown(html, 'x')).toBe('## Heaps\n\nA **complete** tree.\n\n- max\n  - root\n- min')
    expect(htmlToMarkdown('<table><tr><th>a</th><th>b|c</th></tr><tr><td>1</td><td>2</td></tr></table>', 'x')).toBe('| a | b\\|c |\n| --- | --- |\n| 1 | 2 |')
    expect(htmlToMarkdown('<span>plain</span>', 'plain')).toBeNull()
  })

  it('never keeps scripts, unsafe links or pictures', () => {
    const md = htmlToMarkdown('<p><b>a</b><script>alert(1)</script><img src="https://x.test/p.gif"><a href="javascript:alert(1)">b</a> <a href="https://ok.test/">c</a></p>', 'x')
    expect(md).toBe('**a**b [c](https://ok.test/)')
  })

  it('escapes what a student typed when copying out', () => {
    expect(markdownToHtml('# <img src=x onerror=alert(1)>')).toBe('<h1>&lt;img src=x onerror=alert(1)&gt;</h1>')
  })
})

describe('the grammar', () => {
  it('keeps prices, comparisons and plain brackets as text, and knows math and links to notes', () => {
    const names = (doc: string) => {
      const out: string[] = []
      syntaxTree(EditorState.create({ doc, extensions: [noteLanguage] })).iterate({ enter: (n) => void out.push(n.name) })
      return out
    }
    expect(names('It was $5 and then $10')).not.toContain('InlineMath')
    expect(names('if a == b and b == c')).not.toContain('Highlight')
    expect(names('so $a_1 + b_1$ holds')).toContain('InlineMath')
    expect(names('so $a_1 + b_1$ holds')).not.toContain('Emphasis')
    expect(names('see [[Limits]] #exam')).toEqual(expect.arrayContaining(['WikiLink', 'Tag']))
    expect(names('text\n- ')).not.toContain('SetextHeading2')
    expect(names('$$\nx\n$$')).toContain('BlockMath')
  })
})

describe('the editor', () => {
  let view: EditorView | null = null
  const props = (over: Partial<NoteEditorProps> = {}): NoteEditorProps => ({
    id: 'n1',
    owner: 'guest',
    body: 'one',
    readOnly: false,
    index: { titles: () => [], tags: () => [] },
    onChange: vi.fn(),
    onOpen: vi.fn(),
    onLeaveUp: vi.fn(),
    onEscape: vi.fn(),
    onFindNote: vi.fn(),
    onNotice: vi.fn(),
    onReady: (v) => (view = v ?? view),
    ...over,
  })
  const type = (insert: string, from = view!.state.doc.length) => act(() => view!.dispatch({ changes: { from, insert }, userEvent: 'input.type' }))

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    localStorage.clear()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('never writes a note that was only opened, whatever is in it', () => {
    const bodies = ['a\r\nb\r\n', '* star\n+ plus\n\n\n  trailing  \n', '| a|b |\n|-|-|\n|1|', '<b>html</b>\n\ttab\n', '$$\nopen', '``` js\nx']
    bodies.forEach((body, i) => {
      const p = props({ id: `r${i}`, body })
      const { unmount } = render(<NoteEditor {...p} />)
      unmount()
      expect(p.onChange).not.toHaveBeenCalled()
    })
  })

  it('saves shortly after typing stops, and at once when it closes', () => {
    const p = props()
    const { unmount } = render(<NoteEditor {...p} />)
    type(' two')
    expect(p.onChange).not.toHaveBeenCalled()
    vi.advanceTimersByTime(250)
    expect(p.onChange).toHaveBeenLastCalledWith('one two')
    type(' three')
    unmount()
    expect(p.onChange).toHaveBeenLastCalledWith('one two three')
  })

  it('saves at least every second while typing without a pause', () => {
    const p = props()
    render(<NoteEditor {...p} />)
    for (let i = 0; i < 12; i++) {
      type('x')
      vi.advanceTimersByTime(100)
    }
    expect(p.onChange).toHaveBeenCalled()
  })

  it('saves before the page is hidden or closed', () => {
    const p = props()
    render(<NoteEditor {...p} />)
    type('!')
    window.dispatchEvent(new Event('pagehide'))
    expect(p.onChange).toHaveBeenLastCalledWith('one!')
  })

  it('takes a change from another device without losing the cursor or what was just typed', () => {
    const p = props({ body: 'alpha beta' })
    const { rerender } = render(<NoteEditor {...p} />)
    act(() => view!.dispatch({ selection: { anchor: 10 } }))
    type(' mine')
    rerender(<NoteEditor {...p} body="NEW alpha beta" />)
    expect(view!.state.doc.toString()).toBe('NEW alpha beta mine')
    expect(p.onChange).toHaveBeenLastCalledWith('NEW alpha beta mine')
    // Undo takes back the student's own words, never the other device's.
    act(() => void undo(view!))
    expect(view!.state.doc.toString()).toBe('NEW alpha beta')
  })

  it('remembers undo when coming back to a note, but not for someone else', () => {
    const p = props({ id: 'h1' })
    const first = render(<NoteEditor {...p} />)
    type(' more')
    first.unmount()
    const again = render(<NoteEditor {...p} body="one more" />)
    act(() => void undo(view!))
    expect(view!.state.doc.toString()).toBe('one')
    again.unmount()
    render(<NoteEditor {...p} owner="u-2" body="one" />)
    expect(undo(view!)).toBe(false)
  })

  it('stops at the size limit and says so', async () => {
    const p = props({ body: 'x'.repeat(MAX_NOTE_CHARS) })
    render(<NoteEditor {...p} />)
    type('y')
    await Promise.resolve()
    expect(view!.state.doc.length).toBe(MAX_NOTE_CHARS)
    expect(p.onNotice).toHaveBeenCalledOnce()
  })

  it('does not change a note that is only being read', () => {
    const p = props({ body: '- [ ] a', readOnly: true })
    render(<NoteEditor {...p} />)
    expect(toggleTask(view!, 0)).toBe(false)
    expect(togglePhrase('bold')(view!)).toBe(false)
  })

  it('ticks a box and links a selection', () => {
    const p = props({ body: '- [ ] read ch. 3' })
    render(<NoteEditor {...p} />)
    act(() => void toggleTask(view!, 0))
    expect(view!.state.doc.toString()).toBe('- [x] read ch. 3')
    act(() => view!.dispatch({ selection: { anchor: 6, head: 10 } }))
    act(() => void insertLink(view!, 'https://example.com'))
    expect(view!.state.doc.toString()).toBe('- [x] [read](https://example.com) ch. 3')
  })

  it('draws lists, headings, tables and equations instead of their symbols', () => {
    render(<NoteEditor {...props({ body: '# Title\n- [x] done\n\n| a | b |\n| --- | --- |\n| 1 | **2** |\n\n$$x^2$$\n' })} />)
    forceParsing(view!, view!.state.doc.length)
    const { contentDOM } = view!
    expect(contentDOM.querySelector('.nt-h1')?.textContent).toBe('Title')
    expect(contentDOM.querySelector('[role=checkbox]')).toHaveAttribute('aria-checked', 'true')
    expect(contentDOM.querySelector('td strong')?.textContent).toBe('2')
    expect(contentDOM.querySelector('.nt-math-block')).toBeInTheDocument()
  })
})
