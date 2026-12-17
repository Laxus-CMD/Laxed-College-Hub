import { create } from 'zustand'
import { useAuthStore } from '@/store/useAuthStore'
import { openDocsDb, ownerKey, type Db, type DocMeta, type FolderRow, type Owner } from './db'
import * as registry from './registry'

/**
 * The document lane. Its status is separate from `useSyncStore`, which belongs to the account's academic data:
 * a notebook failing to open must never show on, or block, the schedule, tasks, grades or notifications.
 */

export type DocsStatus = 'idle' | 'opening' | 'ready' | 'failed'

interface DocsState {
  status: DocsStatus
  owner: string | null
  db: Db | null
  docs: DocMeta[]
  archived: DocMeta[]
  trash: DocMeta[]
  folders: FolderRow[]
  error: string | null
  /** Opens (or switches to) the owner's database. Safe to call repeatedly with the same owner. */
  open: (owner: Owner) => Promise<void>
  refresh: () => Promise<void>
  close: () => void
}

let attempt = 0

export const useDocsStore = create<DocsState>()((set, get) => ({
  status: 'idle',
  owner: null,
  db: null,
  docs: [],
  archived: [],
  trash: [],
  folders: [],
  error: null,

  async open(owner) {
    const key = ownerKey(owner)
    const cur = get()
    if (cur.owner === key && (cur.status === 'ready' || cur.status === 'opening')) return
    const mine = ++attempt
    // Switching owner: drop the old connection and every document in memory first, so nothing of one owner shows for another.
    cur.db?.close()
    set({ status: 'opening', owner: key, db: null, docs: [], archived: [], trash: [], folders: [], error: null })
    try {
      if (typeof indexedDB === 'undefined') throw new Error('This browser cannot store documents on this device.')
      const db = await openDocsDb(owner)
      if (mine !== attempt) {
        db.close()
        return
      }
      // Another tab upgrading or deleting this database needs us to let go.
      db.addEventListener('versionchange', () => {
        db.close()
        if (get().db === db) set({ status: 'idle', owner: null, db: null, docs: [], archived: [], trash: [], folders: [] })
      })
      set({ db, status: 'ready' })
      await get().refresh()
    } catch (err) {
      if (mine !== attempt) return
      set({ status: 'failed', error: err instanceof Error ? err.message : 'Could not open your documents.' })
    }
  },

  async refresh() {
    const { db, owner } = get()
    if (!db) return
    try {
      const [docs, archived, trash, folders] = await Promise.all([registry.listDocs(db), registry.listDocs(db, { archived: true }), registry.listDocs(db, { trashed: true }), registry.listFolders(db)])
      // Ignore an answer that arrives after the owner changed.
      if (get().db === db && get().owner === owner) set({ docs, archived, trash, folders })
    } catch (err) {
      if (get().db === db) set({ status: 'failed', error: err instanceof Error ? err.message : 'Could not read your documents.' })
    }
  },

  close() {
    attempt++
    get().db?.close()
    set({ status: 'idle', owner: null, db: null, docs: [], archived: [], trash: [], folders: [], error: null })
  },
}))

/** Who owns documents right now: the signed-in account, or the guest. Null before anyone has chosen. */
export function currentOwner(): Owner | null {
  const { account, guest } = useAuthStore.getState()
  if (account) return { kind: 'account', id: account.id }
  return guest ? { kind: 'guest' } : null
}
