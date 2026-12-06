/**
 * Which addresses a push subscription may point at. The server sends a request to whatever address is
 * stored, so only the push services browsers really use are accepted. That also rules out private
 * networks, IP addresses and the cloud metadata address, whatever the DNS says.
 */
const PUSH_HOSTS = [
  'fcm.googleapis.com', // Chrome, Edge, Samsung Internet and other Chromium browsers
  'updates.push.services.mozilla.com', // Firefox
  'push.services.mozilla.com',
] as const
const PUSH_SUFFIXES = ['.push.apple.com', '.notify.windows.com'] as const // Safari, iOS and iPadOS; Edge on Windows

export const MAX_ENDPOINT_LENGTH = 2048

/** The endpoint as a URL, or null when it is not an allowed push service address. */
export function checkEndpoint(endpoint: unknown): URL | null {
  if (typeof endpoint !== 'string' || endpoint.length === 0 || endpoint.length > MAX_ENDPOINT_LENGTH) return null
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) return null
  if (url.port && url.port !== '443') return null
  const host = url.hostname.toLowerCase()
  if (host.endsWith('.') || /^[\d.]+$/.test(host) || host.includes(':') || host.includes('[')) return null
  const ok = (PUSH_HOSTS as readonly string[]).includes(host) || PUSH_SUFFIXES.some((s) => host.endsWith(s) && host.length > s.length)
  return ok ? url : null
}

export const isAllowedEndpoint = (endpoint: unknown) => checkEndpoint(endpoint) !== null
