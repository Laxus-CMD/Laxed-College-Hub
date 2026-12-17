import { Check, ChevronDown } from 'lucide-react'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ComponentType, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { placeNear, type PopoverAnchor } from '@/components/ui/placeNear'
import { cn } from '@/lib/cn'
import { useMediaQuery } from '@/lib/useMediaQuery'

export type MenuEntry =
  | {
      label: string
      /** A quieter second part, such as a date or a count. */
      hint?: string
      /** Its keyboard shortcut. Not shown on a phone's sheet. */
      keys?: string
      icon?: ComponentType<{ className?: string }>
      /** A course color, in place of an icon. */
      dot?: string
      /** Marks the current choice in a menu that picks one thing. */
      checked?: boolean
      danger?: boolean
      disabled?: boolean
      onSelect: () => void
    }
  | { heading: string }
  | 'line'

interface MenuProps {
  anchor: PopoverAnchor
  label: string
  entries: MenuEntry[]
  onClose: () => void
  /** Small print under the choices. */
  footer?: ReactNode
}

/**
 * The app's own menu: next to what opened it, or a sheet at the bottom of a phone. Arrow keys move,
 * a letter jumps, Escape closes, and focus goes back before the choice runs, so a choice can move it on.
 */
export function Menu({ anchor, label, entries, onClose, footer }: MenuProps) {
  const panel = useRef<HTMLDivElement>(null)
  const sheet = useMediaQuery('(max-width: 639px)')
  const close = useEffectEvent(onClose)

  // First, because it also shows the panel, and what is hidden cannot take focus.
  useLayoutEffect(() => {
    const el = panel.current
    if (!el || sheet) return
    const place = () => placeNear(el, anchor)
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [anchor, sheet])

  // Layout effects, so on closing focus is back before anything that opens in the same moment takes it.
  useLayoutEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const el = panel.current
    ;(el?.querySelector<HTMLElement>('[aria-checked=true]') ?? el?.querySelector<HTMLElement>('[role^=menuitem]:not([aria-disabled])') ?? el)?.focus({ preventScroll: true })
    el?.querySelector('[aria-checked=true]')?.scrollIntoView?.({ block: 'nearest' })
    return () => {
      if (previous?.isConnected) previous.focus({ preventScroll: true })
    }
  }, [])

  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (!panel.current?.contains(e.target as Node)) {
        // The press only closes the menu; it does not also press what is under it.
        e.preventDefault()
        e.stopPropagation()
        const swallow = (c: Event) => {
          c.preventDefault()
          c.stopPropagation()
        }
        window.addEventListener('click', swallow, { capture: true, once: true })
        window.setTimeout(() => window.removeEventListener('click', swallow, true), 400)
        close()
      }
    }
    document.addEventListener('pointerdown', outside, true)
    return () => document.removeEventListener('pointerdown', outside, true)
  }, [])

  const onKeyDown = (e: KeyboardEvent) => {
    const items = [...panel.current!.querySelectorAll<HTMLElement>('[role^=menuitem]:not([aria-disabled])')]
    const at = items.indexOf(document.activeElement as HTMLElement)
    const go = (i: number) => {
      e.preventDefault()
      items[(i + items.length) % items.length]?.focus()
    }
    e.stopPropagation()
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault()
      onClose()
    } else if (e.key === 'ArrowDown') go(at + 1)
    else if (e.key === 'ArrowUp') go(at < 0 ? -1 : at - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(-1)
    else if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const key = e.key.toLowerCase()
      const next = [...items.slice(at + 1), ...items.slice(0, at + 1)].find((i) => i.textContent?.trim().toLowerCase().startsWith(key))
      if (next) {
        e.preventDefault()
        next.focus()
      }
    }
  }

  const picks = entries.some((e) => typeof e === 'object' && 'checked' in e)
  return createPortal(
    <>
      {sheet ? <div data-layer="" className="fixed inset-0 z-[80] bg-black/25 motion-safe:animate-[fade-in_160ms_ease-out] dark:bg-black/55" aria-hidden="true" /> : null}
      <div
        ref={panel}
        role="menu"
        data-layer=""
        aria-label={label}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        style={sheet ? undefined : { visibility: 'hidden' }}
        className={cn(
          'fixed z-[81] overflow-y-auto overscroll-contain border border-line bg-raised text-ink shadow-pop outline-none select-none dark:border-line-strong',
          sheet
            ? 'inset-x-0 bottom-0 max-h-[75dvh] rounded-t-3xl border-x-0 border-b-0 p-2 pb-[max(12px,env(safe-area-inset-bottom))] motion-safe:animate-[sheet-in_200ms_var(--ease-apple)]'
            : 'top-0 left-0 max-h-[min(26rem,calc(100dvh-1.5rem))] max-w-[min(20rem,calc(100vw-1.5rem))] min-w-52 rounded-2xl p-1.5 motion-safe:animate-[pop-in_120ms_var(--ease-apple)]',
        )}
      >
        {sheet ? <p className="px-3 pt-2 pb-1 text-[13px] text-muted">{label}</p> : null}
        {entries.map((entry, i) => {
          if (entry === 'line') return <div key={i} role="separator" className="mx-2 my-1 h-px bg-line" />
          if ('heading' in entry)
            return (
              <p key={i} className="px-2.5 pt-2 pb-1 text-xs text-faint">
                {entry.heading}
              </p>
            )
          const { label: text, hint: about, keys, icon: Icon, dot, checked, danger, disabled, onSelect } = entry
          const hint = about ?? (sheet ? undefined : keys)
          return (
            <button
              key={i}
              type="button"
              role={checked === undefined ? 'menuitem' : 'menuitemradio'}
              aria-checked={checked}
              aria-disabled={disabled || undefined}
              tabIndex={-1}
              onPointerMove={(e) => {
                if (e.pointerType === 'mouse' && !disabled && document.activeElement !== e.currentTarget) e.currentTarget.focus({ preventScroll: true })
              }}
              onClick={() => {
                if (disabled) return
                onClose()
                onSelect()
              }}
              className={cn(
                'flex w-full cursor-pointer items-center gap-2.5 rounded-[10px] px-2.5 text-left text-sm outline-none focus:bg-fill-strong',
                sheet ? 'min-h-12 text-[15px]' : 'min-h-8 py-1.5 pointer-coarse:min-h-11',
                danger && 'text-bad',
                disabled && 'cursor-default text-faint',
              )}
            >
              {dot ? (
                <i className="mx-1 size-2 shrink-0 rounded-full" style={{ background: dot }} />
              ) : Icon ? (
                <Icon className={cn('size-4 shrink-0', danger ? '' : 'text-muted')} />
              ) : picks ? (
                <i className="mx-1 size-2 shrink-0" />
              ) : null}
              <span className="min-w-0 flex-1 truncate">{text}</span>
              {hint ? <span className="shrink-0 text-xs text-faint tabular-nums">{hint}</span> : null}
              {checked ? <Check className="size-4 shrink-0 text-accent" aria-hidden="true" /> : null}
            </button>
          )
        })}
        {footer ? <p className="mt-1 border-t border-line px-2.5 pt-2 pb-1 text-xs text-faint">{footer}</p> : null}
      </div>
    </>,
    document.body,
  )
}

interface PickerProps<T extends string | number> {
  label: string
  value: T
  options: readonly { value: T; label: string; /** A course color. */ dot?: string; /** A quieter second part, in the menu only. */ hint?: string }[]
  onChange: (value: T) => void
  disabled?: boolean
  className?: string
  /** Where focus starts in a panel or dialog. */
  autoFocus?: boolean
}

/** Picks one of a few things, with the app's own menu instead of the browser's list. */
export function Picker<T extends string | number>({ label, value, options, onChange, disabled, className, autoFocus = false }: PickerProps<T>) {
  const button = useRef<HTMLButtonElement>(null)
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null)
  const current = options.find((o) => o.value === value)
  return (
    <>
      <button
        ref={button}
        type="button"
        data-autofocus={autoFocus || undefined}
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        aria-label={`${label}: ${current?.label ?? value}`}
        disabled={disabled}
        onClick={() => setAnchor(button.current)}
        className={cn('inline-flex h-8 cursor-pointer items-center justify-between gap-2 rounded-xl bg-fill px-3 text-[13px] text-ink hover:bg-fill-strong disabled:cursor-default disabled:opacity-50 pointer-coarse:h-11', className)}
      >
        <span className="flex min-w-0 items-center gap-2">
          {current?.dot ? <i className="size-2 shrink-0 rounded-full" style={{ background: current.dot }} aria-hidden="true" /> : null}
          <span className="truncate">{current?.label ?? value}</span>
        </span>
        <ChevronDown className="size-3.5 shrink-0 text-muted" aria-hidden="true" />
      </button>
      {anchor ? <Menu anchor={anchor} label={label} entries={options.map((o) => ({ label: o.label, hint: o.hint, dot: o.dot, checked: o.value === value, onSelect: () => onChange(o.value) }))} onClose={() => setAnchor(null)} /> : null}
    </>
  )
}
