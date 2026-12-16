import type { Course } from '@/types'
import { useSyncStore } from '@/sync/useSyncStore'

export const sourceOwner = () => useSyncStore.getState().accountId ?? 'guest'
export function files(courses: Course[]) {
  return new Set(
    courses.flatMap((c) => [c.syllabus?.file, c.syllabus?.pendingFrom?.file]).filter((f): f is string => !!f && !f.startsWith('manual')),
  )
}

function transaction<T>(write: boolean, run: (store: IDBObjectStore) => () => T): Promise<T> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('college-hub.sources', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('pdf')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      try {
        const tx = db.transaction('pdf', write ? 'readwrite' : 'readonly')
        tx.onabort = () => reject(tx.error)
        const result = run(tx.objectStore('pdf'))
        tx.oncomplete = () => resolve(result())
      } catch (error) {
        reject(error)
      } finally {
        db.close()
      }
    }
  })
}
export function source(key: string, file?: Blob) {
  return transaction(!!file, (store) => {
    if (file) store.put(file, key)
    const req = store.get(key)
    return () => req.result as Blob | undefined
  })
}
export function removeSource(owner: string, file?: string) {
  return transaction(true, (store) => {
    const prefix = owner + '/'
    store.delete(file ? prefix + file : IDBKeyRange.bound(prefix, prefix + '\uffff'))
    return () => undefined
  })
}
export async function pruneSources(owner: string, before: Course[], after: Course[]) {
  const keep = files(after)
  await Promise.all([...files(before)].filter((file) => !keep.has(file)).map((file) => removeSource(owner, file)))
}
export async function copyGuestSources(owner: string, courses: Course[]) {
  const keys = files(courses)
  if (!keys.size) return
  await transaction(true, (store) => {
    for (const key of keys) {
      const get = store.get('guest/' + key)
      get.onsuccess = () => {
        if (get.result) store.put(get.result, owner + '/' + key)
      }
    }
    return () => undefined
  })
}
