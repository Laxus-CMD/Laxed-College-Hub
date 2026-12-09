import { CloudOff, WifiOff } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { PageSkeleton } from '@/app/PageSkeletons'
import { ThemeSegmented } from '@/app/ThemeToggle'
import { Button } from '@/components/ui/Button'
import { Dot } from '@/components/ui/Chip'
import { useApplyTheme, useThemeStore } from '@/store/useThemeStore'
import { LoadRecovery, Notice, OfflineNotice } from '@/sync/Recovery'

/**
 * Development only (open `#/lab`). Every loading and recovery state on one page, drawn with the real
 * components, so each can be looked at in both themes and at phone and desktop widths without
 * breaking the network. It is not part of the production build.
 */

function Frame({ n, title, note, children }: { n: number; title: string; note: string; children: ReactNode }) {
  return (
    <section className="rounded-3xl border border-line bg-canvas p-4 sm:p-6">
      <header className="mb-4 flex items-baseline gap-3">
        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-fill-strong text-[12px] font-semibold">{n}</span>
        <div>
          <h2 className="text-[15px] font-semibold">{title}</h2>
          <p className="text-[13px] text-muted">{note}</p>
        </div>
      </header>
      {children}
    </section>
  )
}

const Status = ({ color, text, extra }: { color: string; text: string; extra?: string }) => (
  <p className="mb-4 flex items-center gap-1.5 text-[12.5px] text-muted">
    <Dot color={color} className="size-1.5" />
    {text}
    {extra ? <span className="text-faint">· {extra}</span> : null}
  </p>
)

/** A slow load that runs for real, on a short clock: skeleton, then "took longer", then a retry that works. */
function LiveSlowLoad() {
  const [step, setStep] = useState<'waiting' | 'slow' | 'retrying' | 'done'>('waiting')
  const [run, setRun] = useState(0)
  useEffect(() => {
    if (step === 'waiting') {
      const id = setTimeout(() => setStep('slow'), 3500)
      return () => clearTimeout(id)
    }
    if (step === 'retrying') {
      const id = setTimeout(() => setStep('done'), 1400)
      return () => clearTimeout(id)
    }
  }, [step, run])
  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p role="status" className="text-[12.5px] text-muted">
          {step === 'waiting' ? 'Loading… (3.5 s here, 8 s in the app)' : step === 'slow' ? 'Slow: the skeleton gives way to a way out' : step === 'retrying' ? 'Retrying only this section' : 'Loaded'}
        </p>
        <Button size="sm" onClick={() => (setStep('waiting'), setRun((n) => n + 1))}>
          Replay
        </Button>
      </div>
      {step === 'waiting' ? (
        <PageSkeleton route="assignments" />
      ) : step === 'done' ? (
        <p className="rounded-2xl border border-line bg-surface p-8 text-center text-[14px] text-muted shadow-card">Your tasks appear here.</p>
      ) : (
        <LoadRecovery problem="slow" retrying={step === 'retrying'} onRetry={() => setStep('retrying')} />
      )}
    </div>
  )
}

export default function StateLab() {
  useApplyTheme()
  // #/lab?dark or #/lab?light picks a theme, for screenshots.
  useEffect(() => {
    const want = /[?&](dark|light)/.exec(window.location.hash)?.[1]
    if (want) useThemeStore.getState().setTheme(want as 'dark' | 'light')
  }, [])
  return (
    <div className="mx-auto flex max-w-[1100px] flex-col gap-6 px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-semibold tracking-[-0.025em]">Loading and recovery states</h1>
          <p className="text-[14px] text-muted">The real components, one state each. Switch the theme here, and resize the window for phone or desktop.</p>
        </div>
        <ThemeSegmented showLabels />
      </header>

      <Frame n={1} title="Loading, live" note="Skeleton after a short pause, then one way out if it runs long. Retry gets its own clock.">
        <LiveSlowLoad />
      </Frame>

      <Frame n={2} title="Loading: the page skeleton" note="Matches the real layout. The menu stays up; shimmer is off with reduced motion.">
        <PageSkeleton route="overview" />
      </Frame>

      <Frame n={3} title="Offline, with what is saved" note="The page stays fully usable. One compact notice, no action needed.">
        <Status color="var(--color-warn)" text="On this device" />
        <OfflineNotice />
        <p className="rounded-2xl border border-line bg-surface p-5 text-[14px] text-muted shadow-card">Your schedule, tasks and notes are still here and editable.</p>
      </Frame>

      <Frame n={4} title="Offline, nothing saved yet" note="Honest about what is missing. One action.">
        <LoadRecovery problem="offline" retrying={false} onRetry={() => {}} />
      </Frame>

      <Frame n={5} title="One section could not load" note="Retries only that request. The rest of the dashboard keeps working.">
        <LoadRecovery problem="failed" retrying={false} detail="College Hub is temporarily unavailable." onRetry={() => {}} keptChanges />
      </Frame>

      <Frame n={6} title="Trouble connecting, changes are safe" note="Names the operation that failed (syncing to the account) and only says “saved on this device” because it is.">
        <Status color="var(--color-warn)" text="On this device" />
        <Notice title="We're having trouble connecting" text="Your changes are saved on this device. We couldn't sync them to your account." icon={<CloudOff className="size-4" />}>
          <Button variant="primary" size="sm">
            Retry sync
          </Button>
        </Notice>
      </Frame>

      <Frame n={7} title="Offline with unsynced changes" note="Same strip, different cause, so the wording changes with it.">
        <Notice title="You're offline" text="Your changes are saved on this device. They'll sync to your account when you're back online." icon={<WifiOff className="size-4" />}>
          <Button variant="primary" size="sm">
            Retry sync
          </Button>
        </Notice>
      </Frame>

      <Frame n={8} title="Local save failed, edits pending" note="Never claims they are saved. Edits stay on screen; the retry only rewrites what is already there.">
        <Status color="var(--color-bad)" text="Not saved" />
        <Notice
          tone="bad"
          title="Your latest changes haven't been saved on this device"
          text="This browser is not letting College Hub save. Your edits are still here, but they will be gone if you close this page."
          icon={<CloudOff className="size-4" />}
        >
          <Button variant="primary" size="sm">
            Retry save
          </Button>
          <Button size="sm">Download my data</Button>
        </Notice>
      </Frame>

      <Frame n={9} title="Took too long, refresh is safe" note="Only offered after a retry, and only when no edit could be lost.">
        <LoadRecovery problem="slow" retrying={false} onRetry={() => {}} onRefresh={() => {}} />
      </Frame>

      <Frame n={10} title="Background refresh" note="Existing content stays; a small indicator says a check is running.">
        <Status color="var(--color-good)" text="Saved" extra="Checking for updates…" />
        <p className="rounded-2xl border border-line bg-surface p-5 text-[14px] text-muted shadow-card">Everything on the page stays exactly as it is.</p>
      </Frame>
    </div>
  )
}
