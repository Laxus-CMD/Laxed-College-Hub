import { useEffect } from 'react'
import { courseInAddress } from '@/lib/route'
import { browse, initial, useTerm } from './terms'
import { useScheduleStore } from './useScheduleStore'
import { useSettingsStore } from './useSettingsStore'

/**
 * Takes the app to the term of the course an address names. 'elsewhere' lasts until it gets there.
 * A course that is gone, or whose term is, is 'missing'.
 */
export function useCourseTerm(courseId: string | null): 'here' | 'elsewhere' | 'missing' {
  const home = useScheduleStore((s) => {
    const course = courseId === null ? undefined : s.courses.find((c) => c.id === courseId)
    return course ? (course.termId ?? 'first') : undefined
  })
  const known = useSettingsStore((s) => (s.workspace ?? initial).terms.some((t) => t.id === home))
  const here = useTerm().id
  const go = known && home !== here ? home : undefined
  useEffect(() => {
    if (go) browse(go)
  }, [go])
  return !known ? 'missing' : go ? 'elsewhere' : 'here'
}

/**
 * Changes the term and stays on the page. An address naming the scores of a course would lead straight back to its
 * own term, so it goes back to plain Grades. Going to another page needs only `browse`, which leaves Back as it was.
 */
export function switchTerm(id: string): void {
  if (courseInAddress('grades')) window.history.replaceState(window.history.state, '', '#grades')
  browse(id)
}
