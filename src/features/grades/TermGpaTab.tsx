import { ArrowRight, ChevronDown } from 'lucide-react'
import { useRef, useState } from 'react'
import { Card } from '@/components/ui/Card'
import { Dot } from '@/components/ui/Chip'
import { Menu } from '@/components/ui/Menu'
import { Cumulative } from '@/features/grades/Cumulative'
import { trim } from '@/features/grades/format'
import { GRADE_POINTS } from '@/features/grades/gradeMath'
import { Rolling, Stepper } from '@/features/grades/parts'
import { Skyline } from '@/features/grades/Skyline'
import { useTermGpa, type CourseGrade } from '@/features/grades/useCourseGrades'
import { cn } from '@/lib/cn'
import { plural } from '@/lib/time'
import { useGradeStore, useScheduleStore } from '@/store/scoped'

interface Props {
  goal: number | null
  onGoal: (n: number | null) => void
  onCourse: (id: string) => void
}

export function TermGpaTab({ goal, onGoal, onCourse }: Props) {
  const term = useTermGpa()
  const updateCourse = useScheduleStore((s) => s.updateCourse)
  const [active, setActive] = useState<string | null>(null)
  const about = term.rows.find((r) => r.course.id === active)

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex min-w-0 flex-col gap-5">
        <Card aria-label="Term GPA result" className="sm:p-7">
          <div className="grid grid-cols-[minmax(0,1fr)] items-end gap-x-10 gap-y-7 md:grid-cols-[minmax(0,180px)_minmax(0,1fr)]">
            <div className="md:self-center">
              <h2 className="text-[13px] text-muted">Term GPA</h2>
              {term.gpa === null ? (
                <>
                  <div className="mt-1 text-[64px] leading-none font-light tracking-[-0.045em] text-faint">--</div>
                  <p className="mt-3 text-[13px] text-muted">Pick a grade below, or enter scores in Course grades.</p>
                </>
              ) : (
                <>
                  <Rolling value={term.gpa} digits={2} className="mt-1 block text-[64px] leading-none font-light tracking-[-0.045em]" />
                  <p className="mt-3 text-[13px] text-muted">
                    {plural(term.graded, 'course')}, {trim(term.units)} units counted
                  </p>
                </>
              )}
            </div>
            <div className="min-w-0">
              <Skyline rows={term.rows} gpa={term.gpa} active={active} onActive={setActive} className="h-36" />
              <p className="mt-3 text-center text-xs text-muted">
                {about
                  ? about.grade === null
                    ? `${about.course.code} has no grade yet`
                    : `${about.course.code} adds ${trim(about.grade * about.course.units)} grade points`
                  : 'Width is units, height is grade, the line is your GPA'}
              </p>
            </div>
          </div>
        </Card>

        <section aria-label="This term" className="rounded-2xl border border-line bg-surface p-2 shadow-card sm:p-4">
          <div className="flex items-baseline justify-between gap-3 px-3 pt-3 pb-2">
            <h2 className="text-[15px] font-semibold tracking-[-0.01em]">This term</h2>
            <span className="text-[13px] text-muted tabular-nums">{trim(term.allUnits)} units</span>
          </div>
          <ul>
            {term.rows.map((r) => (
              <li
                key={r.course.id}
                onPointerEnter={(e) => {
                  if (e.pointerType === 'mouse') setActive(r.course.id)
                }}
                onPointerLeave={() => setActive(null)}
                className={cn('flex flex-wrap items-center gap-x-5 gap-y-1 rounded-2xl px-3 py-2 transition-colors duration-200', active === r.course.id && 'bg-fill/60')}
              >
                <button
                  type="button"
                  onClick={() => onCourse(r.course.id)}
                  className="group flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg text-left max-sm:basis-full"
                >
                  <Dot color={r.course.color} className="size-2.5" />
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-[15px] font-medium">{r.course.code}</span>
                      <ArrowRight
                        className="size-3.5 shrink-0 -translate-x-1 text-muted opacity-0 transition-[transform,opacity] duration-200 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100"
                        aria-hidden="true"
                      />
                    </span>
                    <span className="block truncate text-[13px] text-muted">
                      {r.course.name}
                      {r.summary.average === null ? null : <span className="tabular-nums"> · {r.summary.average.toFixed(1)}%</span>}
                    </span>
                  </span>
                </button>
                <span className="flex items-center gap-2 max-sm:ml-[22px]">
                  <Stepper label={`Units for ${r.course.code}`} value={r.course.units} onValue={(units) => updateCourse(r.course.id, { units })} />
                  <span className="w-8 text-[13px] text-muted" aria-hidden="true">
                    {r.course.units === 1 ? 'unit' : 'units'}
                  </span>
                </span>
                <GradePicker row={r} />
              </li>
            ))}
          </ul>
          <p className="px-3 pt-2 pb-3 text-[13px] text-muted">Auto follows your scores. Courses without a grade are left out.</p>
        </section>
      </div>

      <Cumulative term={term} goal={goal} onGoal={onGoal} />
    </div>
  )
}

/** The grade that counts. It follows the scores until one is picked by hand. */
function GradePicker({ row }: { row: CourseGrade }) {
  const setOverride = useGradeStore((s) => s.setOverride)
  const button = useRef<HTMLButtonElement>(null)
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null)
  const { course, auto, override, grade } = row
  const said = override !== null ? `${override.toFixed(1)}, picked` : auto === null ? 'Auto, no scores' : `Auto, ${auto.toFixed(1)}`
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        aria-label={`Grade for ${course.code}: ${said}`}
        onClick={() => setAnchor(button.current)}
        className="motion-press flex h-11 w-[108px] shrink-0 cursor-pointer items-center justify-between gap-2 rounded-xl border border-line pr-2.5 pl-3 transition-[border-color,background-color,transform] duration-150 hover:border-line-strong hover:bg-fill/60 active:scale-[0.98] aria-expanded:border-accent max-sm:ml-auto"
      >
        <span className={cn('text-[17px] font-semibold tabular-nums', grade === null && 'text-faint')}>{grade === null ? '–' : grade.toFixed(1)}</span>
        <span className="flex items-center gap-1 text-xs text-muted">
          {override === null ? 'Auto' : 'Picked'}
          <ChevronDown className="size-3.5 text-faint" aria-hidden="true" />
        </span>
      </button>
      {anchor ? (
        <Menu
          anchor={anchor}
          label={`Grade for ${course.code}`}
          entries={[
            { label: 'Auto', hint: auto === null ? 'no scores' : auto.toFixed(1), checked: override === null, onSelect: () => setOverride(course.id, null) },
            'line',
            ...GRADE_POINTS.map((g) => ({ label: g.toFixed(1), checked: override === g, onSelect: () => setOverride(course.id, g) })),
          ]}
          onClose={() => setAnchor(null)}
        />
      ) : null}
    </>
  )
}
