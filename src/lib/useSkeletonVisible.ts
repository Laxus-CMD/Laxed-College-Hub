import { useEffect, useState } from 'react'

/** A loading that ends sooner than this never shows a skeleton, so quick loads do not flash. */
export const SKELETON_DELAY_MS = 150

/**
 * True once `loading` has lasted longer than the delay. Ready content is never held back:
 * when loading is false this is false at once, in the same render.
 */
export function useSkeletonVisible(loading: boolean, delay = SKELETON_DELAY_MS): boolean {
  const [late, setLate] = useState(false)
  useEffect(() => {
    if (!loading) return
    const id = window.setTimeout(() => setLate(true), delay)
    return () => {
      window.clearTimeout(id)
      setLate(false)
    }
  }, [loading, delay])
  return loading && late
}
