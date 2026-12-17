import { Card, CardHeader } from '@/components/ui/Card'
import { trim } from '@/features/grades/format'
import { Rolling } from '@/features/grades/parts'
import { Skyline } from '@/features/grades/Skyline'
import { useTermGpa } from '@/features/grades/useCourseGrades'
import { navigate } from '@/lib/route'
import { plural } from '@/lib/time'

/** Term GPA snapshot for Overview. */
export function GpaCard() {
  const term = useTermGpa()
  return (
    <Card aria-label="Term GPA">
      <CardHeader
        title="Term GPA"
        actions={
          <button type="button" onClick={() => navigate('grades')} className="cursor-pointer text-[13px] text-accent hover:underline">
            Open calculator
          </button>
        }
      />
      {term.gpa === null ? (
        <>
          <div className="text-[48px] leading-none font-light text-faint">--</div>
          <p className="mt-2 text-muted">Add scores or grades to see your term GPA.</p>
        </>
      ) : (
        <>
          <Rolling value={term.gpa} digits={2} className="block text-[48px] leading-none font-light tracking-[-0.045em]" />
          <p className="mt-2 mb-5 text-[13px] text-muted">
            {plural(term.graded, 'course')}, {trim(term.units)} units counted
          </p>
          <Skyline rows={term.rows} gpa={term.gpa} className="h-16" />
        </>
      )}
    </Card>
  )
}
