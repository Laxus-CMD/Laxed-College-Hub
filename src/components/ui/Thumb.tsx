import { useLayoutEffect, useRef } from 'react'

/**
 * The raised part of a segmented control. It slides to whichever sibling is marked `data-on`, at that one's own size.
 * Put it first inside a `relative` box.
 */
export function Thumb({ at, className = 'rounded-[8px] bg-thumb shadow-thumb' }: { /** What is chosen. A change moves it. */ at: string; className?: string }) {
  const el = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const thumb = el.current
    const box = thumb?.parentElement
    if (!thumb || !box) return
    const place = () => {
      const on = box.querySelector<HTMLElement>('[data-on]')
      if (!on) return
      thumb.style.width = `${on.offsetWidth}px`
      thumb.style.height = `${on.offsetHeight}px`
      thumb.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`
    }
    place()
    // It starts where it belongs, and only slides from then on.
    const frame = requestAnimationFrame(() => (thumb.dataset.ready = ''))
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place)
    observer?.observe(box)
    return () => {
      cancelAnimationFrame(frame)
      observer?.disconnect()
    }
  }, [at])
  return <span ref={el} aria-hidden="true" className={`seg-thumb pointer-events-none absolute top-0 left-0 ${className}`} />
}
