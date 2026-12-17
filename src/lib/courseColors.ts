/** The colors a course can have at one tap, around the color wheel: first the deeper ones, then the soft ones. */
export const COURSE_COLORS = [
  { name: 'Dusty rose', value: '#a66f7d' },
  { name: 'Coral', value: '#d8655f' },
  { name: 'Clay', value: '#d36e34' },
  { name: 'Honey', value: '#b98207' },
  { name: 'Olive', value: '#8c9705' },
  { name: 'Sage', value: '#46a556' },
  { name: 'Jade', value: '#0aa67e' },
  { name: 'Teal', value: '#05a1a8' },
  { name: 'Sky', value: '#0099d4' },
  { name: 'Denim', value: '#5b8be5' },
  { name: 'Lavender', value: '#9579dc' },
  { name: 'Orchid', value: '#c268b0' },
  { name: 'Dusty pink', value: '#c18d9a' },
  { name: 'Peach', value: '#faa399' },
  { name: 'Apricot', value: '#f2ac7b' },
  { name: 'Butter', value: '#daba6b' },
  { name: 'Pistachio', value: '#b7c778' },
  { name: 'Mint', value: '#8bd19a' },
  { name: 'Seafoam', value: '#71d4b3' },
  { name: 'Aqua', value: '#5ed1de' },
  { name: 'Powder blue', value: '#76c9f8' },
  { name: 'Periwinkle', value: '#a2bcfe' },
  { name: 'Lilac', value: '#c8aef8' },
  { name: 'Mauve', value: '#e8a4d9' },
] as const

/** The order new courses take them in, so the first few are far apart. */
const ORDER = ['Denim', 'Coral', 'Sage', 'Lavender', 'Honey', 'Teal', 'Dusty rose', 'Olive', 'Sky', 'Orchid', 'Jade', 'Clay']
export const AUTO_COLORS: string[] = [
  ...ORDER.flatMap((name) => COURSE_COLORS.filter((c) => c.name === name)),
  ...COURSE_COLORS.filter((c) => !ORDER.includes(c.name)),
].map((c) => c.value)

/** A color for a new course: the first that no other course has, or the least used once all are taken. */
export function nextCourseColor(used: string[]): string {
  const times = (color: string) => used.filter((u) => u.toLowerCase() === color).length
  return AUTO_COLORS.reduce((best, c) => (times(c) < times(best) ? c : best))
}

/** Six to offer first: what the course has, then ones that no other course has, far apart. */
export function suggestedColors(now: string, others: string[]): string[] {
  const taken = new Set(others.map((c) => c.toLowerCase()))
  const mine = AUTO_COLORS.filter((c) => c === now.toLowerCase())
  const rest = AUTO_COLORS.filter((c) => !mine.includes(c))
  return [...mine, ...rest.filter((c) => !taken.has(c)), ...rest.filter((c) => taken.has(c))].slice(0, 6)
}
