import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { EncodedPage } from './ink'

/**
 * Local document storage. One database per owner (`college-hub-docs-<accountId>`, or `-guest`), so the app
 * never mixes two people's documents. This is separation, not secrecy: anyone with this browser profile can
 * read it (see docs/v2/adr-001). Nothing here talks to a server.
 */

export type DocKind = 'notebook' | 'whiteboard'

export interface DocMeta {
  id: string
  kind: DocKind
  title: string
  /** A key into the cover palette, not a colour, so themes can restyle it. */
  cover: string
  /** Ordered page ids. The authority for page order: a page never drawn on has no row in `pages`. */
  pageOrder: string[]
  /** Last page the student was on. */
  current: number
  subjectId: string | null
  /** The student's own folder it is in. One that no longer exists counts as none. */
  folderId?: string | null
  /** Ids of bookmarked pages. Absent on notebooks from before bookmarks were kept here. */
  bookmarks?: string[]
  /** When it went to Trash. Absent or null means it is not there. */
  deletedAt?: number | null
  favourite: boolean
  archivedAt: number | null
  createdAt: number
  updatedAt: number
  lastOpenedAt: number
  schema: 1
}

export interface PageRow {
  docId: string
  pageId: string
  data: EncodedPage
  updatedAt: number
}

export interface OutboxRow {
  opId: string
  docId: string
  pageId: string
  rev: number
  createdAt: number
}

export interface AssetRow {
  /** Lowercase hex SHA-256 of `bytes`. */
  hash: string
  mime: string
  bytes: ArrayBuffer
  size: number
  createdAt: number
}

/** A folder the student made. Courses are folders by themselves and are not stored here. */
export interface FolderRow {
  id: string
  name: string
  color: string
  createdAt: number
}

export interface DocsDb extends DBSchema {
  docs: { key: string; value: DocMeta; indexes: { 'by-updated': number } }
  pages: { key: [string, string]; value: PageRow; indexes: { 'by-doc': string } }
  outbox: { key: string; value: OutboxRow; indexes: { 'by-doc': string } }
  assets: { key: string; value: AssetRow }
  folders: { key: string; value: FolderRow }
}

export type Db = IDBPDatabase<DocsDb>

export type Owner = { kind: 'guest' } | { kind: 'account'; id: string }

export const ownerKey = (o: Owner): string => (o.kind === 'guest' ? 'guest' : `u-${o.id}`)
export const dbName = (o: Owner): string => `college-hub-docs-${ownerKey(o)}`

/** Version 1: documents, pages, outbox. Version 2 adds the content-addressed picture store, version 3 the folders. */
export const DB_VERSION = 3

export function openDocsDb(owner: Owner): Promise<Db> {
  return openDB<DocsDb>(dbName(owner), DB_VERSION, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        const docs = db.createObjectStore('docs', { keyPath: 'id' })
        docs.createIndex('by-updated', 'updatedAt')
        db.createObjectStore('pages', { keyPath: ['docId', 'pageId'] }).createIndex('by-doc', 'docId')
        db.createObjectStore('outbox', { keyPath: 'opId' }).createIndex('by-doc', 'docId')
      }
      if (oldVersion < 2) db.createObjectStore('assets', { keyPath: 'hash' })
      if (oldVersion < 3) db.createObjectStore('folders', { keyPath: 'id' })
    },
  })
}
