import { memo, type CSSProperties, type FocusEvent, type KeyboardEvent } from 'react'
import { cn } from '@/lib/cn'
import { STICKY_PAD } from './board'
import { MAX_TEXT, type PageObject } from './objects'

interface Props {
  objects: PageObject[]
  urls: Record<string, string>
  editing: string | null
  readOnly: boolean
  onType: (id: string, text: string, height: number) => void
  onDone: (id: string) => void
  onPick: (id: string) => void
  onEdit: (id: string) => void
}

/** A whiteboard's notes, text and pictures, laid out in board units; the layer they sit on carries the view. */
export const BoardThings = memo(
  function BoardThings({ objects, urls, editing, readOnly, onType, onDone, onPick, onEdit }: Props) {
    return objects.map((o) => {
      const at: CSSProperties = { left: o.x, top: o.y, width: o.w }
      const keys = {
        tabIndex: 0,
        role: 'group',
        'data-id': o.id,
        // Reached with Tab: it is picked, so the keys for moving and deleting work on it.
        onFocus: (e: FocusEvent<HTMLElement>) => {
          if (!readOnly && e.target === e.currentTarget && e.currentTarget.matches(':focus-visible')) onPick(o.id)
        },
        onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
          if (e.key !== 'Enter' || e.target !== e.currentTarget || o.kind !== 'text' || readOnly) return
          e.preventDefault()
          onEdit(o.id)
        },
      }
      if (o.kind === 'image')
        return (
          <div key={o.id} {...keys} aria-label={o.alt || 'Picture'} className="brd-thing brd-picture" style={{ ...at, height: o.h }}>
            {urls[o.asset] ? <img src={urls[o.asset]} alt="" draggable={false} /> : null}
          </div>
        )
      const on = editing === o.id
      return (
        <div
          key={o.id}
          {...keys}
          aria-label={`${o.fill ? 'Sticky note' : 'Text'}: ${o.text.slice(0, 80) || 'empty'}`}
          className={cn('brd-thing brd-text', o.fill && 'brd-sticky', on && 'is-on')}
          style={{
            ...at,
            fontSize: o.size,
            color: o.color,
            fontWeight: o.bold ? 700 : undefined,
            fontStyle: o.italic ? 'italic' : undefined,
            textAlign: o.align,
            ...(o.fill ? { backgroundColor: o.fill, minHeight: o.w, padding: STICKY_PAD } : {}),
          }}
        >
          <div>
            {/* The words themselves make the room the field is typed in, so it grows in every browser. */}
            <p aria-hidden={on || undefined}>{`${o.text}​`}</p>
            {on ? (
              <textarea
                autoFocus
                aria-label={o.fill ? 'Sticky note text' : 'Text'}
                value={o.text}
                maxLength={MAX_TEXT}
                onFocus={(e) => e.currentTarget.setSelectionRange(o.text.length, o.text.length)}
                onChange={(e) => {
                  const el = e.currentTarget
                  // Measured with the new words in it, so the note's height is kept with them.
                  el.previousElementSibling!.firstChild!.nodeValue = `${el.value}​`
                  onType(o.id, el.value, el.closest<HTMLElement>('.brd-thing')!.offsetHeight)
                }}
                onBlur={() => onDone(o.id)}
              />
            ) : null}
          </div>
        </div>
      )
    })
  },
  // The handlers read the board as it is when they run, so a new one is no reason to draw everything again.
  (a, b) => a.objects === b.objects && a.urls === b.urls && a.editing === b.editing && a.readOnly === b.readOnly,
)
