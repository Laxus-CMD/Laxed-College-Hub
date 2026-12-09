import { useEffect, useRef, useState } from 'react'
import { getAsset } from './assets'
import type { Db } from './db'
import { assetsOf, type PageObject } from './objects'

/** Object URLs for the pictures a page shows. Made when needed and revoked when the page goes away. */
export function useAssetUrls(db: Db | null, objects: readonly PageObject[] | undefined): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({})
  const made = useRef<Record<string, string>>({})
  const key = assetsOf(objects).join(',')
  useEffect(() => {
    if (!db) return
    let live = true
    for (const hash of key ? key.split(',') : []) {
      if (made.current[hash]) continue
      void getAsset(db, hash).then((row) => {
        if (!live || !row || made.current[hash]) return
        const url = URL.createObjectURL(new Blob([row.bytes], { type: row.mime }))
        made.current[hash] = url
        setUrls((u) => ({ ...u, [hash]: url }))
      })
    }
    return () => {
      live = false
    }
  }, [db, key])
  useEffect(() => {
    const all = made.current
    return () => {
      for (const u of Object.values(all)) URL.revokeObjectURL(u)
    }
  }, [])
  return urls
}
