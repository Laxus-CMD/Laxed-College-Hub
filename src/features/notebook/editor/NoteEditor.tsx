import { closeCompletion, completionStatus } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyField, historyKeymap } from '@codemirror/commands'
import { searchKeymap } from '@codemirror/search'
import { Compartment, EditorSelection, EditorState, Prec, Transaction, type ChangeSet, type Extension } from '@codemirror/state'
import { dropCursor, EditorView, keymap, placeholder } from '@codemirror/view'
import { useEffect, useEffectEvent, useRef } from 'react'
import { onFlush } from '@/lib/unsaved'
import { MAX_NOTE_CHARS } from '@/sync/doc'
import { backspace, clampToText, enter, indent, insertLink, left, newRow, nextCell, outdent, previousCell, setLines, togglePhrase, toggleTask } from './commands'
import { find } from './find'
import { floating, type LinkTarget } from './floating'
import { noteLanguage } from './language'
import { isLiteral } from './lines'
import { livePreview } from './live'
import { htmlToMarkdown, markdownToHtml } from './richText'
import { difference, historyOf, placeOf, saveHistory, savePlace, unixLines } from './session'
import { suggestions, type NoteIndex } from './suggest'
import './editor.css'

export interface NoteEditorProps {
  id: string
  /** Whose note it is. Undo is never carried from one account to another. */
  owner: string
  body: string
  readOnly: boolean
  index: NoteIndex
  onChange: (body: string) => void
  /** The stored text right now, which can be newer than `body`. */
  stored?: () => string | undefined
  onOpen: (target: LinkTarget) => void
  /** The cursor went up past the first line. */
  onLeaveUp: () => void
  onEscape: () => void
  /** Ctrl+K with nothing selected. */
  onFindNote: () => void
  onNotice: (message: string) => void
  onReady: (view: EditorView | null) => void
  /** The text, the cursor or the focus changed. For controls that show what the cursor is in. */
  onMove?: () => void
}

/** Saved this long after the last key, and at least this often while typing without a pause. */
const PAUSE = 200
const AT_MOST = 1000

/** Marks text copied from a note, so pasting it into another keeps it letter for letter. */
const OWN = 'application/x-college-hub-note'
const webLink = /^(https?:\/\/|www\.)\S+$/i

export default function NoteEditor(props: NoteEditorProps) {
  const { id, owner, body, readOnly } = props
  const host = useRef<HTMLDivElement>(null)
  const live = useRef<{ view: EditorView; saved: string; pending: ChangeSet | null; access: Compartment; flush: () => void } | null>(null)
  const change = useEffectEvent((text: string) => props.onChange(text))
  const stored = useEffectEvent(() => props.stored?.())
  const ready = useEffectEvent((view: EditorView | null) => props.onReady(view))
  const open = useEffectEvent((t: LinkTarget) => props.onOpen(t))
  const leaveUp = useEffectEvent(() => props.onLeaveUp())
  const escape = useEffectEvent(() => props.onEscape())
  const findNote = useEffectEvent(() => props.onFindNote())
  const notice = useEffectEvent((m: string) => props.onNotice(m))
  const move = useEffectEvent(() => props.onMove?.())
  const start = useEffectEvent(() => ({ text: unixLines(body), locked: readOnly }))
  const index = useEffectEvent(() => props.index)

  useEffect(() => {
    const { text, locked } = start()
    const access = new Compartment()
    let timer: number | undefined
    let firstUnsaved = 0

    const flush = () => {
      window.clearTimeout(timer)
      const l = live.current
      if (!l?.pending) return
      // The note changed underneath: only what was typed goes in, never this whole older text over it.
      const now = stored()
      if (now !== undefined) takeIn(l, unixLines(now))
      l.pending = null
      firstUnsaved = 0
      l.saved = l.view.state.doc.toString()
      change(l.saved)
    }

    const extensions: Extension[] = [
      access.of(accessFor(locked)),
      history(),
      dropCursor(),
      noteLanguage,
      livePreview,
      find,
      suggestions({ titles: () => index().titles(), tags: () => index().tags() }),
      floating((t) => open(t)),
      placeholder('Start writing, or type / for more'),
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({ 'aria-label': 'Note text', spellcheck: 'true', autocorrect: 'on', autocapitalize: 'sentences' }),
      // Room for the bar above a phone's keyboard, and so the line being written is never at the very edge.
      EditorView.scrollMargins.of(() => ({ top: 72, bottom: 96 })),
      Prec.high(
        keymap.of([
          { key: 'Enter', run: (v) => completionStatus(v.state) !== 'active' && (newRow(v) || enter(v)) },
          {
            key: 'Tab',
            run: (v) => completionStatus(v.state) !== 'active' && (nextCell(v) || indent(v) || codeTab(v)),
            shift: (v) => previousCell(v) || outdent(v),
          },
          { key: 'Backspace', run: backspace },
          { key: 'ArrowLeft', run: left },
          {
            key: 'ArrowUp',
            run: (v) => {
              if (completionStatus(v.state) === 'active' || !atTop(v)) return false
              leaveUp()
              return true
            },
          },
          { key: 'Mod-b', run: togglePhrase('bold') },
          { key: 'Mod-i', run: togglePhrase('italic') },
          { key: 'Mod-e', run: togglePhrase('code') },
          { key: 'Mod-Shift-h', run: togglePhrase('mark') },
          { key: 'Mod-Shift-x', run: togglePhrase('strike') },
          {
            key: 'Mod-k',
            run: (v) => {
              if (!v.state.selection.main.empty) return insertLink(v)
              findNote()
              return true
            },
          },
          { key: 'Mod-Alt-1', run: setLines('h1') },
          { key: 'Mod-Alt-2', run: setLines('h2') },
          { key: 'Mod-Alt-3', run: setLines('h3') },
          { key: 'Mod-Alt-0', run: setLines('text') },
          { key: 'Mod-Shift-7', run: setLines('number') },
          { key: 'Mod-Shift-8', run: setLines('bullet') },
          { key: 'Mod-Shift-9', run: setLines('task') },
          { key: 'Mod-Enter', run: (v) => toggleTask(v) },
          {
            // Saving is automatic. The habit still works, and the browser's "save page" window stays away.
            key: 'Mod-s',
            run: () => {
              flush()
              return true
            },
          },
          {
            key: 'Escape',
            run: (v) => {
              if (!closeCompletion(v)) escape()
              return true
            },
          },
        ]),
      ),
      keymap.of([...searchKeymap.filter((b) => b.key !== 'Mod-Alt-g' && b.key !== 'Alt-g'), ...historyKeymap, ...defaultKeymap]),
      EditorState.transactionFilter.of((tr) => {
        if (tr.docChanged && !tr.annotation(Transaction.remote) && tr.newDoc.length > MAX_NOTE_CHARS && tr.newDoc.length > tr.startState.doc.length) {
          queueMicrotask(() => notice('This note is full. Continue in a new one.'))
          return []
        }
        // The drawn start of a line is not a place for the cursor.
        if (!tr.docChanged && tr.selection && tr.isUserEvent('select')) {
          const { main } = tr.newSelection
          const head = main.empty ? clampToText(tr.startState, main.head) : main.head
          if (head !== main.head) return [tr, { selection: EditorSelection.cursor(head), sequential: true }]
        }
        return tr
      }),
      // "[] " makes a box, as it does in other apps.
      EditorView.inputHandler.of((v, from, to, typed) => {
        if (typed !== ' ' || from !== to || v.state.readOnly) return false
        const line = v.state.doc.lineAt(from)
        const m = /^(\s*)(?:[-*+] )?\[ ?\]$/.exec(line.text.slice(0, from - line.from))
        if (!m || isLiteral(v.state, from)) return false
        const insert = `${m[1]}- [ ] `
        v.dispatch({ changes: { from: line.from, to: from, insert }, selection: { anchor: line.from + insert.length }, userEvent: 'input.type' })
        return true
      }),
      EditorView.domEventHandlers({
        mousedown(e, v) {
          const box = (e.target as HTMLElement).closest('.nt-box')
          if (!box || e.button !== 0) return false
          e.preventDefault()
          toggleTask(v, v.posAtDOM(box))
          return true
        },
        paste(e, v) {
          const data = e.clipboardData
          if (!data || v.state.readOnly) return false
          const plain = data.getData('text/plain')
          const { main } = v.state.selection
          if (!main.empty && webLink.test(plain.trim()) && insertLink(v, plain.trim())) {
            e.preventDefault()
            return true
          }
          const rich = data.getData('text/html')
          if (!plain && !rich && data.files.length) {
            e.preventDefault()
            notice('Typed notes hold text. A handwritten notebook can hold pictures.')
            return true
          }
          if (!rich || data.getData(OWN) || isLiteral(v.state, main.from)) return false
          const md = htmlToMarkdown(rich, plain)
          if (md === null) return false
          e.preventDefault()
          v.dispatch(v.state.replaceSelection(md), { userEvent: 'input.paste', scrollIntoView: true })
          return true
        },
        copy: (e, v) => richCopy(e, v, false),
        cut: (e, v) => richCopy(e, v, true),
        blur: () => flush(),
      }),
      EditorView.updateListener.of((u) => {
        if (u.docChanged || u.selectionSet || u.focusChanged) move()
        const l = live.current
        if (!u.docChanged || !l || u.transactions.every((t) => t.annotation(Transaction.remote))) return
        l.pending = l.pending ? l.pending.compose(u.changes) : u.changes
        const now = Date.now()
        firstUnsaved ||= now
        window.clearTimeout(timer)
        timer = window.setTimeout(flush, Math.max(0, Math.min(PAUSE, firstUnsaved + AT_MOST - now)))
      }),
    ]

    const fresh = () => EditorState.create({ doc: text, selection: { anchor: Math.min(placeOf(id)?.c ?? 0, text.length) }, extensions })
    const json = historyOf(id, owner, text)
    let state: EditorState
    try {
      state = json ? EditorState.fromJSON(json, { extensions }, { history: historyField }) : fresh()
    } catch {
      state = fresh()
    }
    const view = new EditorView({ state, parent: host.current! })
    live.current = { view, saved: text, pending: null, access, flush }
    ready(view)

    // Before the page can go away, what was just typed goes to the store. First in line (capture), so the
    // sync engine, which writes its own copy on the same events, already has it.
    const hidden = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    const forget = onFlush(flush)
    window.addEventListener('pagehide', flush, true)
    document.addEventListener('visibilitychange', hidden, true)
    return () => {
      window.removeEventListener('pagehide', flush, true)
      document.removeEventListener('visibilitychange', hidden, true)
      flush()
      forget()
      saveHistory(id, owner, view.state.doc.toString(), view.state.toJSON({ history: historyField }))
      savePlace(id, { c: view.state.selection.main.head, s: view.dom.closest<HTMLElement>('[data-note-scroll]')?.scrollTop ?? 0 })
      ready(null)
      live.current = null
      view.destroy()
    }
  }, [id, owner])

  // The text changed somewhere else: another device, an undo, another tab.
  useEffect(() => {
    const l = live.current
    if (!l) return
    takeIn(l, unixLines(body))
    if (l.pending) l.flush()
  }, [body])

  useEffect(() => {
    const l = live.current
    l?.view.dispatch({ effects: l.access.reconfigure(accessFor(readOnly)) })
  }, [readOnly])

  return <div ref={host} className="nt-editor" />
}

/**
 * Brings a newer stored text into the editor. Only what differs is replaced, and anything typed in the
 * last moment stays, moved to where it now belongs.
 */
function takeIn(l: { view: EditorView; saved: string; pending: ChangeSet | null }, text: string): void {
  if (text === l.saved) return
  const remote = EditorState.create({ doc: l.saved }).changes(difference(l.saved, text))
  const changes = l.pending ? remote.map(l.pending) : remote
  l.pending = l.pending ? l.pending.map(remote, true) : null
  l.saved = text
  l.view.dispatch({ changes, annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)] })
}

const accessFor = (locked: boolean): Extension => [EditorState.readOnly.of(locked), EditorView.editable.of(!locked)]

/** On the first visual row of the note, so going up means going to the title. */
function atTop(view: EditorView): boolean {
  const { main } = view.state.selection
  if (!main.empty || view.state.doc.lineAt(main.head).number !== 1) return false
  const here = view.coordsAtPos(main.head)
  const first = view.coordsAtPos(clampToText(view.state, 0))
  return !here || !first || Math.abs(here.top - first.top) < 4
}

/** Two spaces in code. Elsewhere Tab adds nothing to the text; Escape leaves the note for the keyboard. */
function codeTab(view: EditorView): boolean {
  if (isLiteral(view.state, view.state.selection.main.head)) view.dispatch(view.state.replaceSelection('  '), { userEvent: 'input' })
  return true
}

/** Copies words as Markdown for another note, and as formatted text for everything else. */
function richCopy(e: ClipboardEvent, view: EditorView, cut: boolean): boolean {
  const { from, to, empty } = view.state.selection.main
  if (empty || !e.clipboardData || !view.contentDOM.contains(e.target as Node)) return false
  // Several lines chosen from the first word of a list item include its bullet.
  const line = view.state.doc.lineAt(from)
  const start = to > line.to && from === clampToText(view.state, line.from) ? line.from : from
  const text = view.state.sliceDoc(start, to)
  e.clipboardData.setData('text/plain', text)
  e.clipboardData.setData('text/html', markdownToHtml(text))
  e.clipboardData.setData(OWN, '1')
  e.preventDefault()
  if (cut && !view.state.readOnly) view.dispatch({ changes: { from: start, to }, userEvent: 'delete.cut', scrollIntoView: true })
  return true
}

