import { AlarmClock, Bell, CalendarDays, CalendarRange, CheckCheck, ListChecks, Megaphone, PencilLine, Sun, Timer, X } from 'lucide-react'
import { useEffect, type ComponentType } from 'react'
import { Button, IconButton } from '@/components/ui/Button'
import { Skeleton } from '@/components/ui/Skeleton'
import { FilterChip } from '@/components/ui/Tabs'
import { cn } from '@/lib/cn'
import type { Category, InboxItem } from '@/features/notifications/api'
import { openPlace } from '@/features/notifications/openRoute'
import { groupOf, relativeTime, useNotificationStore, visibleItems, type Filter, type Group } from '@/features/notifications/store'

const ICONS: Record<Category, ComponentType<{ className?: string; 'aria-hidden'?: boolean }>> = {
  class: CalendarDays,
  assignment: PencilLine,
  task: ListChecks,
  overdue: AlarmClock,
  pomodoro: Timer,
  briefing: Sun,
  weekly: CalendarRange,
  system: Megaphone,
}

const CATEGORY_NAMES: Record<Category, string> = {
  class: 'Classes',
  assignment: 'Assignments',
  task: 'Tasks',
  overdue: 'Overdue',
  pomodoro: 'Focus',
  briefing: 'Daily',
  weekly: 'Weekly',
  system: 'Updates',
}

const GROUPS: Group[] = ['Today', 'Yesterday', 'Earlier']

function Row({ item, onOpen }: { item: InboxItem; onOpen?: () => void }) {
  const markRead = useNotificationStore((s) => s.markRead)
  const dismiss = useNotificationStore((s) => s.dismiss)
  const Icon = ICONS[item.category]
  const open = () => {
    void markRead([item.id])
    // Reading it here says nothing about the alert on the lock screen: that one is the system's to clear.
    if (openPlace(item.route)) onOpen?.()
  }
  return (
    <li className="group relative flex items-start gap-3 rounded-xl px-2 py-2.5 hover:bg-fill">
      <button type="button" onClick={open} className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 text-left">
        <span className={cn('mt-0.5 grid size-8 shrink-0 place-items-center rounded-full', item.read ? 'bg-fill text-muted' : 'bg-accent/15 text-accent')}>
          <Icon className="size-4" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className={cn('truncate text-[14px]', item.read ? 'font-medium' : 'font-semibold')}>{item.title}</span>
            <span className="shrink-0 text-[12px] text-faint tabular-nums">{relativeTime(item.createdAt)}</span>
          </span>
          <span className="line-clamp-2 text-[13px] text-muted">{item.body}</span>
          <span className="sr-only">{item.read ? 'Read' : 'Unread'}</span>
        </span>
        {item.read ? null : <i aria-hidden="true" className="mt-2 size-2 shrink-0 rounded-full bg-accent" />}
      </button>
      <IconButton label={`Dismiss: ${item.title}`} onClick={() => void dismiss(item.id)} className="shrink-0 opacity-100 pointer-fine:opacity-0 pointer-fine:group-focus-within:opacity-100 pointer-fine:group-hover:opacity-100">
        <X className="size-4" aria-hidden="true" />
      </IconButton>
    </li>
  )
}

/** The inbox: filters, groups by day, and the actions. Used in the panel and on the page. */
export function NotificationList({ onOpen, compact = false }: { onOpen?: () => void; compact?: boolean }) {
  const { items, unread, more, loading, error, unavailable, filter } = useNotificationStore()
  const setFilter = useNotificationStore((s) => s.setFilter)
  const load = useNotificationStore((s) => s.load)
  const loadMore = useNotificationStore((s) => s.loadMore)
  const markAllRead = useNotificationStore((s) => s.markAllRead)

  useEffect(() => {
    void load()
  }, [load])

  if (unavailable) {
    return <p className="px-2 py-6 text-center text-[13px] text-muted">Notifications are not switched on for this account yet.</p>
  }

  const shown = visibleItems(items, filter)
  const present = [...new Set(items.map((i) => i.category))]
  const filters: Array<{ id: Filter; label: string }> = [{ id: 'all', label: 'All' }, { id: 'unread', label: `Unread${unread ? ` ${unread}` : ''}` }, ...present.map((c) => ({ id: c as Filter, label: CATEGORY_NAMES[c] }))]

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex items-center gap-2">
        <div role="group" aria-label="Filter notifications" className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-0.5">
          {filters.map((f) => (
            <FilterChip key={f.id} pressed={filter === f.id} onClick={() => setFilter(f.id)}>
              {f.label}
            </FilterChip>
          ))}
        </div>
        <Button size="sm" variant="subtle" disabled={unread === 0} onClick={() => void markAllRead()}>
          <CheckCheck className="size-4" aria-hidden="true" />
          {compact ? <span className="sr-only">Mark all as read</span> : 'Mark all read'}
        </Button>
      </div>

      {error ? (
        <p role="alert" className="rounded-xl bg-warn/10 px-3 py-2 text-[13px] text-warn">
          {error === 'offline' ? 'You are offline, so this list may be out of date.' : 'This could not be updated just now.'}{' '}
          <button type="button" className="cursor-pointer underline underline-offset-2" onClick={() => void load()}>
            Try again
          </button>
        </p>
      ) : null}

      {loading ? (
        <div role="status" aria-busy="true" aria-label="Loading notifications" className="flex flex-col gap-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-start gap-3 px-2">
              <Skeleton className="size-8 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3.5 w-2/3 rounded-md" />
                <Skeleton className="h-3 w-full rounded-md" />
              </div>
            </div>
          ))}
        </div>
      ) : shown.length === 0 ? (
        <div className="grid place-items-center gap-2 px-4 py-10 text-center">
          <Bell className="size-6 text-faint" aria-hidden="true" />
          <p className="text-[14px] font-medium">{items.length === 0 ? 'Nothing yet' : 'Nothing here'}</p>
          <p className="max-w-[28ch] text-[13px] text-muted">
            {items.length === 0 ? 'Reminders for classes, deadlines and focus sessions show up here.' : 'Try another filter.'}
          </p>
        </div>
      ) : (
        GROUPS.map((g) => {
          const rows = shown.filter((i) => groupOf(i.createdAt) === g)
          if (rows.length === 0) return null
          return (
            <section key={g} aria-label={g}>
              <h3 className="px-2 pb-1 text-[11px] font-semibold tracking-[0.04em] text-faint uppercase">{g}</h3>
              <ul className="flex flex-col">
                {rows.map((item) => (
                  <Row key={item.id} item={item} onOpen={onOpen} />
                ))}
              </ul>
            </section>
          )
        })
      )}
      {more && !loading ? (
        <Button size="sm" className="self-center" onClick={() => void loadMore()}>
          Show older
        </Button>
      ) : null}
    </div>
  )
}
