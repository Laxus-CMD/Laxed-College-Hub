/**
 * Where the student was in each note, on this device: the cursor, how far down the page, and (until the
 * tab closes) what Undo can still take back.
 */
const KEY = 'college-hub.note-places'
const KEEP = 200

export interface Place {
  c: number
  s: number
}

function readAll(): Record<string, Place> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, Place>) : {}
  } catch {
    return {}
  }
}

export function placeOf(id: string): Place | null {
  const p = readAll()[id]
  return p && Number.isFinite(p.c) && Number.isFinite(p.s) && p.c >= 0 && p.s >= 0 ? p : null
}

const followers = new Map<string, string>()
/** The student is being moved from one version of a note to its copy, and keeps their place in it. */
export const carryPlace = (from: string, to: string): void => void followers.set(from, to)

export function savePlace(id: string, place: Place): void {
  const ids = [id, ...(followers.has(id) ? [followers.get(id)!] : [])]
  followers.delete(id)
  const rest = Object.entries(readAll()).filter(([key]) => !ids.includes(key))
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...rest, ...ids.map((key) => [key, place] as const)].slice(-KEEP))))
  } catch {
    // Only a convenience; a full device keeps its space for the notes.
  }
}

const histories = new Map<string, { owner: string; text: string; json: unknown }>()

export function saveHistory(id: string, owner: string, text: string, json: unknown): void {
  histories.delete(id)
  histories.set(id, { owner, text, json })
  if (histories.size > 8) histories.delete(histories.keys().next().value!)
}

/** Undo from earlier in this tab, only for the same person and the very same text. */
export function historyOf(id: string, owner: string, text: string): unknown {
  for (const [key, h] of histories) if (h.owner !== owner) histories.delete(key)
  const h = histories.get(id)
  return h && h.text === text ? h.json : null
}

/** The one stretch that differs between two texts, so the cursor and everything around it stay put. */
export function difference(before: string, after: string): { from: number; to: number; insert: string } {
  let from = 0
  const max = Math.min(before.length, after.length)
  while (from < max && before[from] === after[from]) from++
  let a = before.length
  let b = after.length
  while (a > from && b > from && before[a - 1] === after[b - 1]) {
    a--
    b--
  }
  return { from, to: a, insert: after.slice(from, b) }
}

export const unixLines = (s: string): string => s.replace(/\r\n?/g, '\n')
