import type { DocMeta } from '@/docs/db'
import { classNoteTitle } from '@/features/notes/startNote'
import { currentClass, nextClass } from '@/features/hero/heroState'
import { meetsOn } from '@/features/schedule/scheduleUtils'
import { plainLine, plainPreview } from '@/lib/markdown'
import { addDays, dateKey, dayDiff, startOfDay } from '@/lib/time'
import type { ClassSession, Course, Note } from '@/types'

/** What the list shows: everything, one course, notes with no course, or one of the two places things go. */
export type Scope = 'all' | 'general' | 'archive' | 'trash' | `course:${string}`
export const courseOf = (scope: Scope): string | undefined => (scope.startsWith('course:') ? scope.slice(7) : undefined)

/** One row of the list: a typed note or a handwritten notebook. They are stored apart and look alike. */
export interface Entry {
  kind: 'note' | 'ink'
  id: string
  title: string
  preview: string
  /** When it was last edited. */
  at: number
  pinned: boolean
  courseId: string | undefined
  archived: boolean
  deletedAt: number | null
  doc?: DocMeta
}

const noteEntries = new WeakMap<Note, Entry>()

/** A note with no title goes by its first words, as they are. */
export function noteTitle(note: Pick<Note, 'title' | 'body'>): string {
  return note.title.trim() || plainPreview(note.body, 70) || 'New note'
}

export function entryOfNote(note: Note): Entry {
  let e = noteEntries.get(note)
  if (!e) {
    const title = noteTitle(note)
    e = {
      kind: 'note',
      id: note.id,
      title,
      preview: plainPreview(note.body, 120, title),
      at: Date.parse(note.updatedAt) || 0,
      pinned: note.pinned === true,
      courseId: note.courseId,
      archived: !!note.archivedAt,
      deletedAt: note.deletedAt ? Date.parse(note.deletedAt) : null,
    }
    noteEntries.set(note, e)
  }
  return e
}

export const entryOfDoc = (doc: DocMeta): Entry => ({
  kind: 'ink',
  id: doc.id,
  title: doc.title,
  preview: doc.kind === 'whiteboard' ? 'Whiteboard' : `${doc.pageOrder.length} ${doc.pageOrder.length === 1 ? 'page' : 'pages'}`,
  at: doc.updatedAt,
  pinned: doc.favourite,
  courseId: doc.subjectId ?? undefined,
  archived: doc.archivedAt !== null,
  deletedAt: doc.deletedAt ?? null,
  doc,
})

export function inScope(e: Entry, scope: Scope): boolean {
  if (scope === 'trash') return e.deletedAt !== null
  if (e.deletedAt !== null) return false
  if (scope === 'archive') return e.archived
  if (e.archived) return false
  if (scope === 'all') return true
  if (scope === 'general') return !e.courseId
  return e.courseId === courseOf(scope)
}

export interface Group {
  label: string
  entries: Entry[]
}

// Making one of these for every row is slow enough to feel with a thousand notes.
const MONTH = new Intl.DateTimeFormat('en-US', { month: 'long' })
const MONTH_YEAR = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' })
const TIME = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' })
const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'short' })
const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
const DAY_YEAR = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

/** Pinned first, then by when it was last touched, in the words people use for it. */
export function groupEntries(entries: Entry[], now: Date, scope: Scope): Group[] {
  const sorted = [...entries].sort((a, b) => (scope === 'trash' ? (b.deletedAt ?? 0) - (a.deletedAt ?? 0) : b.at - a.at))
  if (scope === 'trash') return sorted.length ? [{ label: '', entries: sorted }] : []
  const groups: Group[] = []
  const add = (label: string, e: Entry) => {
    const last = groups.find((g) => g.label === label)
    if (last) last.entries.push(e)
    else groups.push({ label, entries: [e] })
  }
  for (const e of sorted) if (e.pinned) add('Pinned', e)
  for (const e of sorted) {
    if (e.pinned) continue
    const d = new Date(e.at)
    const days = dayDiff(now, d)
    add(days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 7 ? 'This week' : days < 30 ? 'This month' : (d.getFullYear() === now.getFullYear() ? MONTH : MONTH_YEAR).format(d), e)
  }
  return groups
}

/** "2:14 PM" today, "Mon" this week, "Dec 3" before that. */
export function shortWhen(at: number, now: Date): string {
  const d = new Date(at)
  const days = dayDiff(now, d)
  if (days <= 0) return TIME.format(d)
  if (days < 7) return WEEKDAY.format(d)
  return (d.getFullYear() === now.getFullYear() ? DAY : DAY_YEAR).format(d)
}

// --- Search -----------------------------------------------------------------------

export const words = (query: string): string[] => query.toLowerCase().split(/\s+/).filter(Boolean)

export interface Found {
  /** Higher comes first: a title that starts with it, a title that has it, then the text. */
  score: number
  /** The line it was found on, when that is not the title. */
  snippet?: string
}

/** Every word has to be somewhere in the note: its title, its course or its text. */
export function matchNote(note: Pick<Note, 'title' | 'body'>, course: Pick<Course, 'code' | 'name'> | undefined, terms: string[]): Found | null {
  const title = noteTitle(note).toLowerCase()
  const body = note.body.toLowerCase()
  const about = course ? `${course.code} ${course.name}`.toLowerCase() : ''
  if (!terms.every((t) => title.includes(t) || body.includes(t) || about.includes(t))) return null
  const score = title.startsWith(terms[0] ?? '') ? 3 : terms.every((t) => title.includes(t)) ? 2 : 1
  const inBody = terms.find((t) => body.includes(t) && !title.includes(t)) ?? terms.find((t) => body.includes(t))
  if (!inBody) return { score }
  const at = body.indexOf(inBody)
  const from = note.body.lastIndexOf('\n', at) + 1
  const end = note.body.indexOf('\n', at)
  return { score, snippet: around(plainLine(note.body.slice(Math.max(from, at - 300), end < 0 ? at + 600 : Math.min(end, at + 600))), inBody) }
}

/** A stretch of text with the word in view, however far along the line it is. */
export function around(line: string, term: string, max = 110): string {
  const at = line.toLowerCase().indexOf(term)
  if (line.length <= max) return line
  const from = Math.max(0, at - 30)
  return `${from > 0 ? '…' : ''}${line.slice(from, from + max).trim()}${from + max < line.length ? '…' : ''}`
}

/** Splits text into plain and matching pieces, for showing the match. */
export function highlight(text: string, terms: string[]): { text: string; hit: boolean }[] {
  if (!terms.length) return [{ text, hit: false }]
  const re = new RegExp(`(${terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi')
  return text
    .split(re)
    .map((piece, i) => ({ text: piece, hit: i % 2 === 1 }))
    .filter((p) => p.text)
}

// --- Links and tags ------------------------------------------------------------------

const tagCache = new WeakMap<Note, string[]>()
export function tagsOf(note: Note): string[] {
  let tags = tagCache.get(note)
  if (!tags) {
    const text = note.body.replace(/```[\s\S]*?(```|$)/g, '')
    tags = [...new Set([...text.matchAll(/(?:^|\s)(#[\p{L}\p{N}_-]*\p{L}[\p{L}\p{N}_/-]*)/gu)].map((m) => m[1]!))]
    tagCache.set(note, tags)
  }
  return tags
}

/** Every tag in use, the most used first. */
export function allTags(notes: Note[]): string[] {
  const count = new Map<string, number>()
  for (const n of notes) if (!n.deletedAt) for (const t of tagsOf(n)) count.set(t, (count.get(t) ?? 0) + 1)
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t)
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** The note a [[link]] means: its title, the most recent one if several share it. */
export const noteByTitle = (notes: Note[], title: string): Note | undefined =>
  notes.filter((n) => !n.deletedAt && same(noteTitle(n), title)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]

const linkCache = new WeakMap<Note, Set<string>>()
/** The titles a note links to, in lower case. */
function linksOf(note: Note): Set<string> {
  let links = linkCache.get(note)
  if (!links) linkCache.set(note, (links = new Set([...note.body.matchAll(/\[\[([^[\]\n]{1,200})\]\]/g)].map((m) => m[1]!.trim().toLowerCase()))))
  return links
}

/** Notes that link to this one. */
export function linkedFrom(notes: Note[], note: Note): Note[] {
  const title = note.title.trim().toLowerCase()
  if (!title) return []
  return notes.filter((n) => n.id !== note.id && !n.deletedAt && linksOf(n).has(title))
}

export function headingsOf(body: string): { level: number; text: string; line: number }[] {
  const out: { level: number; text: string; line: number }[] = []
  let code = false
  body.split('\n').forEach((l, i) => {
    if (/^\s*(```|~~~)/.test(l)) code = !code
    const m = code ? null : /^(#{1,6})[ \t]+(.+)$/.exec(l)
    if (m) out.push({ level: Math.min(3, m[1]!.length), text: plainLine(l), line: i + 1 })
  })
  return out
}

export function wordCount(body: string): number {
  return body.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)?.length ?? 0
}

// --- Classes ----------------------------------------------------------------------------

/** Minutes before a class that its note is offered. */
const SOON = 15

/** The class to take notes for right now: the one that is on, or the next one if it is about to start. */
export function classNow(now: Date, sessions: ClassSession[], notes: Note[]): { session: ClassSession; minutes: number } | null {
  const on = currentClass(now, sessions)
  const next = on ? null : nextClass(now, sessions, 1)
  const session = on?.session ?? (next && next.minutesUntil <= SOON ? next.session : null)
  if (!session) return null
  const today = dateKey(now)
  // Already has its note: it is in the list, right there.
  if (notes.some((n) => n.sessionId === session.id && n.sessionDate === today && !n.deletedAt)) return null
  return { session, minutes: on ? 0 : next!.minutesUntil }
}

/** The last few days a course met, newest first, for choosing which class a note is from. */
export function recentMeetings(sessions: ClassSession[], now: Date, count = 6): { session: ClassSession; date: string }[] {
  const out: { session: ClassSession; date: string }[] = []
  for (let back = 0; back <= 70 && out.length < count; back++) {
    const day = addDays(startOfDay(now), -back)
    for (const session of sessions) if (meetsOn(session, day)) out.push({ session, date: dateKey(day) })
  }
  return out.slice(0, count)
}

/** A note nobody wrote in: no words, and either no title or only the one a class note starts with. */
export function isBlank(note: Note, courses: Pick<Course, 'id' | 'code'>[]): boolean {
  if (note.body.trim() || note.pinned) return false
  if (!note.title.trim()) return true
  return !!note.sessionDate && note.title === classNoteTitle(courses.find((c) => c.id === note.courseId)?.code, note.sessionDate)
}
