import type { Route } from '@/lib/route'

/** What assistive technology hears while a page waits for its data. */
export const LOADING_LABEL: Record<Route, string> = {
  overview: 'Loading your overview',
  schedule: 'Loading your schedule',
  assignments: 'Loading your tasks',
  notes: 'Loading your notes',
  notebooks: 'Loading your notebooks',
  library: 'Loading your notebooks',
  notifications: 'Loading your notifications',
  grades: 'Loading your grades',
  course: 'Loading your course',
  admin: 'Loading',
}
