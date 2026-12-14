import { Settings2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { PageHeader } from '@/components/ui/PageHeader'
import { NotificationList } from '@/features/notifications/NotificationList'
import { useUiStore } from '@/store/useUiStore'

/** The whole inbox. On a phone this is where the bell goes. */
export default function NotificationsPage() {
  const openDialog = useUiStore((s) => s.openDialog)
  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle="Reminders for classes, deadlines and focus sessions."
        actions={
          <Button onClick={() => openDialog({ type: 'notifications' })}>
            <Settings2 className="size-4" aria-hidden="true" />
            Settings
          </Button>
        }
      />
      <div className="max-w-[640px]">
        <NotificationList />
      </div>
    </>
  )
}
