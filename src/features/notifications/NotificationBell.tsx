import { Bell } from 'lucide-react'
import { useState } from 'react'
import { Button, IconButton } from '@/components/ui/Button'
import { Popover } from '@/components/ui/Popover'
import { navigate } from '@/lib/route'
import { useIsDesktop } from '@/lib/useMediaQuery'
import { NotificationList } from '@/features/notifications/NotificationList'
import { useNotificationStore } from '@/features/notifications/store'
import { useAuthStore } from '@/store/useAuthStore'
import { useUiStore } from '@/store/useUiStore'

/** The bell in the header: an anchored panel on a desktop, the full notifications page on a phone or tablet. */
export function NotificationBell({ className }: { className?: string }) {
  const unread = useNotificationStore((s) => s.unread)
  const unavailable = useNotificationStore((s) => s.unavailable)
  const desktop = useIsDesktop()
  const [open, setOpen] = useState(false)
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null)
  const openDialog = useUiStore((s) => s.openDialog)
  const signedIn = useAuthStore((s) => s.account !== null)
  // Guests have no server inbox, and a site without notifications has nothing to show.
  if (!signedIn || unavailable) return null

  return (
    <>
      <IconButton
        ref={setAnchor}
        label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-haspopup={desktop ? 'dialog' : undefined}
        aria-expanded={desktop ? open : undefined}
        className={`relative ${className ?? ''}`}
        onClick={() => (desktop ? setOpen((o) => !o) : navigate('notifications'))}
      >
        <Bell className="size-[18px]" aria-hidden="true" />
        {unread > 0 ? (
          <span aria-hidden="true" className="absolute -top-0.5 -right-0.5 grid min-w-4 place-items-center rounded-full bg-accent-fill px-1 text-[10px] leading-4 font-semibold text-on-accent tabular-nums">
            {unread > 9 ? '9+' : unread}
          </span>
        ) : null}
      </IconButton>
      {desktop && open && anchor ? (
        <Popover anchor={anchor} toggleOnAnchor label="Notifications" onClose={() => setOpen(false)} className="w-[380px]">
          <div className="flex items-center justify-between gap-2 pb-2">
            <h2 className="text-[15px] font-semibold">Notifications</h2>
            <div className="flex gap-1">
              <Button size="sm" variant="subtle" onClick={() => { setOpen(false); openDialog({ type: 'notifications' }) }}>
                Settings
              </Button>
              <Button size="sm" variant="subtle" onClick={() => { setOpen(false); navigate('notifications') }}>
                See all
              </Button>
            </div>
          </div>
          <NotificationList compact onOpen={() => setOpen(false)} />
        </Popover>
      ) : null}
    </>
  )
}
