import { gcAssets } from './assets'
import type { Db } from './db'
import { listDocs, purgeDoc } from './registry'
import { openNotebooks } from './useWriterLock'

const DAY = 86_400_000

/**
 * Housekeeping, once things are quiet: notebooks that have been in Trash, and not written in, for `days` go for
 * good, then pictures nothing uses. Whatever is open in any tab is left alone, and so is everything when this
 * browser cannot say what is open. Returns how many notebooks went.
 */
export async function tidy(db: Db, owner: string, days: number, now = Date.now()): Promise<number> {
  const open = await openNotebooks(owner)
  if (!open) return 0
  let gone = 0
  for (const d of await listDocs(db, { trashed: true })) if (!open.has(d.id) && (await purgeDoc(db, d.id, now - days * DAY))) gone++
  // Looked at again: a notebook may have been opened meanwhile.
  if ((await openNotebooks(owner))?.size === 0) await gcAssets(db, now - DAY)
  return gone
}
