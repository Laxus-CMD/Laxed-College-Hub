import { useEffect, useLayoutEffect, useRef } from 'react'
import { MAX_NOTE_CHARS } from '@/sync/doc'
import type { NoteEditorProps } from './editor/NoteEditor'

export type EditorProps = NoteEditorProps & {
  /** The text box itself, for putting the cursor in it. Only this editor has one. */
  textRef?: (el: HTMLTextAreaElement | null) => void
}

/**
 * The note as one ordinary text box: the student's choice, and what opens when the full editor cannot
 * load. It edits the same text, so switching either way changes nothing.
 */
export function PlainEditor({ body, readOnly, onChange, onEscape, onLeaveUp, textRef }: EditorProps) {
  const el = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const t = el.current
    if (!t) return
    t.style.height = '0'
    t.style.height = `${t.scrollHeight}px`
  }, [body])
  useEffect(() => {
    textRef?.(el.current)
    return () => textRef?.(null)
    // Once, when it appears: the box is the same one for as long as the note is open.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <textarea
      ref={el}
      aria-label="Note text"
      value={body}
      readOnly={readOnly}
      maxLength={MAX_NOTE_CHARS}
      placeholder="Start writing"
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onEscape()
        else if (e.key === 'ArrowUp' && e.currentTarget.selectionEnd === 0) onLeaveUp()
      }}
      className="block min-h-[60vh] w-full resize-none overflow-hidden bg-transparent pb-[30vh] text-[16.5px] leading-[1.65] outline-none placeholder:text-faint"
    />
  )
}
