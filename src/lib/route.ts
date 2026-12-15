import { useEffect, useState } from 'react'

export const ROUTES = ['overview', 'schedule', 'assignments', 'grades', 'notes', 'library', 'notifications', 'admin'] as const
export type Route = (typeof ROUTES)[number]

const hashOf = () => window.location.hash.replace(/^#\/?/, '')

/** `doc/<id>` opens one document full screen, outside the sidebar. Ids are letters, digits, `-` and `_` only. */
const DOC_HASH = /^doc\/([A-Za-z0-9_-]{1,64})$/

export function docIdOf(hash: string): string | null {
  return DOC_HASH.exec(hash)?.[1] ?? null
}

function read(): Route {
  const hash = hashOf()
  return (ROUTES as readonly string[]).includes(hash) ? (hash as Route) : 'overview'
}

const isMissing = (hash: string) => hash !== '' && !(ROUTES as readonly string[]).includes(hash) && docIdOf(hash) === null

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

/** The current page, kept in the URL hash so refresh and back both work. A document address reads as the library. */
export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => (docIdOf(hashOf()) ? 'library' : read()))
  useEffect(() => {
    const onChange = () => setRoute(docIdOf(hashOf()) ? 'library' : read())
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

export function openDocument(id: string): void {
  window.location.hash = `doc/${id}`
}
