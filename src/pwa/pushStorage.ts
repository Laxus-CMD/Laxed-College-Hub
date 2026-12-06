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

const WANTED = 'college-hub.push.wanted'

/**
 * Which account turned notifications on for this browser. Kept across a sign-out, so the same person signing in again gets them
 * back without being asked twice, and forgotten when someone else signs in or the person turns them off here.
 */
export function wantedFor(): string | null {
  try {
    return localStorage.getItem(WANTED)
  } catch {
    return null
  }
}

export function setWantedFor(accountId: string | null): void {
  try {
    if (accountId) localStorage.setItem(WANTED, accountId)
    else localStorage.removeItem(WANTED)
  } catch {
    /* ignore */
  }
}

const ENDPOINT = 'college-hub.push.endpoint'

/**
 * The address of this browser's own subscription, kept so signing out can tell the server which device to remove at once,
 * without waiting for the browser. Device-level, and cleared whenever the subscription is dropped.
 */
export function cachedEndpoint(): string | null {
  try {
    return localStorage.getItem(ENDPOINT)
  } catch {
    return null
  }
}

export function setCachedEndpoint(endpoint: string | null): void {
  try {
    if (endpoint) localStorage.setItem(ENDPOINT, endpoint)
    else localStorage.removeItem(ENDPOINT)
  } catch {
    /* ignore */
  }
}
