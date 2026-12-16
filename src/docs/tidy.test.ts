import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getAsset, putAsset } from './assets'
import { openDocsDb, type Db } from './db'
import { createDoc, purgeDoc, renameDoc, trashDoc } from './registry'
import { tidy } from './tidy'

const DAY = 86_400_000
const NOW = 1_800_000_000_000
let db: Db
let held: { name: string }[] | null
beforeEach(async () => {
  db = await openDocsDb({ kind: 'user', id: `t${Math.random().toString(36).slice(2)}` } as never)
  held = []
  vi.stubGlobal('navigator', { get locks() { return held ? { query: async () => ({ held }) } : undefined } })
})
afterEach(() => {
  db.close()
  vi.unstubAllGlobals()
})
const trashed = async (ago: number) => {
  const doc = await createDoc(db, { title: 'x' }, NOW - 90 * DAY)
  await trashDoc(db, doc.id, true, NOW - ago * DAY)
  return doc.id
}
const there = async (id: string) => (await db.get('docs', id)) !== undefined

it('deletes a notebook only after its time in Trash, and never one that is open or was written in since', async () => {
  const [old, recent, open, written] = [await trashed(31), await trashed(29), await trashed(31), await trashed(31)]
  await renameDoc(db, written, 'still using this', NOW - DAY)
  held = [{ name: `chdoc:me:${open}` }]
  expect(await tidy(db, 'me', 30, NOW)).toBe(1)
  expect(await Promise.all([old, recent, open, written].map(there))).toEqual([false, true, true, true])
})

it('does not delete one that another tab has just put back', async () => {
  const id = await trashed(31)
  await trashDoc(db, id, false, NOW)
  expect(await purgeDoc(db, id)).toBe(false)
  expect(await there(id)).toBe(true)
})

it('keeps unused pictures while any notebook is open, and new ones for a day', async () => {
  const old = await putAsset(db, new Uint8Array([1]).buffer, 'image/png', NOW - 3 * DAY)
  const fresh = await putAsset(db, new Uint8Array([2]).buffer, 'image/png', NOW - 1000)
  held = [{ name: 'chdoc:me:other' }]
  await tidy(db, 'me', 30, NOW)
  expect(await getAsset(db, old)).toBeDefined()
  held = null
  await tidy(db, 'me', 30, NOW)
  expect(await getAsset(db, old)).toBeDefined()
  held = []
  await tidy(db, 'me', 30, NOW)
  expect(await getAsset(db, old)).toBeUndefined()
  expect(await getAsset(db, fresh)).toBeDefined()
})
