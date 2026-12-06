/**
 * What this browser keeps for notifications, and where. Device-level: none of it belongs to an account, and
 * none of it is academic data.
 *
 * - the installation id and the request counter: localStorage
 * - the account fingerprint the service worker compares messages with: IndexedDB (a worker cannot read localStorage)
 */
const INSTALLATION = 'college-hub.push.installation'
const SEQ = 'college-hub.push.seq'

function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** A random id for this browser, a hint for the device list. */
export function installationId(): string {
  try {
    let id = localStorage.getItem(INSTALLATION)
    if (!id || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) {
      id = randomId()
      localStorage.setItem(INSTALLATION, id)
    }
    return id
  } catch {
    return randomId()
  }
}

/** Grows with every register or remove this browser sends, even if the clock goes back, so a late request is recognised as late. */
export function nextSeq(): number {
  let last = 0
  try {
    last = Number(localStorage.getItem(SEQ)) || 0
  } catch {
    /* storage unavailable: the clock alone is used */
  }
  const next = Math.max(Date.now(), last + 1)
  try {
    localStorage.setItem(SEQ, String(next))
  } catch {
    /* ignore */
  }
  return next
}

const DB = 'college-hub-push'

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1)
    open.onupgradeneeded = () => open.result.createObjectStore('kv')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => resolve(open.result)
  })
}

/** Stores, or with null removes, the fingerprint of the account that notifications are for. Never throws. */
export async function setAccountTag(tag: string | null): Promise<void> {
  try {
    const db = await openDb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite')
      if (tag === null) tx.objectStore('kv').delete('tag')
      else tx.objectStore('kv').put(tag, 'tag')
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  } catch {
    /* Without it the worker shows plain notifications, which is the safe side. */
  }
}
