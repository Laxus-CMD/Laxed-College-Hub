import { useEffect, useState } from 'react'

/** How long a section may load before the page stops waiting quietly and offers a way out. */
export const SLOW_AFTER_MS = 8000

/**
 * True once `loading` has gone on for `after` ms. `attempt` restarts the clock: a retry gets its
 * own full wait, and the previous try's timer can never mark the new one slow.
 */
export function useSlow(loading: boolean, attempt: number, after = SLOW_AFTER_MS): boolean {
  const [slowAt, setSlowAt] = useState<number | null>(null)
  useEffect(() => {
    if (!loading) return
    const id = window.setTimeout(() => setSlowAt(attempt), after)
    return () => window.clearTimeout(id)
  }, [loading, attempt, after])
  return loading && slowAt === attempt
}
