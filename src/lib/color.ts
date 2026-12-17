/** Hue 0 to 360, saturation and value 0 to 1. */
export interface Hsv {
  h: number
  s: number
  v: number
}

/** "#A66F7D", "a66f7d" or the short "#abc", as "#a66f7d". Null for anything else. */
export function parseHex(text: string): string | null {
  const hex = text.trim().replace(/^#/, '').toLowerCase()
  if (/^[0-9a-f]{6}$/.test(hex)) return `#${hex}`
  return /^[0-9a-f]{3}$/.test(hex) ? `#${[...hex].map((c) => c + c).join('')}` : null
}

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]

export function hexToHsv(text: string): Hsv | null {
  const hex = parseHex(text)
  if (!hex) return null
  const [r, g, b] = channels(hex)
  const v = Math.max(r, g, b)
  const d = v - Math.min(r, g, b)
  const turn = !d ? 0 : v === r ? (g - b) / d : v === g ? (b - r) / d + 2 : (r - g) / d + 4
  return { h: (turn * 60 + 360) % 360, s: v ? d / v : 0, v }
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const part = (n: number) => {
    const k = (n + h / 60) % 6
    return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255)
      .toString(16)
      .padStart(2, '0')
  }
  return `#${part(5)}${part(3)}${part(1)}`
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** The WCAG contrast of two "#rrggbb" colors, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}
