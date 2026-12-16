import {encodePage,type Page} from './ink'
import type { Db, DocKind, DocMeta, FolderRow } from './db'

/** The document library: metadata only. Page payloads live in `pages` and are loaded one at a time. */

export const COVERS = ['indigo', 'teal', 'amber', 'rose', 'slate', 'green'] as const
export type Cover = (typeof COVERS)[number]

const uid = (): string =>
  (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`)

export const TITLE_MAX = 120

/** Trims, collapses blank titles to a default, and caps the length. */
export function cleanTitle(raw: string, fallback = 'Untitled notebook'): string {
  const t = raw.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX)
  return t || fallback
}

export interface CreateInput {
  title?: string
  kind?: DocKind
  cover?: Cover
  subjectId?: string | null
  folderId?: string | null
}

export async function createDoc(db: Db, input: CreateInput = {}, now = Date.now(),pages:Page[]=[]): Promise<DocMeta> {
  const firstPage = uid()
  const doc: DocMeta = {
    id: uid(),
    kind: input.kind ?? 'notebook',
    title: cleanTitle(input.title ?? '', input.kind === 'whiteboard' ? 'Untitled whiteboard' : undefined),
    cover: input.cover ?? COVERS[Math.floor(now / 1000) % COVERS.length]!,
    pageOrder: pages.length?pages.map(p=>p.id):[firstPage],
    current: 0,
    subjectId: input.subjectId ?? null,
    ...(input.folderId ? { folderId: input.folderId } : {}),
    favourite: false,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: now,
    schema: 1,
  }
  const tx=db.transaction(['docs','pages','outbox'],'readwrite')
  await tx.objectStore('docs').add(doc)
  for(const p of pages){
    await tx.objectStore('pages').add({docId:doc.id,pageId:p.id,data:encodePage(p),updatedAt:now})
    await tx.objectStore('outbox').add({opId:uid(),docId:doc.id,pageId:p.id,rev:p.rev,createdAt:now})
  }
  await tx.done
  return doc
}

export const getDoc = (db: Db, id: string): Promise<DocMeta | undefined> => db.get('docs', id)

export type Sort = 'recent' | 'title' | 'created'

export interface ListOptions {
  archived?: boolean
  /** Only what is in Trash. Trash is never part of the other lists. */
  trashed?: boolean
  query?: string
  sort?: Sort
}

/** Favourites first, then the chosen order. Archived documents are listed only when asked for. */
export async function listDocs(db: Db, { archived = false, trashed = false, query = '', sort = 'recent' }: ListOptions = {}): Promise<DocMeta[]> {
  const q = query.trim().toLowerCase()
  const all = await db.getAll('docs')
  const rows = all.filter((d) => (trashed ? !!d.deletedAt : !d.deletedAt && (d.archivedAt !== null) === archived) && (!q || d.title.toLowerCase().includes(q)))
  const order: Record<Sort, (a: DocMeta, b: DocMeta) => number> = {
    recent: (a, b) => b.lastOpenedAt - a.lastOpenedAt || b.updatedAt - a.updatedAt,
    title: (a, b) => a.title.localeCompare(b.title),
    created: (a, b) => b.createdAt - a.createdAt,
  }
  return rows.sort((a, b) => Number(b.favourite) - Number(a.favourite) || order[sort](a, b))
}

type Patch = Partial<Pick<DocMeta, 'title' | 'cover' | 'subjectId' | 'folderId' | 'favourite' | 'archivedAt' | 'deletedAt' | 'bookmarks' | 'lastOpenedAt'>>

/** Read, change and write in one transaction, so two tabs renaming at once cannot lose a field. */
async function patch(db: Db, id: string, change: Patch, touch: boolean, now: number): Promise<DocMeta | undefined> {
  const tx = db.transaction('docs', 'readwrite')
  const cur = await tx.store.get(id)
  if (!cur) {
    await tx.done
    return undefined
  }
  const next: DocMeta = { ...cur, ...change, ...(touch ? { updatedAt: now } : {}) }
  await tx.store.put(next)
  await tx.done
  return next
}

export const updateDetails=(db:Db,id:string,title:string,cover:Cover,subjectId:string|null)=>patch(db,id,{title:cleanTitle(title),cover,subjectId},true,Date.now())
export const renameDoc = (db: Db, id: string, title: string, now = Date.now()) =>
  patch(db, id, { title: cleanTitle(title) }, true, now)
export const setCover = (db: Db, id: string, cover: Cover, now = Date.now()) => patch(db, id, { cover }, true, now)
export const setFavourite = (db: Db, id: string, favourite: boolean, now = Date.now()) =>
  patch(db, id, { favourite }, false, now)
export const archiveDoc = (db: Db, id: string, archived: boolean, now = Date.now()) =>
  patch(db, id, { archivedAt: archived ? now : null }, false, now)
/** Into Trash, or back out of it. Nothing is erased. */
export const trashDoc = (db: Db, id: string, trashed: boolean, now = Date.now()) =>
  patch(db, id, { deletedAt: trashed ? now : null }, false, now)
export const setBookmarks = (db: Db, id: string, bookmarks: string[], now = Date.now()) => patch(db, id, { bookmarks }, false, now)
export const setSubject = (db: Db, id: string, subjectId: string | null, now = Date.now()) => patch(db, id, { subjectId, folderId: null }, true, now)
/** Into a course, one of the student's own folders, or neither. It is in one place at a time. */
export const fileDoc = (db: Db, id: string, to: { subjectId?: string | null; folderId?: string | null }, now = Date.now()) =>
  patch(db, id, { subjectId: to.subjectId ?? null, folderId: to.folderId ?? null }, false, now)

export const FOLDER_NAME_MAX = 60
export const listFolders = async (db: Db): Promise<FolderRow[]> => (await db.getAll('folders')).sort((a, b) => a.createdAt - b.createdAt)

/** Makes a folder, or changes the one with this id. */
export async function saveFolder(db: Db, folder: { id?: string; name: string; color: string; createdAt?: number }, now = Date.now()): Promise<FolderRow> {
  const row: FolderRow = {
    id: folder.id ?? uid(),
    name: folder.name.replace(/\s+/g, ' ').trim().slice(0, FOLDER_NAME_MAX) || 'New folder',
    color: folder.color,
    createdAt: folder.createdAt ?? now,
  }
  await db.put('folders', row)
  return row
}
/** Only the folder goes. What was in it keeps its id, so it shows under General, and is back in place if the folder is. */
export const deleteFolder = (db: Db, id: string): Promise<void> => db.delete('folders', id)
export const markOpened = (db: Db, id: string, now = Date.now()) => patch(db, id, { lastOpenedAt: now }, false, now)

/**
 * Deletes a notebook from Trash, if it is still there now: another tab may have put it back. With `before`,
 * only when it was neither trashed nor written in since then. Says whether it went.
 */
export const purgeDoc = (db: Db, id: string, before = Infinity): Promise<boolean> => remove(db, id, (d) => !!d.deletedAt && Math.max(d.deletedAt, d.updatedAt) < before)

export const deleteDoc = async (db: Db, id: string): Promise<void> => void (await remove(db, id, () => true))

/** Removes the document, its pages and its queued writes in one transaction. All or nothing. */
async function remove(db: Db, id: string, when: (doc: DocMeta) => boolean): Promise<boolean> {
  const tx = db.transaction(['docs', 'pages', 'outbox'], 'readwrite')
  const doc = await tx.objectStore('docs').get(id)
  if (!doc || !when(doc)) {
    await tx.done
    return false
  }
  await tx.objectStore('docs').delete(id)
  for (const store of ['pages', 'outbox'] as const) {
    let cur = await tx.objectStore(store).index('by-doc').openCursor(id)
    while (cur) {
      await cur.delete()
      cur = await cur.continue()
    }
  }
  await tx.done
  return true
}
