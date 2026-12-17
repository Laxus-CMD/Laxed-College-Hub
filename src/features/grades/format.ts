/** One decimal at most: 3, 3.5, 25.2. */
export const trim = (n: number) => String(Number(n.toFixed(1)))

/** With its sign, for a change. */
export const signed = (n: number, digits: number) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(digits)}`

/** A typed number, only as a person writes one: 10, 1.5 or .5, not 0xA or 1e3. Anything else is NaN. */
export const decimal = (text: string): number => {
  const n = /^[+-]?(\d+\.?\d*|\.\d+)$/.test(text.trim()) ? Number(text) : NaN
  return Number.isFinite(n) ? n : NaN
}
