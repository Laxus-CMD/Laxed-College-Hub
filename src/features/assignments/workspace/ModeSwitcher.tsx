import { useRef, type KeyboardEvent } from 'react'
import { Thumb } from '@/components/ui/Thumb'
import { cn } from '@/lib/cn'
import type { TaskMode } from '@/types'
import type { ModeDef } from './modes'

/**
 * A compact radio group: one mode at a time. Arrow keys move between modes and choose them,
 * as in any radio group, and only the chosen mode is a Tab stop.
 */
export function ModeSwitcher({ modes, value, onChange }: { modes: ModeDef[]; value: TaskMode; onChange: (mode: TaskMode) => void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const onKeyDown = (e: KeyboardEvent, i: number) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? modes.length - 1 : step ? (i + step + modes.length) % modes.length : -1
    if (to < 0) return
    e.preventDefault()
    onChange(modes[to]!.id)
    refs.current[to]?.focus()
  }
  return (
    <div role="radiogroup" aria-label="Workspace mode" className="relative flex w-fit max-w-full gap-0.5 rounded-[10px] bg-fill-strong p-0.5">
      <Thumb at={value} />
      {modes.map((m, i) => {
        const active = m.id === value
        return (
          <button
            key={m.id}
            ref={(el) => {
              refs.current[i] = el
            }}
            type="button"
            role="radio"
            aria-checked={active}
            data-on={active || undefined}
            tabIndex={active ? 0 : -1}
            title={m.purpose}
            onClick={() => onChange(m.id)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn(
              'relative cursor-pointer rounded-[8px] px-3.5 py-1 text-[13px] font-medium whitespace-nowrap transition-colors duration-200 pointer-coarse:py-2',
              active ? 'text-ink' : 'text-muted hover:text-ink',
            )}
          >
            {m.label}
          </button>
        )
      })}
    </div>
  )
}
