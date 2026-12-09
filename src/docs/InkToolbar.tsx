import { Eraser, Hand, Highlighter, ImagePlus, LassoSelect, PenLine, Redo2, Trash2, Type, Undo2 } from 'lucide-react'
import { Button, IconButton } from '@/components/ui/Button'
import { cn } from '@/lib/cn'
import type { Tool } from './ink'
import type { Pen } from './InkSurface'
import { COLORS, SIZES } from './penDefaults'

const TOOLS: { tool: Tool; label: string; icon: typeof PenLine }[] = [
  { tool: 'pen', label: 'Pen', icon: PenLine },
  { tool: 'highlighter', label: 'Highlighter', icon: Highlighter },
  { tool: 'eraser', label: 'Eraser', icon: Eraser },
  { tool: 'lasso', label: 'Select', icon: LassoSelect },
  { tool: 'objects', label: 'Text and pictures', icon: Type },
]

export function InkToolbar({
  pen,
  onPen,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  selected,
  onDeleteSelection,
  onAddText,
  onAddPicture,
}: {
  pen: Pen
  onPen: (next: Pen) => void
  canUndo: boolean
  canRedo: boolean
  onUndo: () => void
  onRedo: () => void
  /** How many strokes the lasso holds. */
  selected: number
  onDeleteSelection: () => void
  onAddText: () => void
  /** Receives the chosen file. */
  onAddPicture: (file: File) => void
}) {
  const set = (patch: Partial<Pen>) => onPen({ ...pen, ...patch })
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="toolbar" aria-label="Drawing tools">
      {TOOLS.map(({ tool, label, icon: Icon }) => (
        <IconButton
          key={tool}
          label={label}
          aria-pressed={pen.tool === tool}
          className={cn(pen.tool === tool && 'bg-fill-strong text-ink')}
          onClick={() => set({ tool })}
        >
          <Icon className="size-4" aria-hidden="true" />
        </IconButton>
      ))}
      <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />
      {pen.tool === 'pen' || pen.tool === 'highlighter' ? (
        <>
          <div role="group" aria-label="Colour" className="flex items-center gap-1">
            {COLORS.map((c) => (
              <button
                key={c.value}
                type="button"
                aria-label={c.name}
                aria-pressed={pen.color === c.value}
                onClick={() => set({ color: c.value })}
                className={cn('size-6 cursor-pointer rounded-full ring-offset-2 ring-offset-surface pointer-coarse:size-8', pen.color === c.value && 'ring-2 ring-accent-fill')}
                style={{ background: c.value }}
              />
            ))}
          </div>
          <div role="group" aria-label="Thickness" className="flex items-center gap-1">
            {SIZES.map((s) => (
              <button
                key={s.value}
                type="button"
                aria-label={s.name}
                aria-pressed={pen.size === s.value}
                onClick={() => set({ size: s.value })}
                className={cn('grid size-7 cursor-pointer place-items-center rounded-full pointer-coarse:size-9', pen.size === s.value ? 'bg-fill-strong' : 'hover:bg-fill')}
              >
                <span className="rounded-full bg-ink" style={{ width: s.value * 2 + 2, height: s.value * 2 + 2 }} />
              </button>
            ))}
          </div>
        </>
      ) : null}
      <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />
      {pen.tool === 'objects' ? (
        <>
          <Button size="sm" onClick={onAddText}>
            <Type className="size-4" aria-hidden="true" />
            Add text
          </Button>
          <label className="motion-press inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-fill px-3 text-[13px] font-medium text-ink hover:bg-fill-strong pointer-coarse:h-9 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent-fill">
            <ImagePlus className="size-4" aria-hidden="true" />
            Add picture
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="sr-only"
              aria-label="Add picture"
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) onAddPicture(f)
              }}
            />
          </label>
        </>
      ) : null}
      {pen.tool === 'lasso' || pen.tool === 'objects' ? (
        <IconButton label="Delete selection" disabled={selected === 0} onClick={onDeleteSelection}>
          <Trash2 className="size-4" aria-hidden="true" />
        </IconButton>
      ) : null}
      <IconButton label="Undo" disabled={!canUndo} onClick={onUndo}>
        <Undo2 className="size-4" aria-hidden="true" />
      </IconButton>
      <IconButton label="Redo" disabled={!canRedo} onClick={onRedo}>
        <Redo2 className="size-4" aria-hidden="true" />
      </IconButton>
      <IconButton
        label="Stylus only"
        aria-pressed={pen.stylusOnly}
        className={cn(pen.stylusOnly && 'bg-fill-strong text-ink')}
        title="Only a stylus draws; a finger scrolls the page"
        onClick={() => set({ stylusOnly: !pen.stylusOnly })}
      >
        <Hand className="size-4" aria-hidden="true" />
      </IconButton>
    </div>
  )
}
