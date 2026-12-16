import { create } from 'zustand'
import type { Scope } from './model'

/**
 * What the Notebook is showing. The list being hidden and the last note are remembered on this device;
 * the rest lasts until the tab closes, so leaving for the schedule and coming back changes nothing.
 */
const KEY = 'college-hub.notebook'

interface Kept {
  listHidden: boolean
  /** The note that was open last. Only its id. */
  last: string | null
}

function read(): Kept {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Kept> | null
    return { listHidden: v?.listHidden === true, last: typeof v?.last === 'string' ? v.last : null }
  } catch {
    return { listHidden: false, last: null }
  }
}

interface NotebookState extends Kept {
  scope: Scope
  query: string
  setScope: (scope: Scope) => void
  setQuery: (query: string) => void
  setListHidden: (hidden: boolean) => void
  setLast: (id: string) => void
}

export const useNotebook = create<NotebookState>()((set, get) => {
  const keep = (patch: Partial<Kept>) => {
    set(patch)
    const { listHidden, last } = get()
    try {
      localStorage.setItem(KEY, JSON.stringify({ listHidden, last }))
    } catch {
      // Only a convenience.
    }
  }
  return {
    ...read(),
    scope: 'all',
    query: '',
    setScope: (scope) => set({ scope, query: '' }),
    setQuery: (query) => set({ query }),
    setListHidden: (listHidden) => keep({ listHidden }),
    setLast: (last) => keep({ last }),
  }
})
