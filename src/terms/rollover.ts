import type { Task } from '@/types'

export function unfinishedGroups(tasks: Task[], active: string) {
  const open = tasks.filter((t) => !t.done && (t.termId ?? 'first') === active)
  const ids = new Set(open.map((t) => t.id))
  const children = new Map<string,Task[]>()
  for (const item of open) {
    const parent = item.study?.parent
    if (!parent) continue
    if (!children.has(parent)) children.set(parent,[])
    children.get(parent)!.push(item)
  }
  return open
    .filter((t) => !t.study?.parent || !ids.has(t.study.parent))
    .map((task) => ({
      task,
      blocks: children.get(task.id) ?? [],
    }))
}

export function moveWork(tasks: Task[], active: string, next: string, selected: string[]): Task[] {
  const chosen = new Set(selected)
  const ids = new Set(
    unfinishedGroups(tasks, active)
      .filter((g) => chosen.has(g.task.id))
      .flatMap((g) => [g.task.id, ...g.blocks.map((b) => b.id)]),
  )
  return tasks.map((t) => {
    if (!ids.has(t.id)) return t
    const parent = t.study?.parent
    const together = parent && ids.has(parent)
    const study = t.study
      ? { topics: t.study.topics, parent: together ? parent : undefined, plannedFor: together ? t.study.plannedFor : undefined }
      : undefined
    const uid = active !== 'first' && t.externalId?.startsWith(active + '|') ? t.externalId.slice(active.length + 1) : t.externalId
    const externalId = uid ? (next + '|' + uid).slice(0, 500) : undefined
    return { ...t, termId: next, courseId: undefined, study, externalId }
  })
}
