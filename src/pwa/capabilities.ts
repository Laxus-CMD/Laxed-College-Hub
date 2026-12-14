/** What this browser can do for installing and, later, notifications. Everything comes from feature checks; the
 * user agent is only a hint for which instructions to show. */
export type PwaEnv = {
  isSecureContext: boolean
  hasServiceWorker: boolean
  hasPushManager: boolean
  notificationPermission: 'granted' | 'denied' | 'default' | null // null: no Notification API
  standalone: boolean
  hasBadgeApi: boolean
  userAgent: string
  platform: string
  maxTouchPoints: number
}

export type Platform = 'ios' | 'android' | 'desktop'

/** How ready this device is for background notifications. */
export type PushReadiness =
  | 'unsupported' // this browser cannot do it
  | 'installation-required' // iPhone/iPad in a Safari tab: add to Home Screen first
  | 'denied' // the person said no; only device settings can undo that
  | 'ready' // can be asked, by a tap

export type Capabilities = PwaEnv & { family: Platform; pushReadiness: PushReadiness; installed: boolean }

export function platformFamily(env: Pick<PwaEnv, 'userAgent' | 'platform' | 'maxTouchPoints'>): Platform {
  if (/iPhone|iPad|iPod/.test(env.userAgent)) return 'ios'
  // iPadOS asks for the desktop site: it says Mac, but it has a touch screen.
  if (env.platform === 'MacIntel' && env.maxTouchPoints > 1) return 'ios'
  return /Android/.test(env.userAgent) ? 'android' : 'desktop'
}

export function describeCapabilities(env: PwaEnv): Capabilities {
  const family = platformFamily(env)
  const base = env.isSecureContext && env.hasServiceWorker
  let pushReadiness: PushReadiness
  if (env.hasPushManager && base && env.notificationPermission !== null) {
    pushReadiness = env.notificationPermission === 'denied' ? 'denied' : 'ready'
  } else if (family === 'ios' && !env.standalone && base) {
    // Safari tabs on iOS do not offer push; the installed Home Screen app does (iOS 16.4 and later).
    pushReadiness = 'installation-required'
  } else {
    pushReadiness = 'unsupported'
  }
  return { ...env, family, pushReadiness, installed: env.standalone }
}

/** Reads the real browser. Never asks for any permission. */
export function readEnv(): PwaEnv {
  const w = typeof window === 'undefined' ? undefined : window
  const nav = typeof navigator === 'undefined' ? undefined : navigator
  return {
    isSecureContext: !!w?.isSecureContext,
    hasServiceWorker: !!nav && 'serviceWorker' in nav,
    hasPushManager: !!w && 'PushManager' in w,
    notificationPermission: w && 'Notification' in w ? w.Notification.permission : null,
    standalone:
      !!w?.matchMedia?.('(display-mode: standalone)').matches || (nav as { standalone?: boolean } | undefined)?.standalone === true,
    hasBadgeApi: !!nav && 'setAppBadge' in nav,
    userAgent: nav?.userAgent ?? '',
    platform: nav?.platform ?? '',
    maxTouchPoints: nav?.maxTouchPoints ?? 0,
  }
}
