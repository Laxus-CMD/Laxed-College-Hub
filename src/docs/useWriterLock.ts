import { useEffect, useState, type RefObject } from 'react'

/**
 * One tab writes to a notebook at a time. The writer holds a Web Lock named for the owner and notebook; any other tab
 * reads, and becomes the writer by itself when the first one closes. Without Web Locks nothing can be promised, so the
 * tab says so instead of pretending.
 */
export type Writer = 'checking' | 'writer' | 'reader' | 'unsupported'

/** The notebooks open for writing in any tab, or null when this browser cannot say. */
export async function openNotebooks(ownerKey: string): Promise<Set<string> | null> {
  if (typeof navigator === 'undefined' || !navigator.locks?.query) return null
  const prefix = `chdoc:${ownerKey}:`
  const { held = [] } = await navigator.locks.query()
  return new Set(held.flatMap((l) => (l.name?.startsWith(prefix) ? [l.name.slice(prefix.length)] : [])))
}

export function useWriterLock(ownerKey: string, docId: string, pending?: RefObject<Promise<unknown>>): Writer {
  const [state, setState] = useState<{ key: string; writer: Writer } | null>(null)
  const key = `chdoc:${ownerKey}:${docId}`
  useEffect(() => {
    const drain=()=>pending?.current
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
      if (abort.signal.aborted) return
      if (lock) {
        setState({ key, writer: 'writer' })
        return hold()
      }
      setState({ key, writer: 'reader' })
      // Wait in line: when the other tab closes, this one takes over.
      await locks
        .request(key, { signal: abort.signal }, async () => {
          if (abort.signal.aborted) return
          setState({ key, writer: 'writer' })
          return hold()
        })
        .catch(() => {})
    })
    return () => {
      abort.abort()
      const finish = release
      if (finish) void Promise.resolve(drain()).finally(finish)
    }
  }, [key,pending])
  if (typeof navigator === 'undefined' || !navigator.locks) return 'unsupported'
  return state?.key === key ? state.writer : 'checking'
}
