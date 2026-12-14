// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { isAllowedEndpoint } from './endpoint.ts'

describe('push endpoints', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/QWERTY',
    'https://wns2-par02p.notify.windows.com/w/?token=abc',
  ])('accepts %s', (e) => expect(isAllowedEndpoint(e)).toBe(true))

  it.each([
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://evil.example/fcm.googleapis.com',
    'https://fcm.googleapis.com.evil.example/x',
    'https://evilfcm.googleapis.com/x',
    'https://push.apple.com/x',
    'https://user:pw@fcm.googleapis.com/x',
    'https://fcm.googleapis.com:8443/x',
    'https://127.0.0.1/x',
    'https://169.254.169.254/latest/meta-data',
    'https://[::1]/x',
    'https://localhost/x',
    'https://fcm.googleapis.com./x',
    'ftp://fcm.googleapis.com/x',
    'not a url',
    '',
    `https://fcm.googleapis.com/${'a'.repeat(2100)}`,
    5,
    null,
  ])('refuses %s', (e) => expect(isAllowedEndpoint(e)).toBe(false))
})
