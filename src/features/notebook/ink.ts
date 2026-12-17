import { useEffect, useState } from 'react'
import { putAsset } from '@/docs/assets'
import { ownerKey, type Db, type DocKind } from '@/docs/db'
import { createDoc } from '@/docs/registry'
import { tidy } from '@/docs/tidy'
import { currentOwner, useDocsStore } from '@/docs/useDocsStore'
import { uid } from '@/docs/pages'
import { openDocument } from '@/lib/route'
import { TRASH_DAYS } from '@/store/actions'
import { useAuthStore } from '@/store/useAuthStore'
import { useScheduleStore } from '@/store/useScheduleStore'
import type { Note } from '@/types'
import { around, words } from './model'

/** Keeps this person's handwritten notebooks open and current while the Notebook is on screen. */
export function useInk() {
  const account = useAuthStore((s) => s.account?.id)
  const guest = useAuthStore((s) => s.guest)
  const state = useDocsStore()
  const { open, refresh, db, owner } = state

  useEffect(() => {
    const owner = currentOwner()
    if (owner) void open(owner).then(refresh)
    const update = () => void refresh()
    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('hub-notebooks')
    if (channel) channel.onmessage = update
    window.addEventListener('focus', update)
    return () => {
      channel?.close()
      window.removeEventListener('focus', update)
    }
  }, [account, guest, open, refresh])

  // Once things are quiet: what has been in Trash long enough goes, then pictures nothing uses any more.
  useEffect(() => {
    if (!db || !owner) return
    const timer = window.setTimeout(() => {
      void tidy(db, owner, TRASH_DAYS)
        .then((gone) => (gone ? refresh() : undefined))
        .catch(() => {})
    }, 60_000)
    return () => window.clearTimeout(timer)
  }, [db, owner, refresh])

  const retry = () => {
    const who = currentOwner()
    if (who) void open(who).then(refresh)
  }
  // After a change of person the last one's notebooks are still in memory until the effect above has run.
  const here = account ? ownerKey({ kind: 'account', id: account }) : guest ? 'guest' : null
  // `owner` is who is here now, so a note's undo history is never looked up under the last person's name.
  return { ...state, ...(owner !== null && owner !== here ? NOBODYS : undefined), owner: here, retry }
}
const NOBODYS = { status: 'opening' as const, db: null, docs: [], archived: [], trash: [], folders: [] }

/** Notebooks whose typed text or PDF text has every word, with the place it was found. Handwriting itself cannot be searched. */
export function useInkMatches(db: Db | null, query: string): Map<string, string> {
  const [found, setFound] = useState<{ query: string; docs: Map<string, string> }>({ query: '', docs: new Map() })
  useEffect(() => {
    const terms = words(query)
    if (!db || !terms.length) return
    let live = true
    const timer = window.setTimeout(() => {
      void (async () => {
        const docs = new Map<string, string>()
        let row = await db.transaction('pages').store.openCursor()
        while (row && live) {
          const p = row.value.data
          const text = [p.background?.text ?? '', ...(p.objects ?? []).map((o) => (o.kind === 'text' ? o.text : o.alt))].join('\n')
          const lower = text.toLowerCase()
          if (!docs.has(row.value.docId) && terms.every((t) => lower.includes(t))) {
            const line = text.split('\n').find((l) => l.toLowerCase().includes(terms[0]!)) ?? ''
            docs.set(row.value.docId, around(line.trim(), terms[0]!))
          }
          row = await row.continue()
        }
        if (live) setFound({ query, docs })
      })().catch(() => {})
    }, 180)
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [db, query])
  return found.query === query ? found.docs : EMPTY
}
const EMPTY = new Map<string, string>()

async function ready(): Promise<Db> {
  const owner = currentOwner()
  if (owner) await useDocsStore.getState().open(owner)
  const { db } = useDocsStore.getState()
  if (!db) throw new Error('Handwritten notebooks cannot be opened on this device.')
  return db
}

/** Where a new notebook goes: a course, one of the student's own folders, or neither. */
export interface Place {
  subjectId?: string | null
  folderId?: string | null
}

export async function newInk(place: Place, kind: DocKind = 'notebook'): Promise<void> {
  const doc = await createDoc(await ready(), { ...place, kind })
  await useDocsStore.getState().refresh()
  openDocument(doc.id)
}

export async function importPdf(file: File, place: Place): Promise<void> {
  const db = await ready()
  const { readPdf } = await import('@/docs/pdf')
  const pdf = await readPdf(file)
  const asset = await putAsset(db, pdf.bytes, 'application/pdf')
  const pages = pdf.pages.map((bg) => ({ id: uid(), template: 'blank' as const, strokes: [], rev: 0, background: { asset, ...bg } }))
  const doc = await createDoc(db, { title: file.name.replace(/\.pdf$/i, ''), ...place }, Date.now(), pages)
  await useDocsStore.getState().refresh()
  openDocument(doc.id)
}

/** Adds a notebook from a backup file. Returns its title. */
export async function restoreBackup(file: File): Promise<string> {
  const db = await ready()
  const { importChdoc } = await import('@/docs/chdoc')
  const doc = await importChdoc(db, file)
  await useDocsStore.getState().refresh()
  return doc.title
}

export async function saveBackup(id: string, title: string): Promise<void> {
  const db = await ready()
  const [{ exportChdoc }, { downloadBlob, fileNameFor }] = await Promise.all([import('@/docs/chdoc'), import('@/docs/download')])
  downloadBlob(await exportChdoc(db, id, __APP_VERSION__), fileNameFor(title, 'chdoc'))
}

const LINE = 50
const LINES = 32

/** A handwritten notebook with the note's words on its pages, to write around. The note stays as it is. */
export async function copyToInk(note: Note, title: string): Promise<void> {
  const db = await ready()
  const lines = note.body.split('\n').flatMap((l) => l.match(new RegExp(`.{1,${LINE}}`, 'gu')) ?? [''])
  const pages = []
  for (let i = 0; i < lines.length; i += LINES)
    pages.push({
      id: uid(),
      template: 'lined' as const,
      rev: 0,
      strokes: [],
      objects: [{ id: uid(), kind: 'text' as const, x: 60, y: 52, w: 704, size: 21, color: '#1f2937', text: lines.slice(i, i + LINES).join('\n') }],
    })
  const doc = await createDoc(db, { title, subjectId: note.courseId ?? null }, Date.now(), pages)
  await useDocsStore.getState().refresh()
  openDocument(doc.id)
}

/** The term a notebook's or note's course belongs to. Nothing for general ones, which show in every term. */
export const useTermOf = () => {
  const courses = useScheduleStore((s) => s.courses)
  return (courseId: string | undefined): string | undefined => {
    const course = courseId ? courses.find((c) => c.id === courseId) : undefined
    return course ? (course.termId ?? 'first') : undefined
  }
}
