import { request } from '@/features/auth/api'

export type Category = 'class' | 'assignment' | 'task' | 'overdue' | 'pomodoro' | 'briefing' | 'weekly' | 'system'

export interface NotificationSettings {
  timeZone: string | null
  categories: Record<Category, boolean>
  classLeadMinutes: 5 | 15 | 30 | 60
  assignmentLeadHours: number[]
  taskLeadHours: number[]
  briefingTime: string
  weeklyDay: number
  weeklyTime: string
  quiet: { enabled: boolean; start: string; end: string }
  preview: 'private' | 'detailed'
}

export interface NotificationConfig {
  enabled: boolean
  deliveryOn: boolean
  publicKey: string | null
  optedIn: boolean
  settings: NotificationSettings
}

export interface Device {
  id: string
  label: string | null
  platform: string
  createdAt: string
  lastSuccessAt: string | null
}

export interface SubscriptionJson {
  endpoint: string
  expirationTime: number | null
  keys: { p256dh: string; auth: string }
}

export interface InboxItem {
  id: string
  category: Category
  title: string
  body: string
  route: 'overview' | 'schedule' | 'tasks' | 'notifications'
  createdAt: string
  read: boolean
}

export interface InboxPage {
  items: InboxItem[]
  unread: number
  more: boolean
}

export const notificationsApi = {
  inbox: (before?: { createdAt: string; id: string }) =>
    request<InboxPage>('GET', `/notifications/inbox${before ? `?before=${encodeURIComponent(before.createdAt)}&beforeId=${before.id}` : ''}`),
  markRead: (ids: string[] | 'all') => request<{ ok: true }>('POST', '/notifications/inbox/read', ids === 'all' ? { all: true } : { ids }),
  dismiss: (ids: string[] | 'all') => request<{ ok: true }>('POST', '/notifications/inbox/dismiss', ids === 'all' ? { all: true } : { ids }),
  timerSet: (timerId: string, body: { phase: 'focus' | 'break'; remainingMs: number; seq: number; installationId?: string }) => request<{ ok: true; result: string }>('PUT', `/notifications/timers/${timerId}`, body),
  timerCancel: (timerId: string, seq: number) => request<{ ok: true }>('DELETE', `/notifications/timers/${timerId}`, { seq }),
  /** Null when this site has no server, or notifications are not available to this account. */
  config: () => request<NotificationConfig>('GET', '/notifications/config').catch(() => null),
  subscribe: (body: { subscription: SubscriptionJson; installationId: string; platform: string; label?: string; seq: number; forAccount: string; intent: 'enroll' | 'refresh' | 'rotate'; replaces?: string }) =>
    request<{ ok: true; id?: string; stale?: boolean; removed?: boolean; tag?: string }>('PUT', '/notifications/subscription', body),
  unsubscribe: (body: { endpoint: string; seq: number }, keepalive = false) => request<{ ok: true }>('DELETE', '/notifications/subscription', body, { keepalive }),
  devices: () => request<{ devices: Device[] }>('GET', '/notifications/devices').then((r) => r.devices),
  removeDevice: (id: string) => request<{ ok: true }>('DELETE', `/notifications/devices/${id}`, {}),
  renameDevice: (id: string, label: string | null) => request<{ ok: true }>('PATCH', `/notifications/devices/${id}`, { label }),
  settings: () => request<{ settings: NotificationSettings }>('GET', '/notifications/settings').then((r) => r.settings),
  saveSettings: (patch: Record<string, unknown>) => request<{ settings: NotificationSettings }>('PATCH', '/notifications/settings', patch).then((r) => r.settings),
  test: () => request<{ devices: number; accepted: number }>('POST', '/notifications/test'),
}
