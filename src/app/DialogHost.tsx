import { IcsDialog } from '@/features/assignments/IcsImport'
import { TaskDialog } from '@/features/assignments/TaskDialog'
import { ClassDrawer } from '@/features/schedule/ClassDrawer'
import { CourseDialog } from '@/features/schedule/CourseDialog'
import { SessionDialog } from '@/features/schedule/SessionDialog'
import { SettingsDialog } from '@/app/SettingsDialog'
import { NotificationSettingsDialog } from '@/features/notifications/NotificationSettings'
import { DeleteAccountDialog } from '@/features/auth/DeleteAccountDialog'
import { PasswordDialog } from '@/features/auth/PasswordDialog'
import { useUiStore } from '@/store/useUiStore'
import { ImportDialog } from '@/sync/ImportDialog'

/** Renders whichever dialog or drawer is open. State lives in the UI store so any page can open them. */
export function DialogHost() {
  const dialog = useUiStore((s) => s.dialog)
  const drawerId = useUiStore((s) => s.drawerSessionId)

  return (
    <>
      {drawerId ? <ClassDrawer key={drawerId} sessionId={drawerId} /> : null}
      {dialog?.type === 'task' ? <TaskDialog key={`task-${dialog.id ?? 'new'}`} id={dialog.id} courseId={dialog.courseId} /> : null}
      {dialog?.type === 'course' ? <CourseDialog key={`course-${dialog.id ?? 'new'}`} id={dialog.id} syllabus={dialog.syllabus} /> : null}
      {dialog?.type === 'session' ? (
        <SessionDialog key={`session-${dialog.id ?? 'new'}`} id={dialog.id} preset={dialog.preset} />
      ) : null}
      {dialog?.type === 'settings' ? <SettingsDialog /> : null}
      {dialog?.type === 'notifications' ? <NotificationSettingsDialog onClose={useUiStore.getState().closeDialog} /> : null}
      {dialog?.type === 'ics' ? <IcsDialog /> : null}
      {dialog?.type === 'import' ? <ImportDialog /> : null}
      {dialog?.type === 'password' ? <PasswordDialog /> : null}
      {dialog?.type === 'delete-account' ? <DeleteAccountDialog /> : null}
    </>
  )
}
