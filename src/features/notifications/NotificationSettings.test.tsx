import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { notificationsApi, type NotificationConfig, type NotificationSettings } from '@/features/notifications/api'
import { NotificationSettingsDialog } from '@/features/notifications/NotificationSettings'
import { usePushStore } from '@/pwa/push'

vi.mock('@/features/notifications/api', async (orig) => {
  const real = await orig<typeof import('@/features/notifications/api')>()
  return { ...real, notificationsApi: { config: vi.fn(), devices: vi.fn(), saveSettings: vi.fn(), test: vi.fn(), removeDevice: vi.fn() } }
})
vi.mock('@/pwa/push', async (orig) => {
  const real = await orig<typeof import('@/pwa/push')>()
  return { ...real, refreshPushState: vi.fn(() => Promise.resolve('ready')), enablePush: vi.fn(() => Promise.resolve('active')), disablePush: vi.fn(() => Promise.resolve()) }
})
const api = notificationsApi as unknown as Record<'config' | 'devices' | 'saveSettings' | 'test' | 'removeDevice', ReturnType<typeof vi.fn>>

const settings: NotificationSettings = {
  timeZone: null,
  categories: { class: true, assignment: true, task: true, overdue: false, pomodoro: true, briefing: false, weekly: false, system: true },
  classLeadMinutes: 15,
  assignmentLeadHours: [24],
  taskLeadHours: [24],
  briefingTime: '07:30',
  weeklyDay: 0,
  weeklyTime: '18:00',
  quiet: { enabled: false, start: '22:00', end: '07:00' },
  preview: 'private',
}
const config = (over: Partial<NotificationConfig> = {}): NotificationConfig => ({ enabled: true, deliveryOn: true, publicKey: 'k', optedIn: true, settings, ...over })

beforeEach(() => {
  vi.clearAllMocks()
  api.devices.mockResolvedValue([])
  usePushStore.setState({ state: 'ready', error: null })
})

describe('notification settings', () => {
  it('says plainly when notifications are not available', async () => {
    api.config.mockResolvedValue(null)
    render(<NotificationSettingsDialog onClose={() => {}} />)
    expect(await screen.findByText(/not available here yet/)).toBeInTheDocument()
  })

  it('keeps this device apart from the account, and never claims exact timing', async () => {
    api.config.mockResolvedValue(config())
    render(<NotificationSettingsDialog onClose={() => {}} />)
    expect(await screen.findByRole('heading', { name: 'This device' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Your account (all devices)' })).toBeInTheDocument()
    expect(screen.getByText(/not exact/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Turn on notifications' })).toBeInTheDocument()
  })

  it('explains a blocked device without offering to override it', async () => {
    usePushStore.setState({ state: 'denied', error: null })
    api.config.mockResolvedValue(config())
    render(<NotificationSettingsDialog onClose={() => {}} />)
    expect(await screen.findByText(/blocked for College Hub on this device/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Turn on notifications' })).toBeNull()
  })

  it('shows the Home Screen steps on an iPhone browser tab', async () => {
    usePushStore.setState({ state: 'installation-required', error: null })
    api.config.mockResolvedValue(config())
    render(<NotificationSettingsDialog onClose={() => {}} />)
    expect(await screen.findByText(/add College Hub to your Home Screen first/)).toBeInTheDocument()
  })

  it('saves only what changed', async () => {
    api.config.mockResolvedValue(config())
    api.saveSettings.mockResolvedValue({ ...settings, categories: { ...settings.categories, briefing: true } })
    render(<NotificationSettingsDialog onClose={() => {}} />)
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Daily briefing' }))
    expect(api.saveSettings).toHaveBeenCalledWith({ categories: { briefing: true } })
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Daily briefing' })).toBeChecked())
  })

  it('lists devices and removes one', async () => {
    api.config.mockResolvedValue(config())
    api.devices.mockResolvedValue([{ id: 'd1', label: 'My phone', platform: 'ios', createdAt: '2026-12-01T00:00:00Z', lastSuccessAt: null }])
    api.removeDevice.mockResolvedValue({ ok: true })
    render(<NotificationSettingsDialog onClose={() => {}} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Remove My phone' }))
    expect(api.removeDevice).toHaveBeenCalledWith('d1')
  })
})
