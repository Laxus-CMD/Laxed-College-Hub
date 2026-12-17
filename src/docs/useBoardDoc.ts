import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import type { Db, DocMeta } from './db'
import { describeError } from './errors'
import type { Page } from './ink'
import { PenRest } from './penRest'
import { loadDocument, savePage } from './pages'
import { renameDoc } from './registry'
import { useWriterLock } from './useWriterLock'

const WAIT = 350

/**
 * Keeps a whiteboard on this device. Changes are written together a moment after they are made, and at once when the
 * student leaves. "Saved" is only said once the database has it. One tab writes at a time; any other only looks.
 */
export function useBoardDoc(db: Db, owner: string, first: DocMeta, firstPage: Page, busy: RefObject<boolean>) {
  const [meta, setMeta] = useState(first)
  const [page, setPage] = useState(firstPage)
  const [status, setStatus] = useState<'saved' | 'saving' | 'failed'>('saved')
  const [problem, setProblem] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const latest = useRef(firstPage)
  const rev = useRef(firstPage.rev)
  const dirty = useRef(false)
  const [rest] = useState(() => new PenRest(WAIT))
  /** The page React shows, which falls behind while someone writes. */
  const shown = useRef(firstPage)
  const show = useCallback((next: Page) => {
    shown.current = next
    setPage(next)
  }, [])
  /** Shows the newest page now, if what is shown is behind. */
  const catchUp = useCallback(() => {
    if (shown.current !== latest.current) show(latest.current)
  }, [show])
  const pending = useRef<Promise<unknown>>(Promise.resolve())
  const id = first.id

  /** Writes whatever is new, after anything already being written. Says whether all of it is kept. */
  const write = useCallback((): Promise<boolean> => {
    rest.cancel()
    catchUp()
    const run = pending.current.then(async () => {
      while (dirty.current) {
        const next = latest.current
        dirty.current = false
        try {
          await savePage(db, id, next, Date.now(), rev.current)
          rev.current = next.rev
        } catch (err) {
          dirty.current = true
          setProblem(describeError(err))
          setStatus('failed')
          return false
        }
      }
      setStatus((s) => {
        if (s === 'failed') setProblem(null)
        return 'saved'
      })
      return true
    })
    pending.current = run
    return run
  }, [db, id, rest, catchUp])

  // Before the lock below, so that on closing the last change is on its way before another tab may write.
  useEffect(() => {
    const now = () => void (dirty.current && write())
    const hidden = () => document.visibilityState === 'hidden' && now()
    window.addEventListener('pagehide', now)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      window.removeEventListener('pagehide', now)
      document.removeEventListener('visibilitychange', hidden)
      now()
    }
  }, [write])
  const writer = useWriterLock(owner, id, pending)

  // Another tab may have written since this one read the board.
  useEffect(() => {
    if (writer !== 'writer') return
    let live = true
    loadDocument(db, id).then(
      (fresh) => {
        if (!live) return
        const p = fresh?.pages[0]
        if (!fresh || !p) return setProblem('This whiteboard is no longer on this device.')
        latest.current = p
        rev.current = p.rev
        setMeta(fresh.meta)
        show(p)
        setReady(true)
      },
      (err: unknown) => live && setProblem(describeError(err)),
    )
    return () => {
      live = false
    }
  }, [writer, db, id, show])

  const change = useCallback(
    /** `drawn` when the change is a stroke that is on the screen already. Then nothing in React moves until the pen rests. */
    (next: Page, drawn = false) => {
      latest.current = next
      dirty.current = true
      if (!drawn) show(next)
      setStatus((s) => (s === 'failed' ? s : 'saving'))
      if (rest.waiting && !drawn) return
      // Each stroke starts the wait again, so a word is written down once and not letter by letter. And never in the
      // middle of one: writing a full board takes a few milliseconds the pen would feel.
      rest.later(
        () => void write(),
        () => busy.current,
      )
    },
    [busy, write, show, rest],
  )

  const rename = async (title: string) => {
    try {
      const next = await renameDoc(db, id, title)
      if (!next) throw new Error('This whiteboard is no longer on this device.')
      setMeta((m) => ({ ...m, title: next.title }))
    } catch (err) {
      setProblem(describeError(err))
    }
  }

  useEffect(() => {
    if (status === 'saved') return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [status])

  const readOnly = !!page.locked || (writer !== 'unsupported' && (writer !== 'writer' || !ready))
  return { meta, page, latest, status, problem, writer, readOnly, change, catchUp, write, rename }
}
