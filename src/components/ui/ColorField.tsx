import { Plus } from 'lucide-react'
import { flushSync } from 'react-dom'
import { SegmentedTabs } from '@/components/ui/Tabs'
import { useId, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { cn } from '@/lib/cn'
import { contrast, hexToHsv, hsvToHex, parseHex, type Hsv } from '@/lib/color'
import { themeId, type Mode } from '@/lib/themes'
import { useThemeStore } from '@/store/useThemeStore'

const clamp = (n: number) => Math.min(1, Math.max(0, n))
const RING = 'transition-[outline-color,scale] duration-200 ease-(--ease-spring) outline-2 outline-offset-2 outline-transparent peer-focus-visible:outline-4'

type Named = { name: string; value: string }

function Swatches({ label, colors, value, onChange, className }: { label: string; colors: readonly Named[]; value: string; onChange: (color: string) => void; className: string }) {
  const name = useId()
  return (
    <div role="radiogroup" aria-label={label} className={className}>
      {colors.map((c) => (
        <label key={c.value} title={c.name} className="relative grid size-9 cursor-pointer place-items-center pointer-coarse:size-11">
          <input type="radio" name={name} value={c.value} checked={c.value === value.toLowerCase()} onChange={() => onChange(c.value)} aria-label={c.name} className="peer absolute inset-0 m-0 cursor-pointer opacity-0" />
          <i aria-hidden="true" className={cn('size-[26px] rounded-full shadow-[inset_0_0_0_0.5px_rgb(0_0_0/0.12)] peer-checked:outline-ink peer-hover:scale-110 peer-active:scale-95 peer-focus-visible:outline-accent', RING)} style={{ background: c.value }} />
        </label>
      ))}
    </div>
  )
}

/**
 * A few good colors first. Every other one is a step away: the whole palette, and behind a tab of its own a spectrum
 * with a hex field. Only one of the three is on screen at a time.
 */
export function ColorField({ legend, colors, few, value, onChange, sample }: { legend: string; colors: readonly Named[]; /** The values to offer first. */ few: readonly string[]; value: string; onChange: (color: string) => void; /** What wears the color, shown on light and dark. */ sample: string }) {
  const [view, setView] = useState<'few' | 'palette' | 'custom'>('few')
  const box = useRef<HTMLFieldSetElement>(null)
  const now = value.toLowerCase()
  const offered = few.includes(now)
  // What was pressed is gone, so the keyboard goes to what took its place.
  const show = (next: typeof view) => {
    flushSync(() => setView(next))
    const at = next === 'few' ? '[data-more]' : '[role=tab][aria-selected=true]'
    box.current?.querySelector<HTMLElement>(at)?.focus({ preventScroll: true })
  }
  return (
    <fieldset ref={box} className="m-0 min-w-0 border-0 p-0">
      <legend className="mb-1.5 p-0 text-[13px] text-muted">{legend}</legend>
      {view === 'few' ? (
        <div className="-mx-1 flex items-center gap-1">
          <Swatches label="Suggested colors" colors={few.flatMap((v) => colors.find((c) => c.value === v) ?? [])} value={value} onChange={onChange} className="flex gap-1 max-sm:flex-1 max-sm:justify-between max-sm:gap-0" />
          <button type="button" data-more="" title="More colors" aria-label={offered ? 'More colors' : `More colors. Now ${colors.find((c) => c.value === now)?.name ?? value.toUpperCase()}`} onClick={() => show(offered || colors.some((c) => c.value === now) ? 'palette' : 'custom')} className="group grid size-9 cursor-pointer place-items-center rounded-full pointer-coarse:size-11">
            <span aria-hidden="true" className={cn('grid size-[26px] place-items-center rounded-full bg-[conic-gradient(#d88a8a,#d3b06f,#8fbf87,#6fbcc0,#8b9fd8,#c08bc9,#d88a8a)] group-hover:scale-110 group-active:scale-95', RING, !offered && 'outline-ink')}>
              <i className="grid size-[20px] place-items-center rounded-full bg-surface text-muted" style={offered ? undefined : { background: value }}>
                {offered ? <Plus className="size-3" strokeWidth={2.5} /> : null}
              </i>
            </span>
          </button>
        </div>
      ) : (
        <div className="grid gap-3 motion-safe:animate-[pop-in_220ms_cubic-bezier(0.22,1,0.36,1)]">
          <div className="flex items-center justify-between">
            <SegmentedTabs label="Colors" value={view} onChange={setView} options={[{ value: 'palette', label: 'Palette' }, { value: 'custom', label: 'Custom' }]} />
            <button type="button" onClick={() => show('few')} className="-mr-2 h-9 cursor-pointer rounded-[10px] px-2.5 text-[13px] font-medium text-muted transition-colors hover:bg-fill hover:text-ink">
              Show less
            </button>
          </div>
          {view === 'palette' ? <Swatches label="All colors" colors={colors} value={value} onChange={onChange} className="grid grid-cols-6 justify-items-center gap-y-1 sm:grid-cols-12" /> : <Spectrum value={value} onChange={onChange} sample={sample} />}
        </div>
      )}
    </fieldset>
  )
}

function Spectrum({ value, onChange, sample }: { value: string; onChange: (color: string) => void; sample: string }) {
  // Kept beside the hex: a gray or black has no hue of its own, and the slider must not jump home because of it.
  const [last, setLast] = useState<Hsv>(() => hexToHsv(value) ?? { h: 0, s: 0.4, v: 0.7 })
  const at = hsvToHex(last) === value.toLowerCase() ? last : (hexToHsv(value) ?? last)
  const pick = (to: Partial<Hsv>) => {
    const next = { ...at, ...to }
    setLast(next)
    onChange(hsvToHex(next))
  }
  const held = useRef(false)
  const read = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    pick({ s: clamp((e.clientX - r.left) / Math.max(1, r.width)), v: clamp(1 - (e.clientY - r.top) / Math.max(1, r.height)) })
  }
  const [s, v] = [Math.round(at.s * 100), Math.round(at.v * 100)]
  return (
    <div role="group" aria-label="Custom color" className="spc" style={{ '--hue': at.h, '--now': hsvToHex(at) } as CSSProperties}>
      <div
        role="slider"
        tabIndex={0}
        aria-label="Shade"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={s}
        aria-valuetext={`Saturation ${s}%, brightness ${v}%`}
        className="spc-pad"
        onPointerDown={(e) => {
          if (e.button > 0) return
          e.currentTarget.setPointerCapture?.(e.pointerId)
          held.current = true
          read(e)
        }}
        onPointerMove={(e) => {
          if (held.current) read(e)
        }}
        onPointerUp={() => (held.current = false)}
        onPointerCancel={() => (held.current = false)}
        onKeyDown={(e) => {
          const by = e.shiftKey ? 0.1 : 0.01
          const to = { ArrowRight: { s: clamp(at.s + by) }, ArrowLeft: { s: clamp(at.s - by) }, ArrowUp: { v: clamp(at.v + by) }, ArrowDown: { v: clamp(at.v - by) } }[e.key]
          if (!to) return
          e.preventDefault()
          pick(to)
        }}
      >
        <i className="spc-thumb" style={{ left: `${at.s * 100}%`, top: `${(1 - at.v) * 100}%` }} />
      </div>
      <input type="range" aria-label="Hue" min={0} max={359} step={1} value={Math.min(359, Math.round(at.h))} onChange={(e) => pick({ h: e.target.valueAsNumber })} className="spc-hue" />
      <div className="flex flex-wrap items-center gap-2.5">
        <HexInput value={value} onChange={onChange} />
        <div className="ml-auto flex gap-1.5">
          <Sample mode="light" color={value} text={sample} />
          <Sample mode="dark" color={value} text={sample} />
        </div>
      </div>
      <Faint color={value} />
    </div>
  )
}

/** Follows the color, except while something unfinished is typed in it. */
function HexInput({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  // Kept with the color it was typed over: once another is picked, what was typed no longer counts.
  const [draft, setDraft] = useState<{ text: string; over: string } | null>(null)
  const typed = draft?.over === value ? draft.text : null
  const commit = () => {
    const hex = parseHex(typed ?? '')
    if (hex) onChange(hex)
    setDraft(null)
  }
  return (
    <input
      aria-label="Hex code"
      value={typed ?? value.toUpperCase()}
      spellCheck={false}
      autoComplete="off"
      autoCapitalize="off"
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        const text = e.target.value
        // Three digits may be half of six, so those wait for Enter.
        const hex = text.trim().replace('#', '').length === 6 ? parseHex(text) : null
        setDraft({ text, over: hex ?? value })
        if (hex) onChange(hex)
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key !== 'Enter') return
        // Takes the color, and leaves the form open.
        e.preventDefault()
        commit()
      }}
      className="h-10 w-[104px] rounded-[10px] border border-line bg-surface px-3 font-mono text-[13px] text-ink uppercase transition-[border-color,box-shadow] duration-150 focus:border-accent focus:ring-4 focus:ring-accent/15 focus:outline-none dark:bg-fill pointer-coarse:text-base"
    />
  )
}

/** The color as the calendar wears it. Only palette variables here, so each shows its own mode. */
function Sample({ mode, color, text }: { mode: Mode; color: string; text: string }) {
  const family = useThemeStore((s) => s.family)
  return (
    <span data-theme={themeId(family, mode)} aria-hidden="true" className="rounded-[10px] border border-(--border-default) bg-(--bg-surface) p-1">
      <span className="flex h-[30px] max-w-[92px] items-center gap-1.5 rounded-[7px] px-2 text-xs font-medium text-(--text-primary)" data-wear={mode} style={{ '--c': color, background: `color-mix(in srgb, var(--block) ${mode === 'dark' ? 40 : 32}%, transparent)`, boxShadow: 'inset 3px 0 0 var(--c)' } as CSSProperties}>
        <i className="size-2 shrink-0 rounded-full" style={{ background: color }} />
        <span className="truncate">{text}</span>
      </span>
    </span>
  )
}

function Faint({ color }: { color: string }) {
  const hex = parseHex(color)
  const where = !hex ? null : contrast(hex, '#ffffff') < 1.4 ? 'light' : contrast(hex, '#26242a') < 1.4 ? 'dark' : null
  return (
    <p role="status" className="m-0 text-xs text-muted empty:hidden">
      {where ? `Hard to see in ${where} mode.` : null}
    </p>
  )
}
