import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { InstallSection } from '@/pwa/InstallSection'
import type { PwaEnv } from '@/pwa/capabilities'
import { useInstallStore } from '@/pwa/install'

const env = (over: Partial<PwaEnv> = {}): PwaEnv => ({
  isSecureContext: true,
  hasServiceWorker: true,
  hasPushManager: true,
  notificationPermission: 'default',
  standalone: false,
  hasBadgeApi: false,
  userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/130',
  platform: 'Linux x86_64',
  maxTouchPoints: 0,
  ...over,
})
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Version/17.4 Mobile/15E148 Safari/604.1'

describe('InstallSection', () => {
  beforeEach(() => useInstallStore.setState({ event: null, installed: false }))

  it('shows Add to Home Screen steps on an iPhone in the browser', () => {
    render(<InstallSection env={env({ userAgent: IPHONE, platform: 'iPhone' })} />)
    expect(screen.getByText(/Add to Home Screen/)).toBeInTheDocument()
  })

  it('shows nothing once installed', () => {
    const { container } = render(<InstallSection env={env({ userAgent: IPHONE, platform: 'iPhone', standalone: true })} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows an Install button only when the browser has offered one', () => {
    const { container, rerender } = render(<InstallSection env={env()} />)
    expect(container).toBeEmptyDOMElement()
    useInstallStore.setState({ event: { prompt: () => Promise.resolve(), userChoice: Promise.resolve({ outcome: 'accepted' }) } as never })
    rerender(<InstallSection env={env({ platform: 'Linux armv8l' })} />)
    expect(screen.getByRole('button', { name: 'Install app' })).toBeInTheDocument()
  })

  it('shows nothing outside a secure context', () => {
    const { container } = render(<InstallSection env={env({ isSecureContext: false, userAgent: IPHONE, platform: 'iPhone' })} />)
    expect(container).toBeEmptyDOMElement()
  })
})
