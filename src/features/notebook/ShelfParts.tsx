import { Check, Ellipsis, Pin, Plus } from 'lucide-react'
import { useRef, useState, type CSSProperties, type DragEvent, type MouseEvent } from 'react'
import { Button, IconButton } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Input } from '@/components/ui/Field'
import type { PopoverAnchor } from '@/components/ui/placeNear'
import type { Db, DocKind, DocMeta } from '@/docs/db'
import { Preview } from '@/docs/Preview'
import { FOLDER_NAME_MAX } from '@/docs/registry'
import { cn } from '@/lib/cn'
import { plural } from '@/lib/time'
import { ago, editedAt, FOLDER_COLORS, type Folder } from './shelfModel'

const tint = (color: string) => ({ '--c': color }) as CSSProperties
/** What is being dragged, for a folder to know one of ours from a file. */
export const DRAGGED = 'application/x-college-hub-notebook'
const at = (e: MouseEvent): PopoverAnchor => {
  const { clientX: left, clientY: top, currentTarget } = e
  return left || top ? { getBoundingClientRect: () => ({ top, bottom: top, left, right: left }) } : (currentTarget as HTMLElement)
}

const BACK = 'M4 38V22a13 13 0 0 1 13-13h47c7 0 11 2 15 6l4 4c3 3 7 5 12 5h84a13 13 0 0 1 13 13v93a13 13 0 0 1-13 13H17a13 13 0 0 1-13-13z'

/** The first page of a notebook, or the whole of a whiteboard, as a small sheet. */
function Sheet({ db, doc, sharp }: { db: Db; doc: DocMeta; sharp?: boolean }) {
  return <Preview key={doc.updatedAt} db={db} docId={doc.id} pageId={doc.pageOrder[doc.current] ?? doc.pageOrder[0]} sharp={sharp} />
}

/** A folder with its latest notebooks looking out of it. Dropping a notebook on it files it there. */
export function FolderCard({ folder, db, now, onOpen, onMenu, onDrop }: { folder: Folder; db: Db | null; now: number; onOpen: () => void; onMenu?: (anchor: PopoverAnchor) => void; onDrop?: (docId: string) => void }) {
  const [over, setOver] = useState(false)
  const n = folder.docs.length
  const boards = folder.docs.filter((d) => d.kind === 'whiteboard').length
  const meta = [n - boards ? plural(n - boards, 'notebook') : '', boards ? plural(boards, 'whiteboard') : ''].filter(Boolean).join(' · ')
  const takes = (e: DragEvent) => !!onDrop && e.dataTransfer.types.includes(DRAGGED)
  return (
    <div
      className="fld"
      data-folder={folder.key}
      data-over={over || undefined}
      style={tint(folder.color)}
      onContextMenu={(e) => {
        if (!onMenu) return
        e.preventDefault()
        onMenu(at(e))
      }}
      onDragOver={(e) => {
        if (!takes(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        setOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(e) => {
        setOver(false)
        if (!takes(e)) return
        e.preventDefault()
        onDrop?.(e.dataTransfer.getData(DRAGGED))
      }}
    >
      <button type="button" className="fld-open" onClick={onOpen}>
        <span className="fld-art" aria-hidden="true">
          <svg viewBox="0 0 196 148" className="fld-back">
            <path d={BACK} />
          </svg>
          {folder.docs
            .slice(0, 3)
            .reverse()
            .map((d, i, all) => (
              <span key={d.id} className="fld-paper" data-paper={d.id} data-kind={d.kind} data-spot={all.length === 1 ? 'one' : all.length === 2 ? `pair${i}` : `three${i}`}>
                {db ? <Sheet db={db} doc={d} /> : null}
              </span>
            ))}
          <span className="fld-front">{n ? <span className="fld-chip">{ago(editedAt(folder), now)}</span> : null}</span>
        </span>
        <span className="shf-name">{folder.name}</span>
        <span className="shf-meta">{meta || <span className="sr-only">Empty</span>}&nbsp;</span>
      </button>
      {onMenu ? (
        <IconButton label={`Options for ${folder.name}`} aria-haspopup="menu" className="shf-more" onClick={(e) => onMenu(e.currentTarget)}>
          <Ellipsis className="size-4" aria-hidden="true" />
        </IconButton>
      ) : null}
    </div>
  )
}

/** The folder's own small picture, for the top of the page inside it. */
export function FolderGlyph({ color }: { color: string }) {
  return (
    <span className="fld-glyph" style={tint(color)} aria-hidden="true">
      <svg viewBox="0 0 196 148" className="fld-back">
        <path d={BACK} />
      </svg>
      <span className="fld-front" />
    </span>
  )
}

/** One notebook or whiteboard, as the thing itself. */
export function NotebookTile({ doc, color, db, now, renaming, onOpen, onMenu, onRename }: { doc: DocMeta; color: string; db: Db | null; now: number; renaming: boolean; onOpen: () => void; onMenu: (anchor: PopoverAnchor) => void; onRename: (title: string | null) => void }) {
  const board = doc.kind === 'whiteboard'
  const done = useRef(false)
  const finish = (title: string | null) => {
    if (done.current) return
    done.current = true
    onRename(title)
  }
  const art = (
    <span className="tl-art">
      <span className="tl-sheet" data-sheet={doc.id} data-kind={doc.kind}>
        {db ? <Sheet db={db} doc={doc} sharp /> : null}
      </span>
    </span>
  )
  const meta = `${board ? 'Whiteboard' : plural(doc.pageOrder.length, 'page')} · ${ago(doc.updatedAt, now)}`
  return (
    <div
      className="tl"
      data-tile={doc.id}
      style={tint(color)}
      draggable={!renaming}
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAGGED, doc.id)
        e.dataTransfer.effectAllowed = 'move'
        const sheet = e.currentTarget.querySelector('.tl-sheet')
        if (sheet) e.dataTransfer.setDragImage(sheet, sheet.clientWidth / 2, sheet.clientHeight / 2)
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        onMenu(at(e))
      }}
    >
      {renaming ? (
        <div className="tl-open">
          {art}
          <input
            autoFocus
            aria-label="Name"
            defaultValue={doc.title}
            maxLength={120}
            className="tl-rename"
            onFocus={(e) => {
              done.current = false
              e.currentTarget.select()
            }}
            onBlur={(e) => finish(e.currentTarget.value.trim() || null)}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.key === 'Enter') finish(e.currentTarget.value.trim() || null)
              if (e.key === 'Escape') finish(null)
            }}
          />
        </div>
      ) : (
        <button
          type="button"
          className="tl-open"
          onClick={onOpen}
          onKeyDown={(e) => {
            if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) return
            e.preventDefault()
            onMenu(e.currentTarget)
          }}
        >
          {art}
          <span className="shf-name">
            {doc.favourite ? <Pin className="mr-1 inline size-3 -translate-y-px fill-current text-faint" aria-label="Pinned" /> : null}
            {doc.title}
          </span>
          <span className="shf-meta">{meta}</span>
        </button>
      )}
      {renaming ? null : (
        <IconButton label={`Options for ${doc.title}`} aria-haspopup="menu" className="shf-more" onClick={(e) => onMenu(e.currentTarget)}>
          <Ellipsis className="size-4" aria-hidden="true" />
        </IconButton>
      )}
    </div>
  )
}

/** The two kinds of notebook, shown as what they are. One press makes it. */
export function KindPicker({ onPick, busy }: { onPick: (kind: DocKind) => void; busy?: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <button type="button" className="knd" disabled={busy} onClick={() => onPick('notebook')}>
        <svg viewBox="0 0 160 112" aria-hidden="true">
          <rect x="50" y="14" width="66" height="86" rx="5" className="knd-under" />
          <rect x="46" y="11" width="66" height="86" rx="5" className="knd-paper" />
          <path d="M46 16a5 5 0 0 1 5-5h3v86h-3a5 5 0 0 1-5-5z" className="knd-spine" />
          <path d="M61 29h43M61 41h43M61 53h43M61 65h43M61 77h43" className="knd-line" />
          <path d="M63 39c4-9 7-9 7-3s4 4 7-1 5-4 5 1 5 3 8-1 6-1 8 0M63 63c5-7 8-6 9-1s5 2 8-2 5 0 8 1" className="knd-ink" />
        </svg>
        <span className="text-[15px] font-semibold">Notebook</span>
        <span className="text-[13px] text-muted">Pages to write on</span>
      </button>
      <button type="button" className="knd" disabled={busy} onClick={() => onPick('whiteboard')}>
        <svg viewBox="0 0 160 112" aria-hidden="true">
          <rect x="20" y="16" width="120" height="80" rx="8" className="knd-paper" />
          <g className="knd-dots">{Array.from({ length: 40 }, (_, i) => <circle key={i} cx={34 + (i % 8) * 13.2} cy={30 + Math.floor(i / 8) * 13} r="0.9" />)}</g>
          <rect x="33" y="28" width="28" height="28" rx="3" fill="#fde68a" />
          <rect x="97" y="55" width="28" height="28" rx="3" fill="#bfdbfe" />
          <path d="M65 42c18-3 28 2 36 10m-1-8 2 9-9-1" className="knd-ink" />
          <ellipse cx="60" cy="74" rx="19" ry="10" className="knd-ink" />
        </svg>
        <span className="text-[15px] font-semibold">Whiteboard</span>
        <span className="text-[13px] text-muted">Room in every direction</span>
      </button>
    </div>
  )
}

/** Names a folder and gives it a color: a new one, or one that is there. */
export function FolderDialog({ name: first = '', color: was = FOLDER_COLORS[0].value, onSave, onClose }: { name?: string; color?: string; onSave: (name: string, color: string) => void; onClose: () => void }) {
  const [name, setName] = useState(first)
  const [color, setColor] = useState<string>(was)
  return (
    <Dialog title={first ? 'Edit folder' : 'New folder'} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!name.trim()) return
          onClose()
          onSave(name, color)
        }}
      >
        <div className="mx-auto mb-5 w-[132px]">
          <FolderGlyph color={color} />
        </div>
        <Input autoFocus aria-label="Folder name" placeholder="Name" value={name} maxLength={FOLDER_NAME_MAX} onChange={(e) => setName(e.target.value)} className="h-11 text-center text-base" />
        <div role="radiogroup" aria-label="Color" className="mt-4 flex justify-between">
          {FOLDER_COLORS.map((c) => (
            <button key={c.value} type="button" role="radio" aria-checked={color === c.value} aria-label={c.name} title={c.name} onClick={() => setColor(c.value)} className={cn('grid size-9 cursor-pointer place-items-center rounded-full text-white transition-transform duration-200 ease-(--ease-spring) hover:scale-110', color === c.value && 'scale-110')} style={{ background: c.value }}>
              {color === c.value ? <Check className="size-4" strokeWidth={3} aria-hidden="true" /> : null}
            </button>
          ))}
        </div>
        <Button type="submit" variant="primary" size="lg" className="mt-6 w-full" disabled={!name.trim()}>
          {first ? 'Save' : (
            <>
              <Plus className="size-4" aria-hidden="true" />
              Make folder
            </>
          )}
        </Button>
      </form>
    </Dialog>
  )
}
