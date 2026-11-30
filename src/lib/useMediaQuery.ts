import { useSyncExternalStore } from 'react'

/** Whether a media query matches, kept current. False where matchMedia does not exist (tests). */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      if (typeof window.matchMedia !== 'function') return () => {}
      const mq = window.matchMedia(query)
      mq.addEventListener('change', onChange)
      return () => mq.removeEventListener('change', onChange)
    },
    () => (typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : false),
    () => false,
  )
}

/** The widths where the sidebar sits beside the page; below it the menu is a bottom bar. */
export const useIsDesktop = () => useMediaQuery('(min-width: 1024px)')
