import { useEffect, useState } from 'react'
import { CLASSIC_NOTES } from '@/lib/flags'
import { useUiStore } from '@/store/useUiStore'

export const ROUTES = ['overview', 'schedule', 'assignments', 'grades', 'notes', 'library', 'notifications', 'admin'] as const
export type Route = (typeof ROUTES)[number]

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

/** The note the address names, or null. */
export const noteInAddress = (): string | null => noteIdOf(hashOf())

function read(): Route {
  const hash = hashOf()
  if (noteIdOf(hash)) return 'notes'
  // Handwritten notebooks moved in with the notes. Old links to the library still work.
  if (hash === 'library' && !CLASSIC_NOTES) return 'notes'
  return (ROUTES as readonly string[]).includes(hash) ? (hash as Route) : 'overview'
}

const isMissing = (hash: string) => hash !== '' && !(ROUTES as readonly string[]).includes(hash) && docIdOf(hash) === null && noteIdOf(hash) === null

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
const SHELF: Route = CLASSIC_NOTES ? 'library' : 'notes'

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

export function navigate(route: Route): void {
  if (hashOf() !== route) window.location.hash = route
}

/** Opens a typed note, from anywhere in the app. */
export function openNote(id: string): void {
  useUiStore.getState().selectNote(id)
  const hash = CLASSIC_NOTES ? 'notes' : `notes/${id}`
  if (hashOf() !== hash) window.location.hash = hash
}

/** Back from a handwritten notebook to where it is listed. */
export const openShelf = (): void => navigate(SHELF)

export function openDocument(id: string): void {
  window.location.hash = `doc/${id}`
}
