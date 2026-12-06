import type { Config } from '../config.ts'

/** What this running copy of the server may do about notifications. Off unless everything needed is set. */
export interface NotifyEnv {
  /** Settings, inbox and device registration work. */
  enabled: boolean
  /** Pushes may actually be sent and the dispatcher may run. */
  canSend: boolean
  vapid: { subject: string; publicKey: string; privateKey: string } | null
  /** Lower-cased emails of the pilot group, or null when everyone may use notifications. */
  pilot: Set<string> | null
  /** Why sending is off, for the operator. Never contains a secret. */
  reason: string | null
}

export function notifyEnv(config: Config): NotifyEnv {
  const vapid =
    config.VAPID_PUBLIC_KEY && config.VAPID_PRIVATE_KEY && config.VAPID_SUBJECT && /^(mailto:|https:\/\/)/.test(config.VAPID_SUBJECT)
      ? { subject: config.VAPID_SUBJECT, publicKey: config.VAPID_PUBLIC_KEY, privateKey: config.VAPID_PRIVATE_KEY }
      : null
  // Production only. A preview or a local run may share the production database, so it must not send
  // unless it was set up with its own database and its own keys.
  const placeOk = config.VERCEL_ENV === undefined ? config.NOTIFY_ALLOW_NON_PRODUCTION || config.NODE_ENV === 'test' : config.VERCEL_ENV === 'production' || config.NOTIFY_ALLOW_NON_PRODUCTION
  let reason: string | null = null
  if (!config.NOTIFICATIONS_ENABLED) reason = 'NOTIFICATIONS_ENABLED is off'
  else if (!vapid) reason = 'VAPID keys or subject are not set'
  else if (!placeOk) reason = 'not a production deployment'
  else if (!config.PUSH_DISPATCH_ENABLED) reason = 'PUSH_DISPATCH_ENABLED is off'
  const list = (config.NOTIFY_PILOT_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)
  const pilot = list.length > 0 ? new Set(list) : null
  return { pilot, enabled: config.NOTIFICATIONS_ENABLED && placeOk, canSend: reason === null, vapid, reason }
}
