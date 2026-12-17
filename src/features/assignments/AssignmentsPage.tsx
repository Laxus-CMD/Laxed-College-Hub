import { Suspense } from 'react'
import { Plus, Upload } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Picker } from '@/components/ui/Menu'
import { PageHeader } from '@/components/ui/PageHeader'
import { LoadingRegion } from '@/components/ui/Skeleton'
import { TaskListSkeleton } from '@/app/PageSkeletons'
import { cn } from '@/lib/cn'
import { modeOf } from '@/features/assignments/workspace/modes'
import { ModeSwitcher } from '@/features/assignments/workspace/ModeSwitcher'
import { useFlashedTask } from '@/features/assignments/workspace/useFlashedTask'
import { useTaskMode } from '@/features/assignments/workspace/useTaskMode'
import { useWorkspace } from '@/features/assignments/workspace/useWorkspace'
import { useUiStore } from '@/store/useUiStore'

const R = 8
const AROUND = 2 * Math.PI * R

/** How much of the work is done, as a small ring that fills with each task. */
function DoneRing({ percent }: { percent: number }) {
  return (
    <svg viewBox="0 0 20 20" role="img" aria-label={`${percent} percent of tasks done`} className="size-[18px] shrink-0 -rotate-90">
      <circle cx="10" cy="10" r={R} fill="none" strokeWidth="3" className="stroke-fill-strong" />
      {percent > 0 ? (
        <circle cx="10" cy="10" r={R} fill="none" strokeWidth="3" strokeLinecap="round" className="stroke-accent-fill transition-[stroke-dashoffset] duration-500 ease-(--ease-apple)" strokeDasharray={AROUND} strokeDashoffset={AROUND * (1 - percent / 100)} />
      ) : null}
    </svg>
  )
}

/**
 * The Tasks workspace. The header, course filter and mode switcher stay put; the mode below
 * decides how the student works with the tasks. Every mode reads and writes the same tasks.
 */
export default function AssignmentsPage() {
  const { all, courses, courseId, setCourseId } = useWorkspace()
  const { modes, mode, setMode, canChoose } = useTaskMode()
  const openDialog = useUiStore((s) => s.openDialog)
  const { View } = modeOf(mode)
  useFlashedTask()

  const done = all.filter((t) => t.done).length
  const percent = all.length ? Math.round((done / all.length) * 100) : 0

  return (
    <>
      <PageHeader
        title="Tasks & Assignments"
        subtitle={
          <span className="inline-flex items-center gap-2 tabular-nums">
            <DoneRing percent={percent} />
            {all.length - done} open, {done} done
          </span>
        }
        actions={
          <>
            <Button variant="subtle" onClick={() => openDialog({ type: 'ics' })}>
              <Upload className="size-4" aria-hidden="true" />
              Import from Canvas
            </Button>
            <Button variant="primary" onClick={() => openDialog({ type: 'task', courseId: courseId || undefined })}>
              <Plus className="size-4" aria-hidden="true" />
              New task
            </Button>
          </>
        }
      />

      {canChoose || courses.length > 0 ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
          {canChoose ? <ModeSwitcher modes={modes} value={mode} onChange={setMode} /> : <span />}
          {courses.length > 0 ? (
            <Picker
              label="Show tasks for"
              value={courseId}
              options={[{ value: '', label: 'All courses' }, ...courses.map((c) => ({ value: c.id, label: c.code, dot: c.color }))]}
              onChange={setCourseId}
              className={cn('max-w-48 bg-transparent font-medium', !courseId && 'text-muted')}
            />
          ) : null}
        </div>
      ) : null}

      {/* Modes after Classic load on demand; only the mode area waits, never the page. */}
      <Suspense fallback={<LoadingRegion loading label="Loading your tasks" skeleton={<TaskListSkeleton />}>{null}</LoadingRegion>}>
        <div key={mode} className="view-in">
          <View />
        </div>
      </Suspense>
    </>
  )
}
