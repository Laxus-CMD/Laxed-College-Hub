// @vitest-environment node
import { generateVAPIDKeys } from 'web-push'
import { describe, expect, it, vi } from 'vitest'
import { buildPayload, accountTag } from './payload.ts'
import { classifyStatus, webPushTransport } from './transport.ts'

describe('push results', () => {
  it('classifies what the push service says', () => {
    expect(classifyStatus(201)).toEqual({ outcome: 'accepted', status: 201 })
    expect(classifyStatus(404).outcome).toBe('gone')
    expect(classifyStatus(410).outcome).toBe('gone')
    expect(classifyStatus(429, '30')).toEqual({ outcome: 'retry', status: 429, retryAfter: 30 })
    expect(classifyStatus(429, '999999')).toMatchObject({ retryAfter: 3600 })
    expect(classifyStatus(429, 'Wed, 21 Oct')).toEqual({ outcome: 'retry', status: 429 })
    expect(classifyStatus(503).outcome).toBe('retry')
    expect(classifyStatus(0).outcome).toBe('retry')
    expect(classifyStatus(400).outcome).toBe('failed')
    expect(classifyStatus(401).outcome).toBe('failed')
    expect(classifyStatus(403).outcome).toBe('failed')
  })
})

describe('payload', () => {
  it('is short, tagged for its account, and clipped', () => {
    const p = buildPayload({ userId: 'u1', dedupeKey: 'k', category: 'class', title: 'x'.repeat(200), body: 'y'.repeat(500), route: 'schedule', expiresAt: new Date(5000) })
    expect(p.title.length).toBeLessThanOrEqual(80)
    expect(p.body.length).toBeLessThanOrEqual(160)
    expect(p.t).toBe(accountTag('u1'))
    expect(p.t).not.toBe(accountTag('u2'))
    expect(p.exp).toBe(5)
    expect(JSON.stringify(p)).not.toContain('u1')
  })
})

describe('web push transport', () => {
  const keys = generateVAPIDKeys()
  const vapid = { subject: 'mailto:ops@example.test', publicKey: keys.publicKey, privateKey: keys.privateKey }
  const payload = buildPayload({ userId: 'u', dedupeKey: 'k', category: 'class', title: 't', body: 'b', route: 'schedule', expiresAt: new Date() })
  const opts = { ttl: 60, urgency: 'normal' as const, topic: 'abc' }

  it('never contacts an address outside the push services', async () => {
    const spy = vi.fn()
    const r = await webPushTransport(vapid, 8000, spy as never).send({ endpoint: 'https://169.254.169.254/x', p256dh: 'a', auth: 'b' }, payload, opts)
    expect(r.outcome).toBe('gone')
    expect(spy).not.toHaveBeenCalled()
  })

  it('reports a network failure as retryable and a push service status as itself', async () => {
    const spy = vi.fn()
    const t = webPushTransport(vapid, 8000, spy as never)
    const target = { endpoint: 'https://fcm.googleapis.com/fcm/send/x', p256dh: 'a', auth: 'b' }
    spy.mockRejectedValueOnce(new Error('socket hang up'))
    expect((await t.send(target, payload, opts)).outcome).toBe('retry')
    spy.mockRejectedValueOnce(Object.assign(new Error('gone'), { statusCode: 410, headers: {} }))
    expect((await t.send(target, payload, opts)).outcome).toBe('gone')
    spy.mockResolvedValueOnce({ statusCode: 201, body: '', headers: {} })
    expect((await t.send(target, payload, opts)).outcome).toBe('accepted')
  })
})
