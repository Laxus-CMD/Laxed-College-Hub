import { useEffect, useMemo, useRef, useState } from 'react'
import type { Task } from '@/types'
import { useTaskStore } from '@/store/scoped'

/** How long a finished task stays where it was, so the check is seen, and how long it then takes to fold away. */
const HOLD = 620
const FOLD = 280

interface Held {
  /** Whether it was done before. Until it leaves, it keeps that place in the list. */
  was: boolean
  leaving: boolean
}

const still = () => typeof window.matchMedia !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches
const rowOf = (id: string) => document.querySelector<HTMLElement>(`[data-task-id="${CSS.escape(id)}"]`)
const STAYS = '.row[data-task-id]:not([data-leaving])'
/** Where the keyboard goes when this row leaves: the next one in its list, else the next on the page, else adding a task or the day they were on. */
function after(row: HTMLElement): HTMLElement | null | undefined {
  const near = (rows: HTMLElement[]) => rows.find((r) => row.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING) ?? rows.at(-1)
  const others = (from: ParentNode | null) => [...(from?.querySelectorAll<HTMLElement>(STAYS) ?? [])].filter((r) => r !== row)
  const next = near(others(row.parentElement)) ?? near(others(document))
  return next ? next.querySelector<HTMLElement>('[role=checkbox]') : document.querySelector<HTMLElement>('.composer input, [data-rest]')
}

/**
 * Checking a task off saves at once, but its row stays a moment before it folds away, so a press is answered where it
 * was made and a slip can be undone with another. Only for presses in this list: a change from anywhere else shows right away.
 */
export function useSettling() {
  const toggleTask = useTaskStore((s) => s.toggleTask)
  const [held, setHeld] = useState<ReadonlyMap<string, Held>>(() => new Map())
  const timers = useRef(new Map<string, number>())
  useEffect(() => {
    const all = timers.current
    return () => all.forEach((t) => window.clearTimeout(t))
  }, [])

  return useMemo(() => {
    const put = (id: string, next: Held | null) =>
      setHeld((h) => {
        const copy = new Map(h)
        if (next) copy.set(id, next)
        else copy.delete(id)
        return copy
      })
    const release = (id: string) => {
      // The keyboard goes on to the next task instead of losing its place.
      const row = rowOf(id)
      if (row?.contains(document.activeElement)) after(row)?.focus({ preventScroll: true })
      timers.current.delete(id)
      put(id, null)
    }
    return {
      /** The tasks as the list should place them. */
      place: (tasks: Task[]): Task[] => {
        if (!held.size) return tasks
        return tasks.map((t) => {
          const h = held.get(t.id)
          return h && h.was !== t.done ? { ...t, done: h.was } : t
        })
      },
      leaving: (id: string) => held.get(id)?.leaving ?? false,
      toggle: (task: Task) => {
        toggleTask(task.id)
        window.clearTimeout(timers.current.get(task.id))
        // Pressed again before it left: it stays.
        if (held.has(task.id)) {
          timers.current.delete(task.id)
          return put(task.id, null)
        }
        if (still()) return
        put(task.id, { was: task.done, leaving: false })
        timers.current.set(
          task.id,
          window.setTimeout(() => {
            put(task.id, { was: task.done, leaving: true })
            timers.current.set(task.id, window.setTimeout(() => release(task.id), FOLD))
          }, HOLD),
        )
      },
    }
  }, [held, toggleTask])
}

/** Whether a list has been on the page for a moment. What arrives after that unfolds into place. */
export function useSettled(): boolean {
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    const frame = requestAnimationFrame(() => setSettled(true))
    return () => cancelAnimationFrame(frame)
  }, [])
  return settled
}
