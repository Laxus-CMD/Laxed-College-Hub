import { AlertTriangle, CloudOff, GraduationCap, RefreshCw } from 'lucide-react'
import { Component, useEffect, useRef, useState, type ErrorInfo, type ReactNode } from 'react'
import { Button } from '@/components/ui/Button'
import { downloadLocalBackup } from '@/lib/localBackup'
import { navigate } from '@/lib/route'

/**
 * Recovery screens. Each full page has one primary action. They use only theme tokens, so they match
 * every light and dark theme, and the root ones avoid the app's stores so they still work when the
 * app itself is what failed.
 */

/** The shell of a full-page message. The heading takes focus so keyboard and screen reader users start there. */
export function ErrorPage({ icon, title, children, actions }: { icon?: ReactNode; title: string; children?: ReactNode; actions: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  return (
    <main className="grid min-h-[min(100svh,46rem)] place-items-center px-4 py-10">
      <div className="flex w-full max-w-[26rem] flex-col items-center gap-4 text-center">
        {icon ?? (
          <span className="grid size-14 place-items-center rounded-2xl bg-accent-fill text-on-accent shadow-thumb">
            <GraduationCap className="size-8" aria-hidden="true" />
          </span>
        )}
        <h1 ref={heading} tabIndex={-1} className="text-[26px] leading-tight font-semibold tracking-[-0.025em] text-balance outline-none">
          {title}
        </h1>
        {children}
        <div className="mt-1 flex flex-wrap justify-center gap-2.5">{actions}</div>
      </div>
    </main>
  )
}

/** A tiny timetable with one empty slot, drawn in the theme's own colors. */
function Timetable() {
  const days = 5
  const rows = 3
  return (
    <svg viewBox="0 0 180 120" role="img" aria-label="A timetable with one empty slot" className="w-44 text-line-strong">
      <rect x="1" y="1" width="178" height="118" rx="14" className="fill-surface stroke-line" strokeWidth="1.5" />
      <rect x="1" y="1" width="178" height="26" rx="14" className="fill-fill" />
      <rect x="1" y="14" width="178" height="13" className="fill-fill" />
      {Array.from({ length: days }, (_, d) =>
        Array.from({ length: rows }, (_, r) => {
          const missing = d === 3 && r === 1
          return (
            <rect
              key={`${d}-${r}`}
              x={12 + d * 33}
              y={36 + r * 26}
              width="27"
              height="19"
              rx="6"
              className={missing ? 'fill-none stroke-accent' : 'fill-accent-fill'}
              strokeWidth={missing ? 1.5 : 0}
              strokeDasharray={missing ? '3 3' : undefined}
              opacity={missing ? 1 : 0.12 + ((d + r * 2) % 4) * 0.1}
            />
          )
        }),
      )}
      {Array.from({ length: days }, (_, d) => (
        <rect key={d} x={18 + d * 33} y="10" width="15" height="5" rx="2.5" className="fill-line-strong" />
      ))}
    </svg>
  )
}

/** An address the app does not have. */
export function NotFoundPage() {
  return (
    <ErrorPage
      icon={<Timetable />}
      title="This page isn't on your schedule"
      actions={
        <Button variant="primary" size="lg" onClick={() => navigate('overview')}>
          Back to dashboard
        </Button>
      }
    >
      <p className="text-[15px] text-muted">The link may be old, or mistyped. Your schedule, tasks and notes are all still where you left them.</p>
    </ErrorPage>
  )
}

function BackupButton() {
  const [done, setDone] = useState<string | null>(null)
  return (
    <>
      <Button
        onClick={() =>
          void downloadLocalBackup().then((kind) => setDone(kind === 'backup' ? 'Backup downloaded.' : 'Backup downloaded as a raw file. It keeps your data, but can not be imported directly.'))
        }
      >
        Download local backup
      </Button>
      <p role="status" className="basis-full text-[13px] text-muted">
        {done}
      </p>
    </>
  )
}

// ---------------------------------------------------------------------------------------------
// Boundaries
// ---------------------------------------------------------------------------------------------

interface BoundaryProps {
  children: ReactNode
  fallback: (reset: () => void, error: Error) => ReactNode
}

/** Catches errors thrown while rendering below it, and shows `fallback` instead of a blank page. */
export class ErrorBoundary extends Component<BoundaryProps, { error: Error | null }> {
  state: { error: Error | null } = { error: null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('College Hub error:', error, info.componentStack)
  }
  reset = () => this.setState({ error: null })
  render() {
    return this.state.error ? this.props.fallback(this.reset, this.state.error) : this.props.children
  }
}

/** The last line of defence: nothing else could recover, so reload. Also used when the app's code fails to load at all. */
export function RootFallback() {
  return (
    <ErrorPage
      icon={
        <span className="grid size-14 place-items-center rounded-2xl bg-fill text-bad">
          <AlertTriangle className="size-8" aria-hidden="true" />
        </span>
      }
      title="Something went wrong"
      actions={
        <>
          <Button variant="primary" size="lg" onClick={() => window.location.reload()}>
            <RefreshCw className="size-4" aria-hidden="true" />
            Reload College Hub
          </Button>
          <BackupButton />
        </>
      }
    >
      <p role="alert" className="text-[15px] text-muted">
        College Hub ran into a problem it could not recover from. What you saved on this device is still here.
      </p>
    </ErrorPage>
  )
}

/** One page failed; the menu and everything else still work. */
export function SectionFallback({ onRetry }: { onRetry: () => void }) {
  return (
    <section role="alert" className="mx-auto mt-6 flex max-w-lg flex-col items-center gap-3 rounded-2xl border border-line bg-surface px-6 py-10 text-center shadow-card">
      <CloudOff className="size-7 text-bad" aria-hidden="true" />
      <h2 className="text-[17px] font-semibold tracking-[-0.01em]">This section ran into a problem</h2>
      <p className="text-[13.5px] text-muted">The rest of College Hub is fine, and your data is safe on this device.</p>
      <div className="flex flex-wrap justify-center gap-2.5">
        <Button variant="primary" onClick={onRetry}>
          Retry this section
        </Button>
        <BackupButton />
      </div>
    </section>
  )
}
