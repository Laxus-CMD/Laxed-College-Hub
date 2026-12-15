// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { applyPatch, DEFAULT_SETTINGS, inQuietHours, readSettings, settingsPatch, settingsSchema } from './settings.ts'

describe('notification settings', () => {
  it('the defaults are valid, private, and keep the noisy extras off', () => {
    expect(settingsSchema.safeParse(DEFAULT_SETTINGS).success).toBe(true)
    expect(DEFAULT_SETTINGS.preview).toBe('private')
    expect(DEFAULT_SETTINGS.categories).toMatchObject({ briefing: false, weekly: false, overdue: false })
  })

  it('rejects anything unexpected', () => {
    const bad = (patch: object) => settingsSchema.safeParse({ ...DEFAULT_SETTINGS, ...patch }).success
    expect(bad({ timeZone: 'Mars/Olympus' })).toBe(false)
    expect(bad({ timeZone: 'America/New_York' })).toBe(true)
    expect(bad({ classLeadMinutes: 7 })).toBe(false)
    expect(bad({ assignmentLeadHours: [1, 3, 6, 12] })).toBe(false)
    expect(bad({ briefingTime: '7:30' })).toBe(false)
    expect(bad({ preview: 'everything' })).toBe(false)
    expect(bad({ extra: 1 })).toBe(false)
  })

  it('reads a damaged or older record as the defaults, keeping what is still valid', () => {
    expect(readSettings(null)).toEqual(DEFAULT_SETTINGS)
    expect(readSettings({ classLeadMinutes: 999 })).toEqual(DEFAULT_SETTINGS)
    expect(readSettings({ classLeadMinutes: 30 }).classLeadMinutes).toBe(30)
  })

  it('quiet hours, including a window that crosses midnight', () => {
    const night = { enabled: true, start: '22:00', end: '07:00' }
    expect(inQuietHours(night, 23 * 60)).toBe(true)
    expect(inQuietHours(night, 3 * 60)).toBe(true)
    expect(inQuietHours(night, 7 * 60)).toBe(false)
    expect(inQuietHours(night, 12 * 60)).toBe(false)
    const day = { enabled: true, start: '13:00', end: '15:00' }
    expect(inQuietHours(day, 14 * 60)).toBe(true)
    expect(inQuietHours(day, 15 * 60)).toBe(false)
    expect(inQuietHours({ ...night, enabled: false }, 23 * 60)).toBe(false)
    expect(inQuietHours({ enabled: true, start: '08:00', end: '08:00' }, 8 * 60)).toBe(false)
  })

  it('a change only touches what it names, and null puts a field back', () => {
    const base = applyPatch(DEFAULT_SETTINGS, { classLeadMinutes: 30, quiet: { enabled: true }, categories: { briefing: true } })
    expect(base).toMatchObject({ classLeadMinutes: 30, quiet: { enabled: true, start: '22:00', end: '07:00' }, categories: { briefing: true, class: true } })
    expect(applyPatch(base, { classLeadMinutes: null }).classLeadMinutes).toBe(15)
    expect(applyPatch(base, { preview: 'detailed' }).classLeadMinutes).toBe(30)
    expect(applyPatch(base, { timeZone: 'America/New_York' }).timeZone).toBe('America/New_York')
    expect(applyPatch(applyPatch(base, { timeZone: 'America/New_York' }), { timeZone: null }).timeZone).toBeNull()
    expect(settingsPatch.safeParse({ nonsense: 1 }).success).toBe(false)
    expect(settingsPatch.safeParse({ classLeadMinutes: 7 }).success).toBe(false)
  })
})
