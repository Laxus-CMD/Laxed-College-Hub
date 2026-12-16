import { PenLine, Plus, Presentation } from 'lucide-react'
import { useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { closeOnPress, useModalFocus } from '@/components/ui/useModalFocus'
import { cn } from '@/lib/cn'
import type { Course, Note } from '@/types'
import { entryOfNote, matchNote, words, type Entry } from './model'

/** Ctrl+K: jump to any note by a few letters, or start one with that name. */
export function QuickFind({ notes, ink, courses, onOpen, onNew, onClose }: { notes: Note[]; ink: Entry[]; courses: Map<string, Course>; onOpen: (e: Entry) => void; onNew?: (title: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(0)
  const panel = useRef<HTMLDivElement>(null)
  const keys = useModalFocus(panel, onClose)
  const listId = useId()
  const name = query.trim()

  const found = useMemo(() => {
    const terms = words(query)
    if (!terms.length) return [...notes.map(entryOfNote), ...ink].sort((a, b) => b.at - a.at).slice(0, 8)
    const hits = notes.flatMap((n) => {
      const m = matchNote(n, courses.get(n.courseId ?? ''), terms)
      return m ? [{ e: entryOfNote(n), score: m.score }] : []
    })
    const pens = ink.filter((e) => terms.every((t) => e.title.toLowerCase().includes(t))).map((e) => ({ e, score: 2 }))
    return [...hits, ...pens]
      .sort((a, b) => b.score - a.score || b.e.at - a.e.at)
      .slice(0, 8)
      .map((h) => h.e)
  }, [query, notes, ink, courses])
  const create = onNew && name && !found.some((e) => e.title.toLowerCase() === name.toLowerCase())
  const count = found.length + (create ? 1 : 0)
  const choose = (i: number) => {
    const e = found[i]
    onClose()
    if (e) onOpen(e)
    else if (create) onNew(name)
  }

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-start justify-center p-3 pt-[max(12px,14dvh)]">
      <div className="absolute inset-0 bg-black/20 motion-safe:animate-[fade-in_120ms_ease-out] dark:bg-black/50" onMouseDown={closeOnPress(onClose)} aria-hidden="true" />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label="Find a note"
        onKeyDown={keys}
        className="relative w-full max-w-[540px] overflow-hidden rounded-2xl border border-line bg-raised shadow-pop motion-safe:animate-[pop-in_120ms_var(--ease-apple)] dark:border-line-strong"
      >
        <input
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={count ? `${listId}-${at}` : undefined}
          aria-label="Find a note"
          placeholder={onNew ? 'Find or start a note' : 'Find a note'}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setAt(0)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              if (count) setAt((at + (e.key === 'ArrowDown' ? 1 : -1) + count) % count)
            } else if (e.key === 'Enter' && count) {
              e.preventDefault()
              choose(at)
            }
          }}
          className="h-[54px] w-full bg-transparent px-5 text-[17px] outline-none focus-visible:outline-none placeholder:text-faint"
        />
        {count ? (
          <ul id={listId} role="listbox" aria-label="Notes" className="max-h-[50dvh] overflow-y-auto border-t border-line p-1.5">
            {found.map((e, i) => {
              const course = courses.get(e.courseId ?? '')
              return (
                <li key={e.id} id={`${listId}-${i}`} role="option" aria-selected={i === at} onPointerMove={() => setAt(i)} onClick={() => choose(i)} className={cn('flex min-h-10 cursor-pointer items-center gap-2.5 rounded-xl px-3.5 text-[15px] pointer-coarse:min-h-12', i === at && 'bg-fill-strong')}>
                  {e.doc?.kind === 'whiteboard' ? <Presentation className="size-3.5 shrink-0 text-faint" aria-hidden="true" /> : e.kind === 'ink' ? <PenLine className="size-3.5 shrink-0 text-faint" aria-hidden="true" /> : null}
                  <span className="min-w-0 flex-1 truncate">{e.title}</span>
                  {course ? <span className="text-xs text-faint">{course.code}</span> : null}
                </li>
              )
            })}
            {create ? (
              <li id={`${listId}-${found.length}`} role="option" aria-selected={at === found.length} onPointerMove={() => setAt(found.length)} onClick={() => choose(found.length)} className={cn('flex min-h-10 cursor-pointer items-center gap-2.5 rounded-xl px-3.5 text-[15px] text-accent pointer-coarse:min-h-12', at === found.length && 'bg-fill-strong')}>
                <Plus className="size-4 shrink-0" aria-hidden="true" />
                <span className="truncate">New note “{name}”</span>
              </li>
            ) : null}
          </ul>
        ) : null}
      </div>
    </div>,
    document.body,
  )
}
