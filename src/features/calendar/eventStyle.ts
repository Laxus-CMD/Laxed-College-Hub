import { createContext, use, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import type { Task } from '@/types'

/**
 * How things look on the calendar. Course color is a clear tint, with the full color only on an edge
 * or a small marker. Each kind has its own shape:
 *   class       a tint of the course color, with its name in a deeper one
 *   assignment  an open circle in the course color
 *   exam        a filled diamond in the course color, bolder, with a colored border
 *   to-do       neutral, an open circle in gray
 *   done        quieter, struck through, a filled check
 */
/** Goes with the class `evt-chip`, which keeps the tint readable whatever the color. */
export const tint = (color: string | undefined, pct: number) => ({ '--c': color ?? 'var(--color-faint)', '--deep': `${pct}%` }) as CSSProperties

/** The look of a task, wherever it sits. */
export function taskLook(task: Task, color: string | undefined): { className: string; style: CSSProperties } {
  if (task.done) return { className: 'text-muted', style: { background: 'var(--color-fill)' } }
  if (task.category === 'exam') return { className: 'evt-chip font-semibold border border-[color-mix(in_srgb,var(--c)_75%,var(--color-surface))]', style: tint(color, 28) }
  if (task.kind === 'todo') return { className: '', style: { background: 'var(--color-fill)' } }
  return { className: 'evt-chip', style: tint(color, 22) }
}

/** A short label for a task's place and time, for buttons and screen readers. */
export const taskLabel = (task: Task, when: string) => `${task.title}, ${task.category === 'exam' ? 'exam' : 'due'}${when}${task.done ? ', done' : ''}`

interface Hover {
  show: (el: HTMLElement, content: ReactNode) => void
  hide: () => void
}
export const HoverContext = createContext<Hover>({ show: () => {}, hide: () => {} })

/** Full details on hover, after a short pause. Mouse only: touch and keyboard get the same in the item's label and panel. */
export function useHoverDetails(content: () => ReactNode) {
  const hover = use(HoverContext)
  return {
    onPointerEnter: (e: PointerEvent<HTMLElement>) => {
      if (e.pointerType === 'mouse') hover.show(e.currentTarget, content())
    },
    onPointerLeave: () => hover.hide(),
    onPointerDown: () => hover.hide(),
  }
}
