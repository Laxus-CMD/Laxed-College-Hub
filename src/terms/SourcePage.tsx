import { Skeleton } from '@/components/ui/Skeleton'
import { ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react'
import { IconButton } from '@/components/ui/Button'
import { useEffect, useRef, useState } from 'react'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

export default function SourcePage({ url, page, open }: { url: string; page: number; open: (page: number) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [count, set] = useState(0)
  const [result, finish] = useState<{ page: number; ok: boolean }>()
  const loading = result?.page !== page
  const error = !loading && !result?.ok
  useEffect(() => {
    let cancelled = false
    let release = () => {}
    async function render() {
      const pdf = await import('pdfjs-dist')
      if (cancelled) return
      pdf.GlobalWorkerOptions.workerSrc = worker
      const job = pdf.getDocument({ url })
      release = () => {
        void job.destroy()
      }
      const doc = await job.promise
      if (cancelled) return
      set(doc.numPages)
      const p = await doc.getPage(page)
      if (cancelled || !canvas.current) return
      const viewport = p.getViewport({ scale: 1100 / p.getViewport({ scale: 1 }).width })
      canvas.current.width = viewport.width
      canvas.current.height = viewport.height
      await p.render({ canvas: canvas.current, viewport }).promise
      if (!cancelled) finish({ page, ok: true })
    }
    render().catch(() => {
      if (!cancelled) finish({ page, ok: false })
    })
    return () => {
      cancelled = true
      release()
    }
  }, [page, url])
  return (
    <aside className="min-w-0 self-start md:sticky md:top-0">
      <div className="flex items-center justify-between gap-2 py-2">
        <IconButton label="Previous page" disabled={page <= 1} onClick={() => open(page - 1)}>
          <ChevronLeft size={17} />
        </IconButton>
        <a
          className="flex min-h-10 items-center gap-2 text-accent hover:underline"
          target="_blank"
          rel="noreferrer"
          href={url + '#page=' + page}
        >
          <ExternalLink size={14} />
          Open PDF · {page} / {count || '...'}
        </a>
        <IconButton label="Next page" disabled={page >= count} onClick={() => open(page + 1)}>
          <ChevronRight size={17} />
        </IconButton>
      </div>
      {error ? <p>Preview unavailable. Open the PDF to check this page.</p> : null}
      <div className="max-h-[38vh] overflow-auto rounded-2xl border border-line bg-fill p-2 md:max-h-[68vh]">
        {loading && <Skeleton className="aspect-[.77] w-full rounded-xl" />}
        <canvas
          hidden={loading || error}
          aria-busy={loading}
          key={page}
          className="w-full rounded-lg shadow-sm"
          ref={canvas}
          aria-label={'Source page ' + page}
        />
      </div>
    </aside>
  )
}
