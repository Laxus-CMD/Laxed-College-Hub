import { afterEach, describe, expect, it, vi } from 'vitest'
import { removeDevice, useStorageHealth, writeDevice } from '@/lib/storage'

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
