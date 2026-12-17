import { fromMinutes } from '@/lib/time'

/**
 * A time as someone types it: "9", "9:15", "915", "3p", "3:30 PM", "15:30". Returns "HH:mm", or null when it is not one.
 * With no AM or PM, 1 to 6 is the afternoon and 7 to 11 the morning, as a school day goes; "09:15" and "03:15" are as written.
 */
export function parseTime(text: string): string | null {
  const m = /^(\d{1,2})(?:[:.\s]?(\d{2}))?\s*(a|p)?\.?(?:m\.?)?$/i.exec(text.trim())
  if (!m) return null
  let h = Number(m[1])
  const min = Number(m[2] ?? 0)
  const half = m[3]?.toLowerCase()
  if (min > 59) return null
  if (half) {
    if (h < 1 || h > 12) return null
    h = (h % 12) + (half === 'p' ? 12 : 0)
  } else if (h > 23) return null
  else if (h >= 1 && h <= 6 && m[1]!.length === 1) h += 12
  return fromMinutes(h * 60 + min)
}
