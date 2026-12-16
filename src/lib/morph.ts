import { openDocument, openShelf } from './route'

/**
 * Moves things from where they were to where they now are, instead of swapping one screen for another. It uses the
 * browser's own view transitions; without them, or when the student asked for less motion, the change just happens.
 */

export type Named = [name: string, el: Element | null | undefined]

let run = 0

export function morph(from: Named[], change: () => void | Promise<void>, to: () => Named[]): void {
  const doc = document as Document & { startViewTransition?: Document['startViewTransition'] }
  if (typeof doc.startViewTransition !== 'function' || document.visibilityState === 'hidden' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return void change()
  const mine = `m${++run}-`
  const marked = new Set<HTMLElement>()
  const clear = () => {
    // Only what this one named: another may have started since.
    for (const el of marked) if (el.style.viewTransitionName.startsWith(mine)) el.style.viewTransitionName = ''
    marked.clear()
  }
  const mark = (list: Named[]) => {
    clear()
    const used = new Set<string>()
    for (const [name, el] of list) {
      if (!(el instanceof HTMLElement) || used.has(name)) continue
      used.add(name)
      el.style.viewTransitionName = mine + name
      marked.add(el)
    }
  }
  mark(from)
  const root = document.documentElement
  root.dataset.morph = mine
  const t = doc.startViewTransition(async () => {
    await change()
    mark(to())
  })
  t.ready.catch(() => {})
  t.updateCallbackDone.catch(() => {})
  t.finished
    .catch(() => {})
    .finally(() => {
      clear()
      if (root.dataset.morph === mine) delete root.dataset.morph
    })
}

/** Waits until something is on the page, or gives up. The screen is held still meanwhile, so not for long. */
async function appears(selector: string, ms: number): Promise<void> {
  const end = performance.now() + ms
  while (!document.querySelector(selector) && performance.now() < end) await new Promise((r) => setTimeout(r, 12))
}

const sheet = (id: string) => document.querySelector(`[data-sheet="${CSS.escape(id)}"]`)
const PAGE = '.nb-paper, .brd'

/** A notebook grows out of its place on the shelf. */
export function openFrom(id: string): void {
  morph(
    [['page', sheet(id)]],
    async () => {
      openDocument(id)
      await appears(PAGE, 900)
    },
    () => [['page', document.querySelector(PAGE)]],
  )
}

/** And goes back to it. */
export function closeDocument(id: string): void {
  morph(
    [['page', document.querySelector(PAGE)]],
    async () => {
      openShelf()
      await appears('.nbk-shell, .shf', 500)
    },
    () => [['page', sheet(id)]],
  )
}
