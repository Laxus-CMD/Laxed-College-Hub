import { useEffect, useRef, useState } from 'react'
import type { Db } from './db'
import type { PdfBackground } from './objects'
import { loadWithPdfJs, type PdfLoader } from './pdf'
import { documentFor } from './pdfCache'

/** The PDF page under the ink. Renders the page it is given, cancels when the page changes, and says so when it cannot. */
export function PdfPageCanvas({ db, bg, className, load = loadWithPdfJs }: { db: Db | null; bg: PdfBackground; className?: string; load?: PdfLoader }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [state, setState] = useState<{ key: string; status: 'ok' | 'failed' } | null>(null)
  const key = `${bg.asset}:${bg.page}:${bg.w}`
  const status = state?.key === key ? state.status : 'loading'

  useEffect(() => {
    const c = ref.current
    if (!db || !c) return
    let live = true
    let cancel = () => {}
    const lease=documentFor(db,bg.asset,load)
    lease.doc
      .then((doc) => {
        if (!live) return
        const job = doc.render(bg.page, c, c.clientWidth || bg.w)
        cancel = job.cancel
        return job.done
      })
      .then(() => live && setState({ key, status: 'ok' }))
      .catch(() => live && setState({ key, status: 'failed' }))
    return () => {
      live = false
      cancel()
      lease.release()
    }
  }, [db, bg.asset, bg.page, bg.w, key, load])

  return (
    <>
      <canvas ref={ref} aria-hidden="true" className={className} style={{ background: '#fff', aspectRatio: `${bg.w} / ${bg.h}` }} />
      {status !== 'ok' ? (
        <p role={status === 'failed' ? 'alert' : 'status'} className="absolute inset-x-0 top-3 text-center text-[13px] text-muted">
          {status === 'failed' ? 'This PDF page could not be shown. Your writing on it is safe.' : 'Opening the PDF page…'}
        </p>
      ) : null}
    </>
  )
}
