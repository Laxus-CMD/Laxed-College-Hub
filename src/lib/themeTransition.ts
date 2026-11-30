import { applyThemeToDom, resolveMode, useThemeStore } from '@/store/useThemeStore'
import type { ModePreference } from '@/lib/themes'

/**
 * Changing light and dark: the new theme spreads over the old one out of the button that was
 * pressed, as a rounded, softly feathered edge.
 *
 * The browser takes a picture of the page before and after the change (View Transitions). The
 * "after" picture is revealed by a CSS mask that grows (see "Theme change" in index.css). It is one
 * declarative animation: no script runs per frame, and the real page is already in its final state,
 * so nothing reflows. While it runs, backdrop blurs are switched off (class theme-flow) because
 * they are the most expensive thing to redraw.
 *
 * - Browsers without View Transitions get the plain color crossfade (see applyThemeToDom).
 * - prefers-reduced-motion switches at once.
 * - Pressing again mid-flow finishes the running one and starts from the latest choice.
 */

type Doc = Document & { startViewTransition?: (update: () => void) => { finished: Promise<void>; skipTransition: () => void } }

let running: { skipTransition: () => void } | null = null

const prefersReducedMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Chooses light, dark or system. The choice is saved at once, whatever the animation does. */
export function changeThemeMode(next: ModePreference, from?: Element | null): void {
  const doc = document as Doc
  const visible = resolveMode(useThemeStore.getState().theme) !== resolveMode(next)

  running?.skipTransition()
  running = null

  if (!visible || typeof doc.startViewTransition !== 'function' || prefersReducedMotion()) {
    useThemeStore.getState().setTheme(next)
    // No transition: useApplyTheme crossfades the colors, or reduced motion switches at once.
    if (prefersReducedMotion()) applyThemeToDom({ crossfade: false })
    return
  }

  const root = document.documentElement
  // Saved before the picture is taken, so React's re-render is not part of the transition.
  useThemeStore.getState().setTheme(next)
  // Where the reveal starts: the middle of the pressed control, or of the screen.
  const box = from?.getBoundingClientRect()
  const has = box && (box.width || box.height)
  root.style.setProperty('--rx', `${has ? box.left + box.width / 2 : window.innerWidth / 2}px`)
  root.style.setProperty('--ry', `${has ? box.top + box.height / 2 : window.innerHeight / 2}px`)
  root.classList.add('theme-flow')
  const transition = doc.startViewTransition(() => {
    applyThemeToDom({ crossfade: false })
  })
  running = transition
  transition.finished.finally(() => {
    if (running === transition) running = null
    // A newer transition may have taken over: only the last one clears the class.
    if (!running) {
      root.classList.remove('theme-flow')
      root.style.removeProperty('--rx')
      root.style.removeProperty('--ry')
    }
  })
}
