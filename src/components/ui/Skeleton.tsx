import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { useSkeletonVisible } from '@/lib/useSkeletonVisible'

/** One decorative shape. Hidden from assistive technology; the region around it says it is loading. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn('skeleton', className)} />
}

/** A line of text: give it the height of the text it stands in for. */
export function SkeletonLine({ className }: { className?: string }) {
  return <Skeleton className={cn('h-3.5 rounded-md', className)} />
}

/**
 * Shows `children` when ready, and a layout-matched skeleton only while content is genuinely
 * unavailable and the wait is long enough to notice. The region announces itself as busy.
 * Empty and error states belong to `children`: this never stands in for them.
 */
export function LoadingRegion({ loading, label, skeleton, children }: { loading: boolean; label: string; skeleton: ReactNode; children: ReactNode }) {
  const visible = useSkeletonVisible(loading)
  if (!loading) return <>{children}</>
  return (
    <div role="status" aria-busy="true" aria-label={label}>
      <span className="sr-only">{label}</span>
      {visible ? <div className="view-in">{skeleton}</div> : null}
    </div>
  )
}
