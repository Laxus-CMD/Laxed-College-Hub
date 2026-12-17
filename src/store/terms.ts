import { create } from 'zustand'
import { useSettingsStore } from './useSettingsStore'
import { useUiStore } from './useUiStore'
import { useScheduleStore } from './useScheduleStore'
import { courseInAddress } from '@/lib/route'
import { firstWorkspace, type Workspace } from '../../shared/workspace'
export const initial = firstWorkspace
export const useBrowse = create<{ id?: string }>(() => ({}))
export function browse(id: string) {
  useUiStore.getState().closeDrawer()
  useUiStore.getState().setTaskCourse('')
  useUiStore.getState().selectNote(null)
  // An address naming the scores of a course in another term would lead straight back there.
  const open = courseInAddress('grades')
  const course = open && useScheduleStore.getState().courses.find((c) => c.id === open)
  if (course && (course.termId ?? 'first') !== id) window.history.replaceState(window.history.state, '', '#grades')
  useBrowse.setState({ id })
}
export function useTerm() {
  const w = useSettingsStore((s) => s.workspace) ?? initial
  const id = useBrowse((s) => s.id)
  return w.terms.find((t) => t.id === id) ?? w.terms.find((t) => t.id === w.active)!
}
export function owner() {
  const w = useSettingsStore.getState().workspace ?? initial
  const id = useBrowse.getState().id
  return w.terms.find((t) => t.id === id)?.id ?? w.active
}
export function patchTerm(id: string, patch: Partial<Workspace['terms'][number]>) {
  useSettingsStore.setState((s) => {
    const w = s.workspace ?? initial
    return { workspace: { ...w, terms: w.terms.map((t) => (t.id === id ? { ...t, ...patch } : t)) } }
  })
}
