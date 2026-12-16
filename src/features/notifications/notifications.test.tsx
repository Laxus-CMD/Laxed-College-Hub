import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/features/auth/api'
import { notificationsApi, type InboxItem } from '@/features/notifications/api'
import { NotificationBell } from '@/features/notifications/NotificationBell'
import { NotificationList } from '@/features/notifications/NotificationList'
import { browse, owner, useBrowse } from '@/store/terms'
import { useSettingsStore } from '@/store/useSettingsStore'
import { isPlace, openPlace } from '@/features/notifications/openRoute'
import { groupOf, relativeTime, useNotificationStore, visibleItems } from '@/features/notifications/store'
import { setBadge } from '@/features/notifications/lifecycle'
import { useAuthStore } from '@/store/useAuthStore'

const NOW = new Date('2026-12-07T12:00:00')
const item = (over: Partial<InboxItem> = {}): InboxItem => ({ id: 'i1', category: 'class', title: 'Class starting soon', body: 'You have a class in 15 minutes.', route: 'schedule', createdAt: new Date(NOW.getTime() - 5 * 60_000).toISOString(), read: false, ...over })

vi.mock('@/features/notifications/api', async (orig) => {
  const real = await orig<typeof import('@/features/notifications/api')>()
  return { ...real, notificationsApi: { inbox: vi.fn(), markRead: vi.fn(), dismiss: vi.fn(), config: vi.fn() } }
})
const api = notificationsApi as unknown as Record<'inbox' | 'markRead' | 'dismiss', ReturnType<typeof vi.fn>>

const ACCOUNT = { id: 'u1', email: 'a@b.test', name: 'A', role: 'user' as const, isActive: true, lastLoginAt: null, createdAt: '', picture: null, hasPassword: true, hasGoogle: false }
beforeEach(() => {
  vi.clearAllMocks()
  useNotificationStore.getState().reset()
  useAuthStore.setState({ account: ACCOUNT, guest: false })
})

describe('grouping and time', () => {
  it('groups by the viewer’s own days', () => {
    expect(groupOf('2026-12-07T08:00:00', NOW)).toBe('Today')
    expect(groupOf('2026-12-06T23:59:00', NOW)).toBe('Yesterday')
    expect(groupOf('2026-12-01T10:00:00', NOW)).toBe('Earlier')
  })

  it('says how long ago, in plain words', () => {
    expect(relativeTime(new Date(NOW.getTime() - 20_000).toISOString(), NOW)).toBe('Just now')
    expect(relativeTime(new Date(NOW.getTime() - 5 * 60_000).toISOString(), NOW)).toBe('5 min ago')
    expect(relativeTime(new Date(NOW.getTime() - 3 * 3600_000).toISOString(), NOW)).toBe('3 h ago')
    expect(relativeTime(new Date(NOW.getTime() - 2 * 86_400_000).toISOString(), NOW)).toBe('2 d ago')
  })

  it('filters', () => {
    const items = [item({ id: 'a' }), item({ id: 'b', read: true }), item({ id: 'c', category: 'task' })]
    expect(visibleItems(items, 'all')).toHaveLength(3)
    expect(visibleItems(items, 'unread').map((i) => i.id)).toEqual(['a', 'c'])
    expect(visibleItems(items, 'task').map((i) => i.id)).toEqual(['c'])
  })
})

describe('the inbox store', () => {
  it('loads, and a missing feature on the server just means there is nothing to show', async () => {
    api.inbox.mockResolvedValueOnce({ items: [item()], unread: 1, more: false })
    await useNotificationStore.getState().load()
    expect(useNotificationStore.getState()).toMatchObject({ unread: 1, error: null, unavailable: false })
    api.inbox.mockRejectedValueOnce(new ApiError(404, 'Not found'))
    await useNotificationStore.getState().load()
    expect(useNotificationStore.getState()).toMatchObject({ unavailable: true, items: [] })
  })

  it('tells being offline from other failures, and keeps the old list', async () => {
    api.inbox.mockResolvedValueOnce({ items: [item()], unread: 1, more: false })
    await useNotificationStore.getState().load()
    api.inbox.mockRejectedValueOnce(new ApiError(0, 'offline'))
    await useNotificationStore.getState().load()
    expect(useNotificationStore.getState()).toMatchObject({ error: 'offline', unread: 1 })
    expect(useNotificationStore.getState().items).toHaveLength(1)
  })

  it('reading shows at once and is put back if the server says no', async () => {
    api.inbox.mockResolvedValueOnce({ items: [item()], unread: 1, more: false })
    await useNotificationStore.getState().load()
    api.markRead.mockRejectedValueOnce(new ApiError(500, 'no'))
    const p = useNotificationStore.getState().markRead(['i1'])
    expect(useNotificationStore.getState().unread).toBe(0)
    await p
    expect(useNotificationStore.getState()).toMatchObject({ unread: 1, error: 'failed' })
    expect(useNotificationStore.getState().items[0]!.read).toBe(false)
  })

  it('dismissing removes it and counts it as read', async () => {
    api.inbox.mockResolvedValueOnce({ items: [item(), item({ id: 'i2', read: true })], unread: 1, more: false })
    await useNotificationStore.getState().load()
    api.dismiss.mockResolvedValue({ ok: true })
    await useNotificationStore.getState().dismiss('i1')
    expect(useNotificationStore.getState()).toMatchObject({ unread: 0 })
    expect(useNotificationStore.getState().items.map((i) => i.id)).toEqual(['i2'])
  })

  it('a failed dismissal puts back only its own item', async () => {
    api.inbox.mockResolvedValueOnce({ items: [item({ id: 'a' }), item({ id: 'b', createdAt: new Date(NOW.getTime() - 9 * 60_000).toISOString() })], unread: 2, more: false })
    await useNotificationStore.getState().load()
    api.dismiss.mockRejectedValueOnce(new ApiError(500, 'no')).mockResolvedValueOnce({ ok: true })
    await Promise.all([useNotificationStore.getState().dismiss('a'), useNotificationStore.getState().dismiss('b')])
    expect(useNotificationStore.getState().items.map((i) => i.id)).toEqual(['a'])
    expect(useNotificationStore.getState().unread).toBe(1)
  })

  it('an answer that arrives after the account changed is thrown away', async () => {
    let resolve!: (v: unknown) => void
    api.inbox.mockReturnValueOnce(new Promise((r) => (resolve = r)))
    const loading = useNotificationStore.getState().load()
    useNotificationStore.getState().reset()
    resolve({ items: [item({ title: 'Someone else’s' })], unread: 1, more: false })
    await loading
    expect(useNotificationStore.getState().items).toEqual([])
  })
})

describe('the list', () => {
  it('shows days, unread marks and an empty state', async () => {
    api.inbox.mockResolvedValue({ items: [item(), item({ id: 'i2', title: 'Due soon', category: 'task', read: true, createdAt: '2026-12-01T10:00:00.000Z' })], unread: 1, more: false })
    render(<NotificationList />)
    expect(await screen.findByText('Class starting soon')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Earlier' })).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Earlier' })).getByText('Due soon')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Mark all read/ })).toBeEnabled()
  })

  it('opens the place, marks it read, and dismissing needs no navigation', async () => {
    api.inbox.mockResolvedValue({ items: [item()], unread: 1, more: false })
    api.markRead.mockResolvedValue({ ok: true })
    api.dismiss.mockResolvedValue({ ok: true })
    const onOpen = vi.fn()
    render(<NotificationList onOpen={onOpen} />)
    await userEvent.click(await screen.findByRole('button', { name: /^Class starting soon/ }))
    expect(window.location.hash).toBe('#schedule')
    expect(api.markRead).toHaveBeenCalledWith(['i1'])
    expect(onOpen).toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss: Class starting soon' }))
    expect(api.dismiss).toHaveBeenCalledWith(['i1'])
  })

  it('says so when it cannot update, with a way to try again', async () => {
    api.inbox.mockRejectedValueOnce(new ApiError(0, 'offline'))
    render(<NotificationList />)
    expect(await screen.findByRole('alert')).toHaveTextContent(/offline/)
    api.inbox.mockResolvedValueOnce({ items: [], unread: 0, more: false })
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(screen.getByText('Nothing yet')).toBeInTheDocument()
  })
})

describe('the bell', () => {
  it('is not there for a guest, and shows the unread count for an account', async () => {
    useAuthStore.setState({ account: null, guest: true })
    const { container } = render(<NotificationBell />)
    expect(container).toBeEmptyDOMElement()
    act(() => {
      useAuthStore.setState({ account: ACCOUNT, guest: false })
      useNotificationStore.setState({ unread: 3 })
    })
    expect(await screen.findByRole('button', { name: 'Notifications, 3 unread' })).toBeInTheDocument()
  })
})

describe('the bell panel', () => {
  it('closes when the bell is pressed again, instead of closing and reopening', async () => {
    Object.defineProperty(window, 'matchMedia', { value: (q: string) => ({ matches: true, media: q, addEventListener: () => {}, removeEventListener: () => {} }), configurable: true })
    api.inbox.mockResolvedValue({ items: [], unread: 0, more: false })
    render(<NotificationBell />)
    const bell = await screen.findByRole('button', { name: 'Notifications' })
    await userEvent.click(bell)
    expect(await screen.findByRole('dialog', { name: 'Notifications' })).toBeInTheDocument()
    await userEvent.click(bell)
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Notifications' })).toBeNull())
    Object.defineProperty(window, 'matchMedia', { value: undefined, configurable: true })
  })

  it('nothing is fetched for a guest', async () => {
    useAuthStore.setState({ account: null, guest: true })
    await useNotificationStore.getState().load()
    expect(api.inbox).not.toHaveBeenCalled()
  })
})

describe('places a notification may open', () => {
  it('only the fixed list', () => {
    expect(isPlace('tasks')).toBe(true)
    expect(isPlace('https://evil.test')).toBe(false)
    expect(isPlace('constructor')).toBe(false)
    expect(isPlace('__proto__')).toBe(false)
    window.location.hash = '#overview'
    expect(openPlace('//evil.test')).toBe(false)
    expect(window.location.hash).toBe('#overview')
    expect(openPlace('tasks')).toBe(true)
    expect(window.location.hash).toBe('#assignments')
  })

  it('shows the active term, which reminders are about, when another term was being browsed', () => {
    const term = (id: string, past: boolean) => ({ id, name: id, start: '', past })
    useSettingsStore.setState({ workspace: { active: 'second', terms: [term('first', true), term('second', false)] } })
    browse('first')
    openPlace('notifications')
    expect(owner()).toBe('first')
    openPlace('tasks')
    expect(owner()).toBe('second')
    useSettingsStore.setState({ workspace: undefined })
    useBrowse.setState({ id: undefined })
  })
})

describe('the app badge', () => {
  it('follows the count where supported, and does nothing where it is not', () => {
    const set = vi.fn(() => Promise.resolve())
    const clear = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'setAppBadge', { value: set, configurable: true })
    Object.defineProperty(navigator, 'clearAppBadge', { value: clear, configurable: true })
    setBadge(4)
    expect(set).toHaveBeenCalledWith(4)
    setBadge(0)
    expect(clear).toHaveBeenCalled()
    Object.defineProperty(navigator, 'setAppBadge', { value: undefined, configurable: true })
    Object.defineProperty(navigator, 'clearAppBadge', { value: undefined, configurable: true })
    expect(() => setBadge(2)).not.toThrow()
  })
})
