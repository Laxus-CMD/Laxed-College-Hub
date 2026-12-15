import type { Task } from '@/types'

export function moveWork(tasks: Task[], active: string, next: string, selected: string[]): Task[] {
  const chosen = new Set(selected)
  return tasks.map((t) => {
    if (t.done || (t.termId ?? 'first') !== active || !chosen.has(t.id)) return t
    const uid = active !== 'first' && t.externalId?.startsWith(active + '|') ? t.externalId.slice(active.length + 1) : t.externalId
    return { ...t, termId: next, courseId: undefined, externalId: uid ? (next + '|' + uid).slice(0, 500) : undefined }
  })
}
