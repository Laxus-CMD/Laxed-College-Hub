import type { MouseEvent } from 'react'
import { ArrowRight, Play } from 'lucide-react'
import type { NextClass } from '@/types'
import { Button } from '@/components/ui/Button'
import { ClockFace } from '@/features/hero/ClockFace'
import { cn } from '@/lib/cn'
import { navigate } from '@/lib/route'
import { dayDiff, describeDay, formatClock, formatDuration, formatShortDate, toMinutes, WEEKDAY_NAMES } from '@/lib/time'
import { useFocusLauncher, type LaunchOptions } from '@/features/pomodoro/focusLauncher'
import { useLastSession, type StudySession } from '@/features/study/studyLog'
import { useCourseMap } from '@/store/selectors'
import { useTaskStore } from '@/store/scoped'

/** When a past session ended, in words: "Today at 3:40 PM", "Yesterday at…", "Monday at…", "Oct 3". */
function whenEnded(at: Date, now: Date): string {
  const days = dayDiff(now, at)
  const time = formatClock(at.getHours() * 60 + at.getMinutes())
  if (days <= 0) return `Today at ${time}`
  if (days === 1) return `Yesterday at ${time}`
  if (days < 7) return `${WEEKDAY_NAMES[at.getDay()]} at ${time}`
  return formatShortDate(at)
}

/**
 * The hero's study mode: a calm place to start studying, pick up the last session, or,
 * once every task is done, permission to rest. Tasks, the schedule and study history are
 * read separately and never inferred from one another.
 */
export function StudyLaunchpad({ now, next }: { now: Date; next: NextClass | null }) {
  const courses = useCourseMap()
  const tasks = useTaskStore((s) => s.tasks)
  const last = useLastSession()
  const launch = useFocusLauncher((s) => s.launch)

  // "All done" needs tasks to have existed. Nobody has finished an empty list.
  const rest = tasks.length > 0 && tasks.every((t) => t.done)
  const study = (options: Omit<LaunchOptions, 'returnTo'>) => (e: MouseEvent<HTMLButtonElement>) =>
    launch?.({ ...options, returnTo: e.currentTarget })
  const nextCourse = next ? courses.get(next.session.courseId) : undefined

  return (
    <section
      aria-label="Right now"
      className="@container relative flex min-h-[232px] flex-col overflow-hidden rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-7"
    >
      {/* With nothing to pick up, the same clock as between classes keeps the time here too. */}
      {last ? null : <ClockFace now={now} className="pointer-events-none absolute -right-16 -bottom-[84px] size-[272px] text-ink max-sm:-right-24 max-sm:-bottom-[72px] max-sm:size-[190px]" />}
      <div className={cn('relative grid flex-1 gap-5 @xl:gap-0', last && '@xl:grid-cols-[minmax(0,1.3fr)_minmax(15rem,1fr)]')}>
        {/* Start, or rest. */}
        <div key={rest ? 'rest' : 'study'} className="flex min-w-0 flex-col motion-safe:animate-[fade-in_.45s_var(--ease-apple)] @xl:pr-8">
          <p className="text-[13px] font-medium text-accent">Study mode</p>
          {rest ? (
            <>
              <h2 className="mt-4 text-[clamp(26px,5.4cqi,34px)] leading-[1.1] font-semibold tracking-[-0.03em]">Great job! Get some rest.</h2>
                            <div className="mt-5 flex flex-wrap gap-2.5">
                <Button disabled={!launch} onClick={study({})}>
                  Study anyway
                </Button>
              </div>
            </>
          ) : (
            <>
              <h2 className="mt-4 text-[clamp(26px,5.4cqi,34px)] leading-[1.1] font-semibold tracking-[-0.03em]">A little time for yourself.</h2>
                            <div className="mt-5 flex flex-wrap gap-2.5">
                <Button variant="primary" size="lg" className="px-5" disabled={!launch} onClick={study({})}>
                  <Play className="size-4" fill="currentColor" aria-hidden="true" />
                  Start studying
                </Button>
                <Button size="lg" className="px-5" onClick={() => navigate('assignments')}>
                  Open tasks
                </Button>
              </div>
            </>
          )}
          {/* The schedule, exactly as before: the next class, or none this week. */}
          <p className="mt-auto flex flex-wrap items-center gap-2.5 pt-6 text-[13px] text-muted">
            {next ? (
              <>
                <i className="size-2 rounded-full" style={{ background: nextCourse?.color ?? 'var(--color-faint)' }} aria-hidden="true" />
                <span>
                  {nextCourse?.code ?? 'Class'} {describeDay(next.start, now).replace(/^To/, 'to')} at {formatClock(toMinutes(next.session.start))}
                </span>
              </>
            ) : (
              <span>No classes this week</span>
            )}
          </p>
        </div>

        {/* Continue, from real history only. */}
        {last ? (
          <div className="flex min-w-0 flex-col border-t border-line pt-5 @xl:border-t-0 @xl:border-l @xl:pt-0 @xl:pl-8">
            <LastSession session={last} now={now} onContinue={study({ task: last.task })} canContinue={!!launch} />
          </div>
        ) : null}
      </div>
    </section>
  )
}

function LastSession({ session, now, onContinue, canContinue }: { session: StudySession; now: Date; onContinue: (e: MouseEvent<HTMLButtonElement>) => void; canContinue: boolean }) {
  const minutes = Math.max(1, Math.round(session.focusMs / 60_000))
  return (
    <>
      <h3 className="text-[13px] font-medium text-muted">Where you left off</h3>
      <p className="mt-3 line-clamp-2 text-[17px] leading-snug font-semibold tracking-[-0.01em] break-words">{session.task ?? 'Focus session'}</p>
      <p className="mt-1.5 text-[13px] text-muted">
        {formatDuration(minutes)} of focus · {whenEnded(new Date(session.endedAt), now)}
      </p>
      <div className="mt-auto pt-5">
        <Button variant="ghost" className="group" disabled={!canContinue} onClick={onContinue} aria-label={`Continue: ${session.task ?? 'focus session'}`}>
          Continue
          <ArrowRight className="size-4 transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" />
        </Button>
      </div>
    </>
  )
}
