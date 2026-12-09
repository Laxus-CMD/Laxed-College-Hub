import { useEffect, useState } from 'react'

/** Asks the browser to keep notebooks (best effort), and reports when the device is nearly out of room for them. */
export function useStorageHealth(): { low: boolean } {
  const [low, setLow] = useState(false)
  useEffect(() => {
    const s = typeof navigator === 'undefined' ? undefined : navigator.storage
    if (!s) return
    void s.persist?.().catch(() => false)
    let live = true
    const check = () =>
      void s.estimate?.().then(
        (e) => live && setLow(!!e.quota && !!e.usage && e.usage / e.quota > 0.85),
        () => {},
      )
    check()
    const timer = window.setInterval(check, 60_000)
    return () => {
      live = false
      window.clearInterval(timer)
    }
  }, [])
  return { low }
}
