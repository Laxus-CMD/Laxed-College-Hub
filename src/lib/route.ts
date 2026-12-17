import { useEffect, useState } from 'react'
import { CLASSIC_NOTES } from '@/lib/flags'
import { useUiStore } from '@/store/useUiStore'

export const ROUTES = ['overview', 'schedule', 'assignments', 'grades', 'notes', 'notebooks', 'library', 'notifications', 'admin'] as const
export type Route = (typeof ROUTES)[number] | 'course'

const hashOf = () => window.location.hash.replace(/^#\/?/, '')

/** `doc/<id>` opens one document full screen, outside the sidebar. Ids are letters, digits, `-` and `_` only. */
const DOC_HASH = /^doc\/([A-Za-z0-9_-]{1,64})$/

export function docIdOf(hash: string): string | null {
  return DOC_HASH.exec(hash)?.[1] ?? null
}

/** `notes/<id>` is one note in the Notebook, so Back goes from a note to the list. */
const NOTE_HASH = /^notes\/([A-Za-z0-9_-]{1,64})$/

export function noteIdOf(hash: string): string | null {
  return NOTE_HASH.exec(hash)?.[1] ?? null
}

/** `notebooks/general`, `notebooks/c/<course>` and `notebooks/f/<folder>` are folders on the shelf, so Back closes one. */
const SHELF_HASH = /^notebooks(?:\/(general|[cf]\/[A-Za-z0-9_-]{1,64}))?$/
const onShelf = (hash: string) => SHELF_HASH.test(hash)
/** The folder the address names, or null for the shelf itself. */
export const folderInAddress = (): string | null => SHELF_HASH.exec(hashOf())?.[1] ?? null

/** The note the address names, or null. */
export const noteInAddress = (): string | null => noteIdOf(hashOf())

/** `course/<id>` is everything about one course, and `grades/<id>` is its scores. */
const COURSE_HASH = /^(course|grades)\/([A-Za-z0-9_-]{1,64})$/

/** The course the address names on that page, or null. */
export function courseInAddress(page: 'course' | 'grades'): string | null {
  const m = COURSE_HASH.exec(hashOf())
  return m?.[1] === page ? (m[2] ?? null) : null
}

function read(): Route {
  const hash = hashOf()
  const course = COURSE_HASH.exec(hash)
  if (course) return course[1] as 'course' | 'grades'
  if (noteIdOf(hash)) return 'notes'
  if (onShelf(hash)) return CLASSIC_NOTES ? 'library' : 'notebooks'
  // The library became the shelf. Old links to it still work.
  if (hash === 'library' && !CLASSIC_NOTES) return 'notebooks'
  return (ROUTES as readonly string[]).includes(hash) ? (hash as Route) : 'overview'
}

const isMissing = (hash: string) => hash !== '' && !(ROUTES as readonly string[]).includes(hash) && docIdOf(hash) === null && noteIdOf(hash) === null && !COURSE_HASH.test(hash) && !onShelf(hash)

/** True when the address names a page that does not exist. An empty address is the dashboard, not a missing page. */
export function useNotFound(): boolean {
  const [missing, setMissing] = useState(() => isMissing(hashOf()))
  useEffect(() => {
    const onChange = () => setMissing(isMissing(hashOf()))
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return missing
}

/** Where handwritten notebooks are listed, and so where a document's address belongs. */
const SHELF: Route = CLASSIC_NOTES ? 'library' : 'notebooks'

/** The current page, kept in the URL hash so refresh and back both work. */
export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => (docIdOf(hashOf()) ? SHELF : read()))
  useEffect(() => {
    const onChange = () => setRoute(docIdOf(hashOf()) ? SHELF : read())
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return route
}

/** The id of the document the address names, or null. */
export function useDocId(): string | null {
  const [id, setId] = useState<string | null>(() => docIdOf(hashOf()))
  useEffect(() => {
    const onChange = () => setId(docIdOf(hashOf()))
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return id
}

/** The course whose page is open, or null. */
export function useCourseId(): string | null {
  const [id, setId] = useState<string | null>(() => courseInAddress('course'))
  useEffect(() => {
    const onChange = () => setId(courseInAddress('course'))
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return id
}

/** Opens a course's own page, or its scores. */
export function openCourse(id: string, page: 'course' | 'grades' = 'course'): void {
  const hash = `${page}/${id}`
  if (hashOf() !== hash) window.location.hash = hash
}

export function navigate(route: Exclude<Route, 'course'>): void {
  if (hashOf() !== route) window.location.hash = route
}

/** Opens a typed note, from anywhere in the app. */
export function openNote(id: string): void {
  useUiStore.getState().selectNote(id)
  const hash = CLASSIC_NOTES ? 'notes' : `notes/${id}`
  if (hashOf() !== hash) window.location.hash = hash
}

/** Where the student was when they opened a notebook: a folder, the shelf, the list of notes or a course. */
let cameFrom: string | null = null

/** Back from a notebook to where it was opened, or to the shelf. */
export function openShelf(): void {
  window.location.hash = cameFrom ?? SHELF
}

export function openDocument(id: string): void {
  const here = hashOf()
  if (docIdOf(here) === null) cameFrom = onShelf(here) || here.startsWith('notes') || here === 'library' || courseInAddress('course') ? here : null
  window.location.hash = `doc/${id}`
}
