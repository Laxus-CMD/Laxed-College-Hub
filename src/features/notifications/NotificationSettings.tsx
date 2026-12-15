import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Choice, ChoiceGroup, Input, Select } from '@/components/ui/Field'
import { notificationsApi, type Category, type Device, type NotificationConfig, type NotificationSettings } from '@/features/notifications/api'
import { InstallSection } from '@/pwa/InstallSection'
import { disablePush, enablePush, refreshPushState, usePushStore, type PushState } from '@/pwa/push'

const CATEGORY_LABELS: Array<{ id: Category; label: string; hint?: string }> = [
  { id: 'class', label: 'Class reminders' },
  { id: 'assignment', label: 'Assignment reminders' },
  { id: 'task', label: 'Task reminders' },
  { id: 'overdue', label: 'Overdue summaries', hint: 'One reminder after a deadline passes.' },
  { id: 'pomodoro', label: 'Focus timer alerts' },
  { id: 'briefing', label: 'Daily briefing', hint: 'A short summary each morning.' },
  { id: 'weekly', label: 'Weekly summary' },
  { id: 'system', label: 'Product updates' },
]
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const LEADS = [1, 3, 6, 12, 24, 48]

const STATUS: Record<PushState, string> = {
  unknown: 'Checking this device…',
  unavailable: 'Notifications are not switched on for this site yet.',
  unsupported: 'This browser cannot receive notifications from College Hub.',
  'installation-required': 'On iPhone and iPad, add College Hub to your Home Screen first, then open it from there.',
  denied: 'Notifications are blocked for College Hub on this device. Change that in your device or browser settings, then come back.',
  ready: 'Off on this device.',
  subscribing: 'Turning on…',
  active: 'On for this device.',
  error: 'Something went wrong.',
}

function zones(): string[] {
  const list = (Intl as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone')
  return list && list.length > 0 ? list : ['Asia/Manila', 'UTC']
}

/** Notification settings. What is saved for the account (every device) is kept apart from what this one device allows. */
export function NotificationSettingsDialog({ onClose }: { onClose: () => void }) {
  const push = usePushStore()
  const [config, setConfig] = useState<NotificationConfig | null | undefined>(undefined)
  const [settings, setSettings] = useState<NotificationSettings | null>(null)
  const [devices, setDevices] = useState<Device[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const timeZoneList = useMemo(() => zones(), [])

  useEffect(() => {
    let alive = true
    void (async () => {
      const c = await notificationsApi.config()
      if (!alive) return
      setConfig(c)
      if (c?.enabled) {
        setSettings(c.settings)
        void refreshPushState()
        notificationsApi.devices().then((d) => alive && setDevices(d), () => {})
      }
    })()
    return () => {
      alive = false
    }
  }, [])

  const save = async (patch: Record<string, unknown>) => {
    setSaving(true)
    try {
      setSettings(await notificationsApi.saveSettings(patch))
      setMessage(null)
    } catch {
      setMessage('That could not be saved. Check your connection and try again.')
    } finally {
      setSaving(false)
    }
  }
  const reloadDevices = () => notificationsApi.devices().then(setDevices, () => {})

  if (config === undefined) return <Dialog title="Notifications" onClose={onClose}><p role="status" className="text-[13px] text-muted">Loading…</p></Dialog>
  if (!config?.enabled || !settings) {
    return (
      <Dialog title="Notifications" onClose={onClose}>
        <p className="text-[14px] text-muted">
          Notifications are not available here yet. They need a College Hub account and a site that has them switched on. Reminders still show inside the app while it is open.
        </p>
      </Dialog>
    )
  }

  const set = <K extends keyof NotificationSettings>(key: K, value: NotificationSettings[K] | null) => save({ [key]: value })
  const toggleLead = (key: 'assignmentLeadHours' | 'taskLeadHours', hours: number) => {
    const has = settings[key].includes(hours)
    const next = has ? settings[key].filter((h) => h !== hours) : [...settings[key], hours].sort((a, b) => a - b).slice(0, 3)
    void set(key, next)
  }

  return (
    <Dialog title="Notifications" onClose={onClose} wide>
      <div className="flex flex-col gap-6">
        <p aria-live="polite" role="status" className="sr-only">
          {message ?? ''}
        </p>
        <section aria-labelledby="this-device" className="flex flex-col gap-3">
          <h3 id="this-device" className="text-[15px] font-semibold">This device</h3>
          <p className="text-[13px] text-muted">{push.error ?? STATUS[push.state]}</p>
          <InstallSection />
          <div className="flex flex-wrap gap-2">
            {push.state === 'ready' || push.state === 'error' ? (
              <Button variant="primary" onClick={() => void enablePush().then(reloadDevices)}>Turn on notifications</Button>
            ) : null}
            {push.state === 'active' ? (
              <>
                <Button
                  onClick={() =>
                    notificationsApi.test().then(
                      (r) => setMessage(r.devices === 0 ? 'No devices to send to.' : `Sent to ${r.accepted} of ${r.devices} device${r.devices === 1 ? '' : 's'}. It can take a moment to appear.`),
                      () => setMessage('The test could not be sent.'),
                    )
                  }
                >
                  Send a test
                </Button>
                <Button variant="subtle" onClick={() => void disablePush().then(reloadDevices)}>Turn off on this device</Button>
              </>
            ) : null}
          </div>
          {message ? <p className="text-[13px] text-muted">{message}</p> : null}
          {!config.deliveryOn ? <p className="text-[13px] text-muted">Delivery to devices is not switched on yet. Reminders appear in your notification list.</p> : null}
          <p className="text-[12px] text-faint">Reminders usually arrive within minutes of their time. They are not exact, and a reminder that is too late to help is skipped.</p>
        </section>

        {devices.length > 0 ? (
          <section aria-labelledby="devices" className="flex flex-col gap-2">
            <h3 id="devices" className="text-[15px] font-semibold">Your devices</h3>
            <ul className="flex flex-col divide-y divide-line rounded-xl border border-line">
              {devices.map((d) => (
                <li key={d.id} className="flex items-center gap-3 px-3 py-2 text-[13px]">
                  <span className="min-w-0 flex-1 truncate">{d.label || `${d.platform[0]!.toUpperCase()}${d.platform.slice(1)} device`}</span>
                  <span className="text-faint">added {new Date(d.createdAt).toLocaleDateString()}</span>
                  <Button size="sm" variant="subtle" aria-label={`Remove ${d.label || d.platform + ' device'}`} onClick={() => notificationsApi.removeDevice(d.id).then(reloadDevices, () => setMessage('That device could not be removed.'))}>
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
            <p className="text-[12px] text-faint">Removing a device stops reminders on it. The device's own permission is separate and is changed in its settings.</p>
          </section>
        ) : null}

        <section aria-labelledby="account-settings" className="flex flex-col gap-4">
          <div>
            <h3 id="account-settings" className="text-[15px] font-semibold">Your account (all devices)</h3>
            <p className="text-[13px] text-muted">These follow you to every device you turn notifications on for.</p>
          </div>
          <ChoiceGroup legend="Send me">
            {CATEGORY_LABELS.map((c) => (
              <Choice key={c.id} type="checkbox" name="categories" value={c.id} checked={settings.categories[c.id]} onChange={() => void save({ categories: { [c.id]: !settings.categories[c.id] } })}>
                {c.label}
              </Choice>
            ))}
          </ChoiceGroup>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-[13px] font-medium text-muted">
              Class reminder
              <Select value={settings.classLeadMinutes} onChange={(e) => void set('classLeadMinutes', Number(e.target.value) as NotificationSettings['classLeadMinutes'])}>
                {[5, 15, 30, 60].map((m) => (
                  <option key={m} value={m}>{m} minutes before</option>
                ))}
              </Select>
            </label>
            <label className="flex flex-col gap-1.5 text-[13px] font-medium text-muted">
              Time zone
              <Select value={settings.timeZone ?? ''} onChange={(e) => void set('timeZone', e.target.value || null)}>
                <option value="">Default (Asia/Manila)</option>
                {timeZoneList.map((z) => (
                  <option key={z} value={z}>{z}</option>
                ))}
              </Select>
            </label>
          </div>
          <ChoiceGroup legend="Assignment reminders, hours before (up to 3)">
            {LEADS.map((h) => (
              <Choice key={h} type="checkbox" name="assignmentLead" value={String(h)} checked={settings.assignmentLeadHours.includes(h)} onChange={() => toggleLead('assignmentLeadHours', h)}>
                {h} h
              </Choice>
            ))}
          </ChoiceGroup>
          <ChoiceGroup legend="Task reminders, hours before (up to 3)">
            {LEADS.map((h) => (
              <Choice key={h} type="checkbox" name="taskLead" value={String(h)} checked={settings.taskLeadHours.includes(h)} onChange={() => toggleLead('taskLeadHours', h)}>
                {h} h
              </Choice>
            ))}
          </ChoiceGroup>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1.5 text-[13px] font-medium text-muted">
              Daily briefing at
              <Input type="time" value={settings.briefingTime} onChange={(e) => e.target.value && void set('briefingTime', e.target.value)} />
            </label>
            <label className="flex flex-col gap-1.5 text-[13px] font-medium text-muted">
              Weekly summary on
              <Select value={settings.weeklyDay} onChange={(e) => void set('weeklyDay', Number(e.target.value))}>
                {WEEKDAYS.map((d, i) => (
                  <option key={d} value={i}>{d}</option>
                ))}
              </Select>
            </label>
            <label className="flex flex-col gap-1.5 text-[13px] font-medium text-muted">
              at
              <Input type="time" value={settings.weeklyTime} onChange={(e) => e.target.value && void set('weeklyTime', e.target.value)} />
            </label>
          </div>
          <div className="flex flex-col gap-2">
            <label className="flex items-center gap-2 text-[14px]">
              <input type="checkbox" checked={settings.quiet.enabled} onChange={() => void save({ quiet: { enabled: !settings.quiet.enabled } })} />
              Quiet hours
            </label>
            {settings.quiet.enabled ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-[13px] font-medium text-muted">
                  From
                  <Input type="time" value={settings.quiet.start} onChange={(e) => e.target.value && void save({ quiet: { start: e.target.value } })} />
                </label>
                <label className="flex flex-col gap-1.5 text-[13px] font-medium text-muted">
                  Until
                  <Input type="time" value={settings.quiet.end} onChange={(e) => e.target.value && void save({ quiet: { end: e.target.value } })} />
                </label>
              </div>
            ) : null}
            <p className="text-[12px] text-faint">Reminders wait until quiet hours end, or are skipped if that would be too late. Focus timers are not held.</p>
          </div>
          <ChoiceGroup legend="On the lock screen, show">
            <Choice type="radio" name="preview" value="private" checked={settings.preview === 'private'} onChange={() => void set('preview', 'private')}>
              Nothing specific
            </Choice>
            <Choice type="radio" name="preview" value="detailed" checked={settings.preview === 'detailed'} onChange={() => void set('preview', 'detailed')}>
              Class and task names
            </Choice>
          </ChoiceGroup>
          {saving ? <p className="text-[12px] text-faint">Saving…</p> : null}
        </section>
      </div>
    </Dialog>
  )
}
