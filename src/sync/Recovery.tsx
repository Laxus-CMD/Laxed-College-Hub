import { CloudOff, Hourglass, RefreshCw, WifiOff } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/cn'

/**
 * What the student sees when loading or saving does not go well. Each one says what happened, what
 * still works, and offers one main action. Only theme tokens, so every theme matches.
 */

/** A strip above the page content. Quiet: the page below stays usable. */
export function Notice({ title, text, tone = 'warn', children, icon }: { title: string; text: string; tone?: 'bad' | 'warn'; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div role="alert" className="mb-6 flex flex-wrap items-center gap-x-3.5 gap-y-2.5 rounded-2xl border border-line bg-surface py-3 pr-3 pl-5 shadow-card">
      {icon ? (
        <span aria-hidden="true" className={cn('grid size-8 shrink-0 place-items-center rounded-full bg-fill', tone === 'bad' ? 'text-bad' : 'text-warn')}>
          {icon}
        </span>
      ) : null}
      <div className="min-w-56 flex-1">
        <p className={cn('text-[14px] font-semibold', tone === 'bad' ? 'text-bad' : 'text-warn')}>
          {title}
          {/* Read aloud as one sentence pair; invisible on screen. */}
          <span className="sr-only">. </span>
        </p>
        <p className="mt-0.5 text-[13.5px] text-muted">{text}</p>
      </div>
      {children}
    </div>
  )
}

export const OfflineNotice = () => <Notice title="You're offline" text="You can still use what's saved on this device." icon={<WifiOff className="size-4" />} />

export type LoadProblem = 'slow' | 'failed' | 'offline'

/**
 * Stands where a section's content would be, when there is none to show. The menu around it keeps
 * working. `onRefresh` is only passed when reloading the page is the right recovery and cannot lose
 * an edit.
 */
export function LoadRecovery({
  problem,
  retrying,
  detail,
  onRetry,
  onRefresh,
  keptChanges,
  attempt = 0,
  focus = false,
}: {
  problem: LoadProblem
  retrying: boolean
  detail?: string | null
  onRetry: () => void
  onRefresh?: () => void
  /** Edits from before are kept on this device and will be saved once this loads. */
  keptChanges?: boolean
  /** Which try this is. A new one makes the status text speak again even if the words are the same. */
  attempt?: number
  /** Move focus to the heading. Only for results of something the student did, never for a timer. */
  focus?: boolean
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  // After a retry ends, focus returns to the card so a keyboard user is not left on the page behind it.
  useEffect(() => {
    if (focus && !retrying) heading.current?.focus({ preventScroll: true })
  }, [focus, problem, retrying])

  const slow = problem === 'slow'
  const offline = problem === 'offline'
  const title = slow ? 'That took longer than expected' : offline ? "You're offline" : "We couldn't load this section"
  const text = retrying
    ? 'Trying again…'
    : slow
      ? onRefresh
        ? 'Please refresh and try again.'
        : 'Your connection may be slow. You can try again, or keep waiting.'
      : offline
        ? "This section isn't saved on this device yet. Reconnect and try again."
        : (detail ?? 'The rest of College Hub still works.')
  const Icon = slow ? Hourglass : offline ? WifiOff : CloudOff

  return (
    <section aria-labelledby="load-recovery" className="mx-auto mt-6 flex max-w-lg flex-col items-center gap-3 rounded-2xl border border-line bg-surface px-6 py-10 text-center shadow-card sm:mt-10">
      <span aria-hidden="true" className="grid size-12 place-items-center rounded-2xl bg-fill text-muted">
        <Icon className="size-6" />
      </span>
      <h2 id="load-recovery" ref={heading} tabIndex={-1} className="text-[18px] font-semibold tracking-[-0.01em] text-balance outline-none">
        {title}
      </h2>
      {/* Spoken when a try starts and when it ends badly: the text changes. */}
      <p key={attempt} role={retrying ? 'status' : 'alert'} className="text-[14px] text-muted">
        {text}
      </p>
      {keptChanges ? (
        <p role="note" className="rounded-xl bg-fill px-3.5 py-2.5 text-[13px] text-muted">
          Changes you made before are saved on this device. They will be saved to your account once this loads.
        </p>
      ) : null}
      <Button variant="primary" size="lg" className="mt-1" disabled={retrying} aria-busy={retrying} onClick={onRefresh && slow && !retrying ? onRefresh : onRetry}>
        <RefreshCw className={cn('size-4', retrying && 'animate-spin')} aria-hidden="true" />
        {retrying ? 'Trying again…' : onRefresh && slow ? 'Refresh page' : 'Try again'}
      </Button>
    </section>
  )
}
