import { Dashboard, DashboardSplit, DashboardTiles } from '@/components/layout/Dashboard'
import { Skeleton, SkeletonLine } from '@/components/ui/Skeleton'
import { cn } from '@/lib/cn'
import type { Route } from '@/lib/route'

/**
 * What each page looks like before its data arrives. Every block borrows the spacing and rough
 * size of the real thing (same grids, same card padding, same row heights) so nothing jumps
 * when the content replaces it. Purely decorative: the region around it carries the loading state.
 */

const CARD = 'rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6'

function HeaderSkeleton({ subtitle = true, actions = 1 }: { subtitle?: boolean; actions?: number }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4 sm:mb-8">
      <div>
        {/* The title is 32px on a 1.1 line (26px on a phone). */}
        <Skeleton className="h-[35px] w-64 max-w-full rounded-lg max-sm:h-[29px]" />
        {subtitle ? <Skeleton className="mt-1.5 h-[17px] w-48 max-w-full rounded-md" /> : null}
      </div>
      <div className="flex gap-2.5">
        {Array.from({ length: actions }, (_, i) => (
          <Skeleton key={i} className="h-9 w-28 rounded-full" />
        ))}
      </div>
    </header>
  )
}

function CardHead({ width = 'w-28' }: { width?: string }) {
  return (
    <div className="mb-4 flex min-h-8 items-center justify-between gap-3">
      <SkeletonLine className={cn('h-4', width)} />
      <SkeletonLine className="w-12" />
    </div>
  )
}

function Rows({ count, className }: { count: number; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex h-[52px] items-center gap-3">
          <Skeleton className="size-[22px] shrink-0 rounded-full" />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <SkeletonLine className={i % 2 ? 'w-3/5' : 'w-4/5'} />
            <SkeletonLine className="h-3 w-2/5" />
          </div>
          <SkeletonLine className="w-14" />
        </div>
      ))}
    </div>
  )
}

export function OverviewSkeleton() {
  return (
    <>
      <HeaderSkeleton actions={2} />
      <Dashboard>
        <DashboardSplit
          primary={
            <>
              {/* The next-class hero is at least 248px tall. */}
              <div className={cn(CARD, 'flex min-h-[248px] flex-col')}>
                <SkeletonLine className="w-40" />
                <Skeleton className="mt-8 h-[52px] w-2/3 max-w-sm rounded-lg max-sm:h-10" />
                <SkeletonLine className="mt-3 h-[18px] w-1/3" />
                <div className="mt-auto flex gap-3 pt-6">
                  <SkeletonLine className="w-28" />
                  <SkeletonLine className="w-24" />
                </div>
              </div>
              <div className={CARD}>
                <CardHead width="w-32" />
                <Rows count={4} />
              </div>
            </>
          }
          secondary={
            <>
              <div className={CARD}>
                <CardHead width="w-20" />
                <Rows count={3} />
              </div>
              <div className={cn(CARD, 'min-h-48')}>
                <CardHead width="w-24" />
                <Skeleton className="mx-auto size-32 rounded-full" />
              </div>
            </>
          }
        />
        <DashboardTiles>
          {[0, 1, 2].map((i) => (
            <div key={i} className={cn(CARD, 'min-h-40')}>
              <CardHead />
              <div className="flex flex-col gap-2.5">
                <SkeletonLine className="w-full" />
                <SkeletonLine className="w-4/5" />
                <SkeletonLine className="w-3/5" />
              </div>
            </div>
          ))}
        </DashboardTiles>
      </Dashboard>
    </>
  )
}

export function ScheduleSkeleton() {
  return (
    <>
      <HeaderSkeleton actions={2} />
      {/* Toolbar: previous, today, next, the range title, the view switch. */}
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2.5">
        <Skeleton className="h-[34px] w-28 rounded-lg" />
        <Skeleton className="h-[26px] w-44 rounded-md" />
        <span className="flex-1" />
        <Skeleton className="h-[34px] w-36 rounded-lg" />
        <Skeleton className="h-8 w-24 rounded-full" />
      </div>
      <div className="overflow-hidden rounded-xl border border-line bg-surface">
        <div className="grid grid-cols-5 gap-3 border-b border-line p-3 md:grid-cols-7">
          {Array.from({ length: 7 }, (_, i) => (
            <SkeletonLine key={i} className={cn('mx-auto h-4 w-10', i > 4 && 'max-md:hidden')} />
          ))}
        </div>
        <div className="grid h-[420px] grid-cols-5 gap-3 p-3 md:grid-cols-7">
          {Array.from({ length: 7 }, (_, i) => (
            <div key={i} className={cn('flex flex-col gap-3', i > 4 && 'max-md:hidden')}>
              <Skeleton className={cn('w-full', i % 2 ? 'h-24' : 'h-16')} />
              <Skeleton className={cn('w-full', i % 3 ? 'h-20' : 'h-28')} />
            </div>
          ))}
        </div>
      </div>
    </>
  )
}

/** The tasks list on its own, also shown while a lazily loaded mode arrives. */
export function TaskListSkeleton() {
  return (
    <div className="@container flex flex-col gap-5">
      <div className={cn(CARD, 'py-3 sm:py-4')}>
        <Rows count={6} />
      </div>
    </div>
  )
}

export function TasksSkeleton() {
  return (
    <>
      <HeaderSkeleton actions={2} />
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <Skeleton className="h-8 w-56 rounded-[10px]" />
        <Skeleton className="h-8 w-28 rounded-md" />
      </div>
      <TaskListSkeleton />
    </>
  )
}

export function NotesSkeleton() {
  return (
    <>
      <HeaderSkeleton actions={1} />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="flex flex-col gap-3">
          <Skeleton className="h-10 w-full rounded-xl" />
          <Skeleton className="h-10 w-full rounded-xl" />
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex flex-col gap-2 rounded-2xl border border-line bg-surface px-4 py-3 shadow-card">
              <SkeletonLine className="h-4 w-3/5" />
              <SkeletonLine className="w-full" />
              <SkeletonLine className="h-3 w-1/3" />
            </div>
          ))}
        </div>
        <div className={cn(CARD, 'hidden min-h-[420px] flex-col gap-4 lg:flex')}>
          <Skeleton className="h-10 w-full rounded-xl" />
          <div className="grid grid-cols-3 gap-3">
            <Skeleton className="h-10 rounded-xl" />
            <Skeleton className="h-10 rounded-xl" />
            <Skeleton className="h-10 rounded-xl" />
          </div>
          <Skeleton className="min-h-56 w-full flex-1 rounded-xl" />
        </div>
      </div>
    </>
  )
}

/** The Notebook before its code is here: the list, and an empty page beside it. */
export function NotebookSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading your notes"
      className="view-in grid h-[calc(100svh-2rem)] grid-cols-[minmax(0,1fr)] bg-surface md:grid-cols-[290px_minmax(0,1fr)] lg:m-4 lg:rounded-3xl lg:border lg:border-line xl:grid-cols-[320px_minmax(0,1fr)]"
    >
      <div className="flex flex-col gap-5 border-line px-5 pt-6 md:border-r">
        <Skeleton className="h-6 w-28 rounded-lg" />
        <Skeleton className="h-9 w-full rounded-xl" />
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex flex-col gap-2">
            <SkeletonLine className={i % 2 ? 'w-3/5' : 'w-4/5'} />
            <SkeletonLine className="h-3 w-full" />
          </div>
        ))}
      </div>
    </div>
  )
}

export function GradesSkeleton() {
  return (
    <>
      <div className="mb-6 flex items-end justify-between gap-4 sm:mb-8">
        <Skeleton className="h-9 w-32 rounded-lg" />
        <Skeleton className="h-[30px] w-[200px] rounded-[10px]" />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-5">
          <div className={cn(CARD, 'grid items-center gap-x-10 gap-y-7 md:grid-cols-[minmax(0,180px)_minmax(0,1fr)]')}>
            <div className="flex flex-col gap-3">
              <SkeletonLine className="w-20" />
              <Skeleton className="h-14 w-32 rounded-xl" />
              <SkeletonLine className="w-36" />
            </div>
            <Skeleton className="h-44 rounded-lg" />
          </div>
          <div className={cn(CARD, 'flex flex-col gap-5')}>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-3">
                <Skeleton className="size-2.5 rounded-full" />
                <SkeletonLine className="w-28" />
                <Skeleton className="ml-auto h-9 w-40 rounded-full" />
              </div>
            ))}
          </div>
        </div>
        <div className={cn(CARD, 'flex flex-col gap-4')}>
          <SkeletonLine className="w-28" />
          <Skeleton className="h-11 rounded-[10px]" />
          <Skeleton className="h-11 rounded-[10px]" />
        </div>
      </div>
    </>
  )
}

function CourseSkeleton() {
  return (
    <>
      <div className={cn(CARD, 'mb-5')}>
        <div className="flex items-center gap-5">
          <Skeleton className="h-16 w-[84px] rounded-xl" />
          <div className="flex flex-col gap-2">
            <Skeleton className="h-[35px] w-40 rounded-lg" />
            <SkeletonLine className="w-56 max-w-full" />
          </div>
        </div>
        <Skeleton className="mt-7 h-20 rounded-2xl" />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className={CARD}>
          <CardHead />
          <Rows count={4} />
        </div>
        <div className={CARD}>
          <CardHead />
          <Rows count={3} />
        </div>
      </div>
    </>
  )
}

const SKELETONS: Record<Route, () => React.JSX.Element> = {
  overview: OverviewSkeleton,
  schedule: ScheduleSkeleton,
  assignments: TasksSkeleton,
  notes: NotesSkeleton,
  notebooks: NotesSkeleton,
  library: NotesSkeleton,
  notifications: NotesSkeleton,
  grades: GradesSkeleton,
  course: CourseSkeleton,
  admin: NotesSkeleton,
}

export function PageSkeleton({ route }: { route: Route }) {
  const Skel = SKELETONS[route]
  return <Skel />
}
