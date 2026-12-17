import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { GRADE_POINTS, minPercentFor } from '@/features/grades/gradeMath'
import { NumberBox, Reveal } from '@/features/grades/parts'
import { cn } from '@/lib/cn'
import { useGradeStore } from '@/store/scoped'

/** The percent each grade starts at. Out of the way until it is needed, which is about once a term. */
export function ScaleEditor() {
  const scale = useGradeStore((s) => s.scale)
  const setScaleMin = useGradeStore((s) => s.setScaleMin)
  const resetScale = useGradeStore((s) => s.resetScale)
  const [open, setOpen] = useState(false)
  /** Goes up with each reset, so a box with a mistake still in it starts fresh too. */
  const [round, setRound] = useState(0)
  return (
    <section aria-label="Grading scale" className="rounded-2xl border border-line">
      <h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls="grading-scale"
          onClick={() => setOpen(!open)}
          className="flex min-h-14 w-full cursor-pointer items-center justify-between rounded-2xl px-5 text-[15px] font-medium text-muted transition-colors duration-150 hover:text-ink sm:px-6"
        >
          Grading scale
          <ChevronDown className={cn('size-[18px] text-faint transition-transform duration-300', open && 'rotate-180')} aria-hidden="true" />
        </button>
      </h2>
      <Reveal open={open} id="grading-scale">
        <div className="px-5 pb-5 sm:px-6">
          <p className="mb-4 text-[13px] text-muted">A starting point. Your instructor sets the real cutoffs, so edit these to match your syllabus.</p>
          <ul key={round} className="flex flex-col gap-1.5">
            {GRADE_POINTS.filter((g) => g > 0).map((g) => (
              <li key={g} className="flex items-start justify-between gap-4">
                <span className="pt-2.5 text-[15px] font-medium tabular-nums">{g.toFixed(1)}</span>
                <NumberBox name={`Minimum percent for ${g.toFixed(1)}`} value={minPercentFor(g, scale)} onValue={(n) => setScaleMin(g, n ?? 0)} max={100} suffix="%" className="w-28" />
              </li>
            ))}
          </ul>
          <Button size="sm" variant="subtle" className="mt-3 -ml-3" onClick={() => {
              resetScale()
              setRound((n) => n + 1)
            }}>
            Reset to starting point
          </Button>
        </div>
      </Reveal>
    </section>
  )
}
