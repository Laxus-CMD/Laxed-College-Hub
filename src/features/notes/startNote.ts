import type { ClassSession } from '@/types'
import { openNote } from '@/lib/route'
import { dateKey, formatShortDate, parseDateKey } from '@/lib/time'
import { latestMeetingOnOrBefore } from '@/features/schedule/scheduleUtils'
import { useNoteStore, useScheduleStore } from '@/store/scoped'
import { useUiStore } from '@/store/useUiStore'

/** The name a class note starts with. A note that still has it, and nothing else, was never used. */
export const classNoteTitle = (code: string | undefined, date: string): string => `${code ?? 'Class'}, ${formatShortDate(parseDateKey(date))}`

/**
 * Opens the note for a class meeting, creating it the first time.
 * "Meeting" means the most recent day the session met, up to today.
 */
export function openNoteForSession(session: ClassSession, now: Date): void {
  const date = dateKey(latestMeetingOnOrBefore(session, now) ?? now)
  const notes = useNoteStore.getState()
  const existing = notes.notes.find((n) => n.sessionId === session.id && n.sessionDate === date && !n.deletedAt && !n.archivedAt)
  const course = useScheduleStore.getState().courses.find((c) => c.id === session.courseId)
  const id =
    existing?.id ??
    notes.addNote({
      title: classNoteTitle(course?.code, date),
      courseId: session.courseId,
      sessionId: session.id,
      sessionDate: date,
    })
  useUiStore.getState().closeDrawer()
  openNote(id)
}
