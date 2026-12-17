import { useEffect } from 'react'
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
