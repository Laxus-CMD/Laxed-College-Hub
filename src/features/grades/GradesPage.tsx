import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { PageHeader } from '@/components/ui/PageHeader'
import { SegmentedTabs } from '@/components/ui/Tabs'
import { CourseGradesTab } from '@/features/grades/CourseGradesTab'
import { TermGpaTab } from '@/features/grades/TermGpaTab'
import { useScheduleStore } from '@/store/scoped'
import { useUiStore } from '@/store/useUiStore'

type Tab = 'term' | 'course'

export default function GradesPage() {
  const [tab, setTab] = useState<Tab>('term')
  /** The course being looked at, kept while going back and forth. */
  const [course, setCourse] = useState('')
  const [goal, setGoal] = useState<number | null>(null)
  const hasCourses = useScheduleStore((s) => s.courses.length > 0)
  const openDialog = useUiStore((s) => s.openDialog)

  return (
    <>
      <PageHeader
        title="Grades"
        actions={
          hasCourses ? (
            <SegmentedTabs
              label="Calculator"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'term', label: 'Term GPA' },
                { value: 'course', label: 'Course grades' },
              ]}
            />
          ) : null
        }
      />
      {!hasCourses ? (
        <Card className="flex flex-col items-center gap-4 py-14 text-center">
          <p className="text-[15px] text-muted">Add a course to start tracking grades.</p>
          <Button variant="primary" size="lg" onClick={() => openDialog({ type: 'course' })}>
            Add course
          </Button>
        </Card>
      ) : (
        <div key={tab} className="view-in">
          {tab === 'term' ? (
            <TermGpaTab
              goal={goal}
              onGoal={setGoal}
              onCourse={(id) => {
                setCourse(id)
                setTab('course')
              }}
            />
          ) : (
            <CourseGradesTab picked={course} onPick={setCourse} />
          )}
        </div>
      )}
    </>
  )
}
