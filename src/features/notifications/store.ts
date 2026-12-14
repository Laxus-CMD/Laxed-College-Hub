import { create } from 'zustand'
import { ApiError } from '@/features/auth/api'
import { notificationsApi, type Category, type InboxItem } from '@/features/notifications/api'
import { useAuthStore } from '@/store/useAuthStore'

export type Filter = 'all' | 'unread' | Category

interface NotificationState {
  items: InboxItem[]
  unread: number
  more: boolean
  /** First load of an account's inbox. */
  loading: boolean
  /** The last load or action failed: the list shown may be out of date. */
  error: 'offline' | 'failed' | null
  /** No server notifications for this account (off, or this site has no server). */
  unavailable: boolean
  filter: Filter
  setFilter: (f: Filter) => void
  load: () => Promise<void>
  loadMore: () => Promise<void>
  markRead: (ids: string[]) => Promise<void>
  markAllRead: () => Promise<void>
  dismiss: (id: string) => Promise<void>
  /** Forgets everything. Called when the signed-in account changes. */
  reset: () => void
}

const initial = { items: [], unread: 0, more: false, loading: false, error: null, unavailable: false, filter: 'all' as Filter }

let epoch = 0

function failure(e: unknown): 'offline' | 'failed' {
  return e instanceof ApiError && e.status === 0 ? 'offline' : 'failed'
}

/**
 * The inbox for the signed-in account. The server is the truth (so read and dismissed carry across devices); this is a
 * copy that is fetched again when the app opens, comes back to the foreground, or a notification arrives. Nothing here is
 * saved in the browser, so another account on the same browser can never see it.
 */
export const useNotificationStore = create<NotificationState>()((set, get) => ({
  ...initial,
  setFilter: (filter) => set({ filter }),

  load: async () => {
    // Only an account has an inbox.
    if (!useAuthStore.getState().account) return
    const mine = epoch
    set({ loading: get().items.length === 0 })
    try {
      const page = await notificationsApi.inbox()
      if (mine !== epoch) return
      set({ items: page.items, unread: page.unread, more: page.more, loading: false, error: null, unavailable: false })
    } catch (e) {
      if (mine !== epoch) return
      // A 404 means notifications are not switched on for this server: nothing to show, and no error to worry about.
      if (e instanceof ApiError && e.status === 404) return set({ ...initial, filter: get().filter, unavailable: true })
      set({ loading: false, error: failure(e) })
    }
  },

  loadMore: async () => {
    const mine = epoch
    const last = get().items.at(-1)
    if (!last || !get().more) return
    try {
      const page = await notificationsApi.inbox({ createdAt: last.createdAt, id: last.id })
      if (mine !== epoch) return
      const seen = new Set(get().items.map((i) => i.id))
      set({ items: [...get().items, ...page.items.filter((i) => !seen.has(i.id))], unread: page.unread, more: page.more, error: null })
    } catch (e) {
      if (mine === epoch) set({ error: failure(e) })
    }
  },

  markRead: async (ids) => {
    const mine = epoch
    const before = get()
    const unreadIds = before.items.filter((i) => ids.includes(i.id) && !i.read).map((i) => i.id)
    if (unreadIds.length === 0) return
    // Shown at once; put back if the server says no.
    set({ items: before.items.map((i) => (unreadIds.includes(i.id) ? { ...i, read: true } : i)), unread: Math.max(0, before.unread - unreadIds.length) })
    try {
      await notificationsApi.markRead(unreadIds)
    } catch (e) {
      if (mine !== epoch) return
      set({ items: get().items.map((i) => (unreadIds.includes(i.id) ? { ...i, read: false } : i)), unread: get().unread + unreadIds.length, error: failure(e) })
    }
  },

  markAllRead: async () => {
    const mine = epoch
    const before = get()
    if (before.unread === 0) return
    const was = new Set(before.items.filter((i) => !i.read).map((i) => i.id))
    set({ items: before.items.map((i) => ({ ...i, read: true })), unread: 0 })
    try {
      await notificationsApi.markRead('all')
    } catch (e) {
      if (mine !== epoch) return
      // Only the ones this changed are put back, so rows that arrived meanwhile are kept.
      set({ items: get().items.map((i) => (was.has(i.id) ? { ...i, read: false } : i)), unread: before.unread, error: failure(e) })
    }
  },

  dismiss: async (id) => {
    const mine = epoch
    const before = get()
    const item = before.items.find((i) => i.id === id)
    if (!item) return
    set({ items: before.items.filter((i) => i.id !== id), unread: item.read ? before.unread : Math.max(0, before.unread - 1) })
    try {
      await notificationsApi.dismiss([id])
    } catch (e) {
      if (mine !== epoch) return
      // Only this item comes back, in its place. Another dismissal that worked meanwhile stays dismissed.
      const items = get().items.some((i) => i.id === id) ? get().items : [...get().items, item].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
      set({ items, unread: item.read ? get().unread : get().unread + 1, error: failure(e) })
    }
  },

  reset: () => {
    epoch++
    set({ ...initial })
  },
}))

/** What the list shows, after the filter. */
export function visibleItems(items: InboxItem[], filter: Filter): InboxItem[] {
  if (filter === 'all') return items
  if (filter === 'unread') return items.filter((i) => !i.read)
  return items.filter((i) => i.category === filter)
}

export type Group = 'Today' | 'Yesterday' | 'Earlier'

/** Today, Yesterday and Earlier by the viewer's own calendar days. */
export function groupOf(createdAt: string, now: Date = new Date()): Group {
  const d = new Date(createdAt)
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((day(now) - day(d)) / 86_400_000)
  return diff <= 0 ? 'Today' : diff === 1 ? 'Yesterday' : 'Earlier'
}

export function relativeTime(createdAt: string, now: Date = new Date()): string {
  const seconds = Math.max(0, Math.round((now.getTime() - new Date(createdAt).getTime()) / 1000))
  if (seconds < 60) return 'Just now'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.floor(hours / 24)
  return days < 7 ? `${days} d ago` : new Date(createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
