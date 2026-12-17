import { useMemo } from 'react'
import { Card } from '@/components/ui/Card'
import { signed, trim } from '@/features/grades/format'
import { projectCgpa, requiredTermGpa } from '@/features/grades/gradeMath'
import { NumberBox, Rolling } from '@/features/grades/parts'
import type { useTermGpa } from '@/features/grades/useCourseGrades'
import { cn } from '@/lib/cn'
import { useGradeStore } from '@/store/scoped'

/** Where this term takes the whole record, and what a target would ask of it. */
export function Cumulative({ term, goal, onGoal }: { term: ReturnType<typeof useTermGpa>; goal: number | null; onGoal: (n: number | null) => void }) {
  const prior = useGradeStore((s) => s.prior)
  const setPrior = useGradeStore((s) => s.setPrior)
  const cum = useMemo(() => (prior.cgpa !== null && prior.units !== null && term.units > 0 ? projectCgpa(prior.cgpa, prior.units, term) : null), [prior, term])
  const need = goal !== null && prior.cgpa !== null && prior.units !== null ? requiredTermGpa(goal, prior.cgpa, prior.units, term.allUnits) : null
  const change = cum !== null && prior.cgpa !== null ? cum - prior.cgpa : 0

  return (
    <Card aria-label="Cumulative GPA" className="sm:p-7">
      <h2 className="text-[15px] font-semibold tracking-[-0.01em]">Cumulative GPA</h2>
      <div className="mt-5 grid grid-cols-2 gap-3">
        <NumberBox label="Previous CGPA" value={prior.cgpa} onValue={(cgpa) => setPrior({ cgpa })} max={4} blank="clear" placeholder="3.40" />
        <NumberBox label="Previous units" value={prior.units} onValue={(units) => setPrior({ units })} max={1000} blank="clear" placeholder="36" />
      </div>

      {cum !== null ? (
        <div className="mt-6">
          <p className="text-[13px] text-muted">New CGPA</p>
          <p className="mt-1 flex items-baseline gap-3">
            <Rolling value={cum} digits={2} className="text-[40px] leading-none font-light tracking-[-0.04em]" />
            <span className={cn('text-sm font-medium tabular-nums', change >= 0 ? 'text-good' : 'text-bad')}>{signed(change, 2)}</span>
          </p>
        </div>
      ) : (
        <p className="mt-4 text-[13px] text-muted">Enter both to see where this term takes you.</p>
      )}

      <div className="mt-7 border-t border-line pt-6">
        <NumberBox label="Target CGPA" value={goal} onValue={onGoal} max={4} blank="clear" placeholder="3.50" />
        <p role="status" className="mt-3 text-[13px] leading-relaxed text-muted [&_b]:font-semibold [&_b]:text-ink [&_b]:tabular-nums">
          {goal === null ? (
            'See the term GPA it takes.'
          ) : need === null ? (
            'Add your previous CGPA and units first, and give your courses units.'
          ) : need > 4 ? (
            <>
              Out of reach this term. It takes a <b>{need.toFixed(2)}</b> term GPA, and the top grade is 4.00.
            </>
          ) : need <= 0 ? (
            <>
              Already covered. Any term GPA keeps you at or above <b>{goal.toFixed(2)}</b>.
            </>
          ) : (
            <>
              Aim for a term GPA of <b>{need.toFixed(2)}</b> across {trim(term.allUnits)} units.
            </>
          )}
        </p>
      </div>
    </Card>
  )
}
