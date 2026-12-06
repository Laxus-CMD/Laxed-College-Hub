// web-push ships no types. Only what the server uses.
declare module 'web-push' {
  export interface PushSubscriptionLike {
    endpoint: string
    keys: { p256dh: string; auth: string }
  }
  export interface SendOptions {
    vapidDetails: { subject: string; publicKey: string; privateKey: string }
    TTL?: number
    urgency?: 'very-low' | 'low' | 'normal' | 'high'
    topic?: string
    timeout?: number
  }
  export function sendNotification(
    subscription: PushSubscriptionLike,
    payload: string,
    options: SendOptions,
  ): Promise<{ statusCode: number; body: string; headers: Record<string, string> }>
  export function generateVAPIDKeys(): { publicKey: string; privateKey: string }
}
