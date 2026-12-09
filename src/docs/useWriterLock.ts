import { useEffect, useState } from 'react'

/**
 * One tab writes to a notebook at a time. The writer holds a Web Lock named for the owner and notebook; any other tab
 * reads, and becomes the writer by itself when the first one closes. Without Web Locks nothing can be promised, so the
 * tab says so instead of pretending.
 */
export type Writer = 'checking' | 'writer' | 'reader' | 'unsupported'

export function useWriterLock(ownerKey: string, docId: string): Writer {
  const [state, setState] = useState<{ key: string; writer: Writer } | null>(null)
  const key = `chdoc:${ownerKey}:${docId}`
  useEffect(() => {
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
    if (!locks) return
    const abort = new AbortController()
    let release: (() => void) | null = null
    // Holds the lock until the notebook closes.
    const hold = () =>
      new Promise<void>((resolve) => {
        release = resolve
      })
    void locks.request(key, { ifAvailable: true }, async (lock) => {
      if (lock) {
        setState({ key, writer: 'writer' })
        return hold()
      }
      setState({ key, writer: 'reader' })
      // Wait in line: when the other tab closes, this one takes over.
      await locks
        .request(key, { signal: abort.signal }, async () => {
          setState({ key, writer: 'writer' })
          return hold()
        })
        .catch(() => {})
    })
    return () => {
      abort.abort()
      release?.()
    }
  }, [key])
  if (typeof navigator === 'undefined' || !navigator.locks) return 'unsupported'
  return state?.key === key ? state.writer : 'checking'
}
