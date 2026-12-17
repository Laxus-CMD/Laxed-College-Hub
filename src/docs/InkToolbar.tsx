import { AlignCenter, AlignLeft, AlignRight, Bold, Copy, Eraser, Hand, Highlighter, ImagePlus, Italic, List, ListOrdered, PenLine, PenTool, Redo2, SquareDashedMousePointer, Trash2, Type, Underline, Undo2 } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { IconButton } from '@/components/ui/Button'
import { Picker } from '@/components/ui/Menu'
import { PEN_SEEN, read } from './boardPrefs'
import type { Tool } from './ink'
import { ERASER_RADIUS, HIGHLIGHTER_FACTOR, type InkControls, type Pen } from './InkSurface'
import type { TextObject } from './objects'
import { COLORS, ERASER, MARKER, PEN } from './penDefaults'
import { AnyColor, SizeBar, Swatch } from './SizeBar'
import './board.css'

const TOOLS: { tool: Tool; label: string; key: string; icon: typeof PenLine }[] = [
  { tool: 'pen', label: 'Pen', key: 'P', icon: PenLine },
  { tool: 'highlighter', label: 'Highlighter', key: 'H', icon: Highlighter },
  { tool: 'eraser', label: 'Eraser', key: 'E', icon: Eraser },
  { tool: 'select', label: 'Select', key: 'V', icon: SquareDashedMousePointer },
  { tool: 'objects', label: 'Text and pictures', key: 'T', icon: Type },
  { tool: 'move', label: 'Move', key: 'M', icon: Hand },
]
const RECENT = 'notebook-colors'

/** A pen has been used on this device, so whose fingers may write is a question at all. */
const penKnown = () => read<unknown>(PEN_SEEN, false) === true

interface Props {
  pen: Pen
  onPen: (pen: Pen) => void
  canUndo: boolean
  canRedo: boolean
  selected: number
  text?: TextObject
  /** The page's own actions: undo, the selection, text. */
  act: (run: (controls: InkControls) => void) => void
  onAddText: () => void
  onAddPicture: (file: File) => void
}

/** The tools, and above them whatever the one in hand needs. The tools themselves never move. */
export function InkToolbar({ pen, onPen, canUndo, canRedo, selected, text, act, onAddText, onAddPicture }: Props) {
  const picture = useRef<HTMLInputElement>(null)
  const [recent, remember] = useState<string[]>(() => {
    try {
      return (JSON.parse(localStorage.getItem(RECENT) ?? '[]') as unknown[]).filter((v): v is string => typeof v === 'string' && /^#[a-f0-9]{6}$/i.test(v)).slice(0, 3)
    } catch {
      return []
    }
  })
  // A color can arrive after another tool was chosen, as the picker closes: it joins the pen as it is by then.
  const latest = useRef(pen)
  useLayoutEffect(() => {
    latest.current = pen
  }, [pen])
  const set = (patch: Partial<Pen>) => onPen({ ...latest.current, ...patch })
  const chosen = pen.tool === 'select' && selected > 0
  const color = (value: string) => {
    if (chosen) return act((c) => c.recolorSelection(value))
    if (text) act((c) => c.format({ color: value }))
    set({ color: value })
    if (COLORS.some((c) => c.value === value)) return
    const next = [value, ...recent.filter((c) => c !== value)].slice(0, 3)
    remember(next)
    try {
      localStorage.setItem(RECENT, JSON.stringify(next))
    } catch {
      // Only a convenience.
    }
  }
  const grab = () => {
    let ids: ReadonlySet<string> | undefined
    act((c) => (ids = c.selection()))
    return (value: string) => act((c) => c.recolorSelection(value, ids))
  }
  const inks = pen.tool === 'pen' || pen.tool === 'highlighter'
  const current = chosen ? '' : (text?.color ?? pen.color)
  const colors = (
    <div className="brd-colors" role="group" aria-label="Color">
      {COLORS.map((c) => (
        <Swatch key={c.value} color={c.value} name={c.name} on={current === c.value} onPick={() => color(c.value)} />
      ))}
      <span className="ink-recent">
        {recent.map((c) => (
          <Swatch key={c} color={c} name={c} on={current === c} onPick={() => color(c)} />
        ))}
      </span>
      <AnyColor value={current || pen.color} onPick={color} grab={chosen ? grab : undefined} />
    </div>
  )
  const lines = (numbered: boolean) => {
    if (!text) return
    const all = text.text.split('\n')
    const clear = all.every((l) => (numbered ? /^\d+\. /.test(l) : l.startsWith('• ')))
    act((c) => c.format({ text: all.map((l, n) => (clear ? '' : numbered ? `${n + 1}. ` : '• ') + l.replace(/^(?:• |\d+\. )/, '')).join('\n').slice(0, 5000) }))
  }

  return (
    // A press here leaves the keyboard where it is, so typing goes on and the letters still choose tools.
    <div className="brd-foot ink-foot" onMouseDown={(e) => e.preventDefault()}>
      {inks || pen.tool === 'eraser' || pen.tool === 'objects' || chosen ? (
        <div key={chosen ? 'chosen' : pen.tool} className="brd-glass brd-options">
          {inks || chosen ? colors : null}
          {inks || pen.tool === 'eraser' ? (
            <>
              {inks ? <span className="brd-rule" /> : null}
              {pen.tool === 'eraser' ? (
                <SizeBar label="Eraser size" kind="eraser" range={ERASER} value={(pen.radius ?? ERASER_RADIUS) * 2} onChange={(px) => set({ radius: px / 2 })} />
              ) : pen.tool === 'highlighter' ? (
                <SizeBar label="Highlighter size" kind="highlighter" range={MARKER} color={pen.color} value={pen.size * HIGHLIGHTER_FACTOR} onChange={(px) => set({ size: px / HIGHLIGHTER_FACTOR })} />
              ) : (
                <SizeBar label="Pen size" range={PEN} color={pen.color} value={pen.size} onChange={(size) => set({ size })} />
              )}
              {pen.stylusOnly || penKnown() ? (
                <IconButton label="Only the pen writes" title="Only the pen writes, fingers scroll" aria-pressed={pen.stylusOnly} onClick={() => set({ stylusOnly: !pen.stylusOnly })}>
                  <PenTool className="size-[17px]" />
                </IconButton>
              ) : null}
            </>
          ) : null}
          {pen.tool === 'objects' ? (
            <>
              {text ? (
                <div className="ink-format">
                  <Picker label="Font size" value={text.size} options={[...new Set([14, 18, 20, 24, 28, 32, 40, 48, 60, text.size])].sort((a, b) => a - b).map((x) => ({ value: x, label: String(Math.round(x)) }))} onChange={(size) => act((c) => c.format({ size }))} />
                  {([['bold', 'Bold', Bold], ['italic', 'Italic', Italic], ['underline', 'Underline', Underline]] as const).map(([key, label, Icon]) => (
                    <IconButton key={key} label={label} aria-pressed={!!text[key]} onClick={() => act((c) => c.format({ [key]: !text[key] }))}>
                      <Icon className="size-4" />
                    </IconButton>
                  ))}
                  {([['left', AlignLeft], ['center', AlignCenter], ['right', AlignRight]] as const).map(([align, Icon]) => (
                    <IconButton key={align} label={`Align ${align}`} aria-pressed={(text.align ?? 'left') === align} onClick={() => act((c) => c.format({ align }))}>
                      <Icon className="size-4" />
                    </IconButton>
                  ))}
                  <IconButton label="Bullets" onClick={() => lines(false)}>
                    <List className="size-4" />
                  </IconButton>
                  <IconButton label="Numbered list" onClick={() => lines(true)}>
                    <ListOrdered className="size-4" />
                  </IconButton>
                  {colors}
                </div>
              ) : (
                <button type="button" className="ink-word" onClick={onAddText}>
                  <Type className="size-4" aria-hidden="true" />
                  Add text
                </button>
              )}
              <button type="button" className="ink-word" aria-label="Add a picture" onClick={() => picture.current?.click()}>
                <ImagePlus className="size-4" aria-hidden="true" />
                {text ? null : 'Add picture'}
              </button>
              <input
                ref={picture}
                hidden
                aria-label="Add picture"
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (f) onAddPicture(f)
                }}
              />
            </>
          ) : null}
          {chosen ? (
            <>
              <span className="brd-rule" />
              <IconButton label="Duplicate selection" onClick={() => act((c) => c.duplicateSelection())}>
                <Copy className="size-[17px]" />
              </IconButton>
            </>
          ) : null}
          {chosen || (pen.tool === 'objects' && selected > 0) ? (
            <IconButton label="Delete selection" onClick={() => act((c) => c.deleteSelection())}>
              <Trash2 className="size-[17px]" />
            </IconButton>
          ) : null}
        </div>
      ) : null}
      <div
        className="brd-glass brd-dock"
        role="toolbar"
        aria-label="Drawing tools"
        onKeyDown={(e) => {
          if (!['ArrowRight', 'ArrowLeft'].includes(e.key) || !(e.target instanceof HTMLButtonElement)) return
          const list = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')].filter((b) => b.offsetWidth)
          e.preventDefault()
          list[(list.indexOf(e.target) + (e.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length]?.focus()
        }}
      >
        {TOOLS.map(({ tool, label, key, icon: Icon }) => (
          <IconButton key={tool} label={label} title={`${label} (${key})`} aria-pressed={pen.tool === tool} onClick={() => set({ tool })}>
            <Icon className="size-[19px]" />
          </IconButton>
        ))}
        <span className="brd-rule nb-desktop" />
        <IconButton label="Undo" className="nb-desktop" disabled={!canUndo} onClick={() => act((c) => c.undo())}>
          <Undo2 className="size-[18px]" />
        </IconButton>
        <IconButton label="Redo" className="nb-desktop" disabled={!canRedo} onClick={() => act((c) => c.redo())}>
          <Redo2 className="size-[18px]" />
        </IconButton>
      </div>
    </div>
  )
}
