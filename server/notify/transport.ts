import { sendNotification } from 'web-push'
import { checkEndpoint } from './endpoint.ts'
import type { PushPayload } from './payload.ts'

/** A browser's subscription, as the server stores it. */
export interface PushTarget {
  endpoint: string
  p256dh: string
  auth: string
}

export interface SendOptions {
  /** Seconds the push service may hold the message while the device is offline. */
  ttl: number
  urgency: 'very-low' | 'low' | 'normal' | 'high'
  /** Replaces a queued message with the same topic at the push service. */
  topic: string
}

/**
 * How a send ended, as far as the push service says. `accepted` is not "shown" or "read":
 * a device that is off, or has notifications blocked, still counts as accepted.
 */
export type SendResult =
  | { outcome: 'accepted'; status: number }
  | { outcome: 'gone'; status: number } // the subscription no longer exists (404, 410)
  | { outcome: 'retry'; status: number; retryAfter?: number } // try again later (429, 5xx, timeouts, network)
  | { outcome: 'failed'; status: number } // do not retry (bad request, rejected keys)

export interface PushTransport {
  send(target: PushTarget, payload: PushPayload, options: SendOptions): Promise<SendResult>
}

export interface Vapid {
  subject: string
  publicKey: string
  privateKey: string
}

const MAX_RETRY_AFTER = 3600

export function classifyStatus(status: number, retryAfterHeader?: string | null): SendResult {
  if (status >= 200 && status < 300) return { outcome: 'accepted', status }
  if (status === 404 || status === 410) return { outcome: 'gone', status }
  if (status === 429 || status >= 500 || status === 408 || status === 0) {
    const seconds = retryAfterHeader && /^\d+$/.test(retryAfterHeader) ? Math.min(Number(retryAfterHeader), MAX_RETRY_AFTER) : undefined
    return { outcome: 'retry', status, ...(seconds ? { retryAfter: seconds } : {}) }
  }
  return { outcome: 'failed', status }
}

/** Standards-based Web Push with the web-push library. Never follows redirects, and times out quickly. */
export function webPushTransport(vapid: Vapid, timeoutMs = 8000, send: typeof sendNotification = sendNotification): PushTransport {
  return {
    async send(target, payload, options) {
      // Checked again at the moment of sending, so an address that got into the database some other way is never contacted.
      if (!checkEndpoint(target.endpoint)) return { outcome: 'gone', status: 0 }
      try {
        const res = await send({ endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } }, JSON.stringify(payload), {
          vapidDetails: vapid,
          TTL: options.ttl,
          urgency: options.urgency,
          topic: options.topic,
          timeout: timeoutMs,
        })
        return classifyStatus(res.statusCode)
      } catch (err) {
        const e = err as { statusCode?: number; headers?: Record<string, string> }
        // A status means the push service answered. No status means the network failed or timed out.
        return classifyStatus(e.statusCode ?? 0, e.headers?.['retry-after'])
      }
    },
  }
}
