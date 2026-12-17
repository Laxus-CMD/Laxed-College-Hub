import { useEffect, useRef } from 'react'
import { drawMath } from './math'

/** An equation outside the editor: in print and when comparing two versions. */
export function MathText({ tex, display = false }: { tex: string; display?: boolean }) {
  const el = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (el.current) drawMath(el.current, tex, display)
  }, [tex, display])
  return <span ref={el} className={display ? 'block overflow-x-auto' : undefined} />
}
