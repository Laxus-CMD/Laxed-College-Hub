import type { DocMeta, FolderRow } from '@/docs/db'
import type { Course } from '@/types'
import type { Place } from './ink'

/** A folder on the shelf: a course, one the student made, or General for what is in neither. */
export interface Folder {
  /** As it is in the address. */
  key: string
  kind: 'course' | 'own' | 'general'
  name: string
  color: string
  docs: DocMeta[]
  place: Place
  row?: FolderRow
}

export const GENERAL_COLOR = '#7c8798'
export const FOLDER_COLORS = [
  { value: '#6366f1', name: 'Indigo' },
  { value: '#3b82f6', name: 'Blue' },
  { value: '#14b8a6', name: 'Teal' },
  { value: '#22c55e', name: 'Green' },
  { value: '#f59e0b', name: 'Amber' },
  { value: '#f43f5e', name: 'Rose' },
  { value: '#a855f7', name: 'Purple' },
  { value: '#64748b', name: 'Slate' },
] as const

/** Pinned first, then the ones opened last. */
const order = (a: DocMeta, b: DocMeta) => Number(b.favourite) - Number(a.favourite) || b.lastOpenedAt - a.lastOpenedAt

/**
 * Every notebook is in exactly one folder. One whose folder or course is gone is in General, so nothing can be lost
 * from sight. `termOf` leaves out notebooks of courses in another term, as the list of notes does.
 */
export function foldersOf(docs: DocMeta[], courses: Course[], own: FolderRow[], termOf: (courseId: string | undefined) => string | undefined, term: string): Folder[] {
  const byCourse = new Map(courses.map((c): [string, Folder] => [c.id, { key: `c/${c.id}`, kind: 'course', name: c.code, color: c.color, docs: [], place: { subjectId: c.id } }]))
  const byFolder = new Map(own.map((f): [string, Folder] => [f.id, { key: `f/${f.id}`, kind: 'own', name: f.name, color: f.color, docs: [], place: { folderId: f.id }, row: f }]))
  const general: Folder = { key: 'general', kind: 'general', name: 'General', color: GENERAL_COLOR, docs: [], place: {} }
  for (const d of [...docs].sort(order)) {
    const mine = byFolder.get(d.folderId ?? '')
    if (mine) mine.docs.push(d)
    else {
      const t = termOf(d.subjectId ?? undefined)
      if (t !== undefined && t !== term) continue
      ;(byCourse.get(d.subjectId ?? '') ?? general).docs.push(d)
    }
  }
  return [...byCourse.values(), ...byFolder.values(), general]
}

export const editedAt = (f: Folder): number => f.docs.reduce((n, d) => Math.max(n, d.updatedAt), 0)

const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
/** "now", "5m", "2h", "3d", then the date. */
export function ago(at: number, now: number): string {
  const m = Math.floor((now - at) / 60_000)
  if (m < 1) return 'now'
  if (m < 60) return `${m}m`
  if (m < 1440) return `${Math.floor(m / 60)}h`
  return m < 10_080 ? `${Math.floor(m / 1440)}d` : DAY.format(at)
}
