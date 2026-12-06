// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { ADMIN, signedIn, STUDENT, startRig, type Rig } from './testkit.ts'

let rig: Rig
let studentId: string
let adminId: string
beforeAll(async () => {
  rig = await startRig()
  const id = async (email: string) => (await rig.db.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [email])).rows[0]!.id
  studentId = await id(STUDENT.email)
  adminId = await id(ADMIN.email)
})
afterAll(() => rig.close())
beforeEach(() => rig.db.query('DELETE FROM notifications'))

const add = async (userId: string, title: string, minutesAgo: number) =>
  (await rig.db.query<{ id: string }>(
    "INSERT INTO notifications (user_id, category, title, body, route, created_at) VALUES ($1, 'class', $2, 'b', 'schedule', now() - make_interval(mins => $3)) RETURNING id",
    [userId, title, minutesAgo],
  )).rows[0]!.id

describe('the inbox', () => {
  it('lists only the account’s own, newest first, with the unread count', async () => {
    await add(studentId, 'old', 30)
    await add(studentId, 'new', 1)
    await add(adminId, 'not yours', 5)
    const c = await signedIn(rig.base, STUDENT)
    const res = await c.call('GET', '/notifications/inbox')
    expect(res.json.items.map((i: { title: string }) => i.title)).toEqual(['new', 'old'])
    expect(res.json).toMatchObject({ unread: 2, more: false })
  })

  it('pages with the time of the last item', async () => {
    for (let i = 0; i < 35; i++) await add(studentId, `n${i}`, i + 1)
    const c = await signedIn(rig.base, STUDENT)
    const first = await c.call('GET', '/notifications/inbox')
    expect(first.json.items).toHaveLength(30)
    expect(first.json.more).toBe(true)
    const last = first.json.items.at(-1)
    const next = await c.call('GET', `/notifications/inbox?before=${encodeURIComponent(last.createdAt)}&beforeId=${last.id}`)
    expect(next.json.items).toHaveLength(5)
    expect(next.json.more).toBe(false)
    expect((await c.call('GET', '/notifications/inbox?before=yesterday')).status).toBe(400)
    expect((await c.call('GET', `/notifications/inbox?before=${encodeURIComponent(last.createdAt)}`)).status).toBe(400)
  })

  it('does not lose rows that share a time at a page edge', async () => {
    await rig.db.query("INSERT INTO notifications (user_id, category, title, body, route, created_at) SELECT $1, 'class', 't' || g, 'b', 'schedule', '2026-12-07T01:00:00Z' FROM generate_series(1, 45) g", [studentId])
    const c = await signedIn(rig.base, STUDENT)
    const seen = new Set<string>()
    let cursor = ''
    for (let i = 0; i < 5; i++) {
      const page = await c.call('GET', `/notifications/inbox${cursor}`)
      for (const item of page.json.items) seen.add(item.id)
      if (!page.json.more) break
      const last = page.json.items.at(-1)
      cursor = `?before=${encodeURIComponent(last.createdAt)}&beforeId=${last.id}`
    }
    expect(seen.size).toBe(45)
  })

  it('marks read, all or some, and never another account’s', async () => {
    const mine = await add(studentId, 'a', 3)
    await add(studentId, 'b', 2)
    const theirs = await add(adminId, 'c', 1)
    const c = await signedIn(rig.base, STUDENT)
    await c.call('POST', '/notifications/inbox/read', { ids: [theirs] })
    const stillUnread = await rig.db.query('SELECT 1 FROM notifications WHERE id = $1 AND read_at IS NULL', [theirs])
    expect(stillUnread.rows).toHaveLength(1)
    await c.call('POST', '/notifications/inbox/read', { ids: [mine] })
    expect((await c.call('GET', '/notifications/inbox')).json.unread).toBe(1)
    await c.call('POST', '/notifications/inbox/read', { all: true })
    expect((await c.call('GET', '/notifications/inbox')).json.unread).toBe(0)
    expect((await rig.db.query('SELECT 1 FROM notifications WHERE user_id = $1 AND read_at IS NULL', [adminId])).rows).toHaveLength(1)
  })

  it('dismissing hides an item and counts it as read; another account’s cannot be dismissed', async () => {
    const mine = await add(studentId, 'a', 3)
    const theirs = await add(adminId, 'c', 1)
    const c = await signedIn(rig.base, STUDENT)
    await c.call('POST', '/notifications/inbox/dismiss', { ids: [mine, theirs] })
    const res = await c.call('GET', '/notifications/inbox')
    expect(res.json).toMatchObject({ items: [], unread: 0 })
    expect((await rig.db.query('SELECT 1 FROM notifications WHERE id = $1 AND dismissed_at IS NULL', [theirs])).rows).toHaveLength(1)
  })

  it('refuses a body that names both or neither, and needs a sign-in', async () => {
    const c = await signedIn(rig.base, STUDENT)
    expect((await c.call('POST', '/notifications/inbox/read', {})).status).toBe(400)
    expect((await c.call('POST', '/notifications/inbox/read', { all: true, ids: ['00000000-0000-4000-8000-000000000000'] })).status).toBe(400)
    expect((await c.call('POST', '/notifications/inbox/read', { ids: ['nope'] })).status).toBe(400)
    const anon = await fetch(`${rig.base}/notifications/inbox`)
    expect(anon.status).toBe(401)
  })
})
