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

/** Runs one IndexedDB transaction over the push store. Resolves to what the callback returns, or the fallback if storage is unavailable. */
async function withStore<T>(mode: IDBTransactionMode, fallback: T, work: (store: IDBObjectStore, done: (v: T) => void) => void): Promise<T> {
  try {
    const db = await openDb()
    const result = await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('kv', mode)
      let value = fallback
      work(tx.objectStore('kv'), (v) => (value = v))
      tx.oncomplete = () => resolve(value)
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
    db.close()
    return result
  } catch {
    return fallback
  }
}

/**
 * The fingerprint the service worker compares messages with comes with an "epoch" that goes up every time it is cleared.
 * A writer notes the epoch when it starts and may only write if it is still the same, checked in the same transaction as
 * the write. So a slow request that started for an earlier account can never put its fingerprint back after a sign-out,
 * whatever else is waiting, and every tab and the worker see the change at once.
 */
export function readTagEpoch(): Promise<number> {
  return withStore('readonly', 0, (store, done) => {
    const get = store.get('epoch')
    get.onsuccess = () => done(typeof get.result === 'number' ? get.result : 0)
  })
}

/** Forgets whose notifications these are, at once, and moves the epoch on. Needs no lock and no network. */
export function clearAccountTag(): Promise<void> {
  return withStore('readwrite', undefined as void, (store) => {
    const get = store.get('epoch')
    get.onsuccess = () => {
      store.delete('tag')
      store.put((typeof get.result === 'number' ? get.result : 0) + 1, 'epoch')
    }
  })
}

/** Stores the fingerprint if no clear happened since `epoch` was read. Returns whether it was stored. */
export function setAccountTagAt(tag: string, epoch: number): Promise<boolean> {
  return withStore('readwrite', false, (store, done) => {
    const get = store.get('epoch')
    get.onsuccess = () => {
      const now = typeof get.result === 'number' ? get.result : 0
      if (now !== epoch) return done(false)
      store.put(tag, 'tag')
      done(true)
    }
  })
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
