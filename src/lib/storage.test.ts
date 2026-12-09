import { afterEach, describe, expect, it, vi } from 'vitest'
import { readDevice, removeDevice, retryDeviceWrites, useStorageHealth, writeDevice } from '@/lib/storage'
import { sync } from '@/sync/engine'

afterEach(() => {
  vi.restoreAllMocks()
  removeDevice('t.big')
  removeDevice('t.small')
  useStorageHealth.setState({ ok: true })
})

describe('storage health', () => {
  it('stays unhealthy while any key is held only in memory, even if a later write succeeds', () => {
    const real = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === 't.big') throw new DOMException('full', 'QuotaExceededError')
      return real.call(this, key, value)
    })
    writeDevice('t.big', 'x')
    writeDevice('t.small', 'y')
    expect(useStorageHealth.getState().ok).toBe(false)
  })

  it('recovers once the refused key finally gets through', () => {
    const real = Storage.prototype.setItem
    let full = true
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (full && key === 't.big') throw new DOMException('full', 'QuotaExceededError')
      return real.call(this, key, value)
    })
    writeDevice('t.big', 'x')
    expect(useStorageHealth.getState().ok).toBe(false)
    full = false
    writeDevice('t.big', 'x')
    expect(useStorageHealth.getState().ok).toBe(true)
  })
})

describe('retrying a failed save', () => {
  it('rewrites a refused key that no store owns, through the real Retry save path', () => {
    const real = Storage.prototype.setItem
    let full = true
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (full && key === 't.theme') throw new DOMException('full', 'QuotaExceededError')
      return real.call(this, key, value)
    })
    writeDevice('t.theme', 'dark')
    expect(useStorageHealth.getState().ok).toBe(false)
    // Still refused: retrying must not claim success.
    sync.retryLocalSave()
    expect(useStorageHealth.getState().ok).toBe(false)
    full = false
    sync.retryLocalSave()
    expect(useStorageHealth.getState().ok).toBe(true)
    expect(localStorage.getItem('t.theme')).toBe('dark')
    removeDevice('t.theme')
  })

  it('keeps the newest value of a refused key and reports what is still stuck', () => {
    const real = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === 't.big') throw new DOMException('full', 'QuotaExceededError')
      return real.call(this, key, value)
    })
    writeDevice('t.big', 'old')
    writeDevice('t.big', 'new')
    expect(retryDeviceWrites()).toBe(false)
    expect(readDevice('t.big')).toBe('new')
  })
})
