import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { PageHeader } from '@/components/ui/PageHeader'
import { SegmentedTabs } from '@/components/ui/Tabs'
import { CourseGradesTab } from '@/features/grades/CourseGradesTab'
import { TermGpaTab } from '@/features/grades/TermGpaTab'
import { courseInAddress } from '@/lib/route'
import { useCourseTerm } from '@/store/courseTerm'
import { useScheduleStore } from '@/store/scoped'
import { useUiStore } from '@/store/useUiStore'

type Tab = 'term' | 'course'

export default function GradesPage() {
  const [tab, setTab] = useState<Tab>(() => (courseInAddress('grades') ? 'course' : 'term'))
  /** The course being looked at, kept while going back and forth. */
  const [course, setCourse] = useState(() => courseInAddress('grades') ?? '')
  const [goal, setGoal] = useState<number | null>(null)
  const courses = useScheduleStore((s) => s.courses)
  const hasCourses = courses.length > 0
  // The first course is remembered like a chosen one. If it goes, the next must not slip in under the student's hands.
  if (tab === 'course' && course === '' && courses[0]) setCourse(courses[0].id)
  const where = useCourseTerm(tab === 'course' && course ? course : null)
  /** An address for a course that is not here. Showing another one's scores in its place would invite a wrong edit. */
  const gone = tab === 'course' && course !== '' && where === 'missing'
  /** Goes up when an address opens a course, so nothing half done for the last one is carried over. */
  const [visit, setVisit] = useState(0)
  const openDialog = useUiStore((s) => s.openDialog)

  // The address follows, so a refresh or Back from another page returns to the same view.
  useEffect(() => {
    if (where === 'elsewhere' || gone) return
    const here = window.location.hash
    const next = tab === 'course' && course ? `#grades/${course}` : '#grades'
    if (here !== next && /^#\/?grades(\/|$)/.test(here)) window.history.replaceState(window.history.state, '', next)
  }, [tab, course, where, gone])
  useEffect(() => {
    const onAddress = () => {
      if (!/^#\/?grades(\/|$)/.test(window.location.hash)) return
      const id = courseInAddress('grades')
      setTab(id ? 'course' : 'term')
      if (!id) return
      setCourse(id)
      setVisit((n) => n + 1)
    }
    window.addEventListener('hashchange', onAddress)
    return () => window.removeEventListener('hashchange', onAddress)
  }, [])

  // What was pressed is gone with its view, so the keyboard goes on from the course in the next one.
  const follow = useRef(false)
  useEffect(() => {
    if (!follow.current) return
    follow.current = false
    document.getElementById(`course-${course}`)?.focus()
  }, [tab, course])

  if (where === 'elsewhere') return null
  return (
    <>
      <PageHeader
        title="Grades"
        actions={
          hasCourses ? (
            <SegmentedTabs
              label="Calculator"
              value={tab}
              onChange={(next) => {
                if (!courses.some((c) => c.id === course)) setCourse('')
                setTab(next)
              }}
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
          <p className="text-[15px] text-muted">{gone ? 'This course is not here any more.' : 'Add a course to start tracking grades.'}</p>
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
                follow.current = true
                setCourse(id)
                setTab('course')
              }}
            />
          ) : gone ? (
            <Card className="flex flex-col items-center gap-4 py-14 text-center">
              <p className="text-[15px] text-muted">This course is not here any more.</p>
              <Button
                variant="primary"
                onClick={() => {
                  follow.current = true
                  setCourse('')
                }}
              >
                Show my other courses
              </Button>
            </Card>
          ) : (
            <CourseGradesTab key={visit} picked={course} onPick={setCourse} />
          )}
        </div>
      )}
    </>
  )
}
