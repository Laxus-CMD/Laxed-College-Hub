import { useEffect } from 'react'

/**
 * Marks <html data-kb="open"> while a text field has focus on a touch screen, so the fixed bottom bar can
 * slide out of the way and leave the form the whole visible height. See `.mobile-nav` in index.css.
 */
export function useKeyboardOpen(): void {
  useEffect(() => {
    const root = document.documentElement
    const typing = (el: EventTarget | null) => el instanceof HTMLElement && el.matches('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]):not([type=submit]), textarea, select, [contenteditable=""], [contenteditable="true"]')
    let timer: number | undefined
    const onIn = (e: FocusEvent) => {
      window.clearTimeout(timer)
      if (typing(e.target)) root.dataset.kb = 'open'
    }
    const onOut = () => {
      window.clearTimeout(timer)
      // Focus moving from one field to the next must not make the bar flicker back.
      timer = window.setTimeout(() => {
        if (!typing(document.activeElement)) delete root.dataset.kb
      }, 120)
    }
    document.addEventListener('focusin', onIn)
    document.addEventListener('focusout', onOut)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('focusin', onIn)
      document.removeEventListener('focusout', onOut)
      delete root.dataset.kb
    }
  }, [])
}
