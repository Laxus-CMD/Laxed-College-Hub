/** One decimal at most: 3, 3.5, 25.2. */
export const trim = (n: number) => String(Number(n.toFixed(1)))

/** With its sign, for a change. */
export const signed = (n: number, digits: number) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(digits)}`
