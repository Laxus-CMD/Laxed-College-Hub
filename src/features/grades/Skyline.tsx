import { cn } from '@/lib/cn'
import { plural } from '@/lib/time'
import { trim } from '@/features/grades/format'
import type { CourseGrade } from '@/features/grades/useCourseGrades'
import './grades.css'

/**
 * The term as a skyline. Each course is as wide as its units and as tall as its grade, so its area is what it
 * adds to the GPA, and the line across is the GPA itself.
 */
export function Skyline({
  rows,
  gpa,
  active = null,
  onActive,
  named = true,
  className,
}: {
  rows: CourseGrade[]
  gpa: number | null
  /** The course pointed at, here or in the list beside it. */
  active?: string | null
  onActive?: (id: string | null) => void
  /** Off when a list right below already says which is which. */
  named?: boolean
  className?: string
}) {
  const counted = rows.filter((r) => r.course.units > 0)
  if (!counted.length) return null
  const said = counted.map((r) => `${r.course.code} ${r.grade === null ? 'no grade' : r.grade.toFixed(1)}, ${plural(r.course.units, 'unit')}`).join('; ')
  return (
    <div role="img" aria-label={`${said}.${gpa === null ? '' : ` GPA ${gpa.toFixed(2)}.`}`} onPointerLeave={() => onActive?.(null)}>
      <div className={cn('relative flex items-end gap-0.5', className)}>
        {counted.map((r, i) => (
          <div
            key={r.course.id}
            className={cn('relative h-full min-w-0 overflow-hidden rounded-t-[4px] bg-fill transition-opacity duration-200', active && active !== r.course.id && 'opacity-35')}
            style={{ flex: `${r.course.units * 100} 1 0` }}
            onPointerEnter={() => onActive?.(r.course.id)}
          >
            {r.grade === null ? null : (
              <div className="glide absolute inset-x-0 bottom-0" style={{ height: `max(3px, ${(r.grade / 4) * 100}%)` }}>
                <i className="rise block h-full rounded-t-[4px]" style={{ background: r.course.color, ['--i' as string]: i }} />
              </div>
            )}
          </div>
        ))}
        {gpa === null ? null : <i className="glide pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-ink/70" style={{ bottom: `calc(${(gpa / 4) * 100}% - 1px)` }} />}
      </div>
      {/* Where there is no room for a name, the same color in the list says whose it is. */}
      {named ? (
        <div className="mt-2 flex gap-0.5">
          {counted.map((r) => (
            <div key={r.course.id} className="@container min-w-0 text-center" style={{ flex: `${r.course.units * 100} 1 0` }}>
              <div className={cn('hidden text-[13px] font-semibold tabular-nums @min-[20px]:block', r.grade === null && 'text-muted')}>{r.grade === null ? '–' : r.grade.toFixed(1)}</div>
              <div className="hidden truncate text-[11px] text-muted @min-[44px]:block" title={`${r.course.code}, ${trim(r.course.units)} units`}>
                {r.course.code}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}
