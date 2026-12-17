/** What a line is, read from how it starts. The start itself ("prefix") is drawn as a bullet, a box or a bar, never as symbols. */
export interface LineKind {
  /** Characters from the start of the line that the drawing replaces. 0 for plain text. */
  prefix: number
  quote: number
  callout?: string
  heading?: 1 | 2 | 3
  list?: { indent: number; marker: string; ordered: boolean; task?: boolean; done?: boolean }
}

const QUOTE = /^(?:>[ \t]?)+/
const CALLOUT = /^\[!([a-z]+)\][ \t]?/i
const HEADING = /^(#{1,6})[ \t]+/
const LIST = /^([ \t]*)([-*+]|\d{1,9}[.)])[ \t]+(?:\[([ xX])\](?:[ \t]+|$))?/

export function kindOf(text: string): LineKind {
  const quote = QUOTE.exec(text)?.[0] ?? ''
  const rest = text.slice(quote.length)
  const base = { prefix: quote.length, quote: quote.length ? quote.replace(/[^>]/g, '').length : 0 }
  if (quote) {
    const c = CALLOUT.exec(rest)
    if (c) return { ...base, prefix: quote.length + c[0].length, callout: c[1]!.toLowerCase() }
  }
  const h = HEADING.exec(rest)
  if (h) return { ...base, prefix: base.prefix + h[0].length, heading: Math.min(3, h[1]!.length) as 1 | 2 | 3 }
  if (isRule(rest)) return base
  const l = LIST.exec(rest)
  if (l) {
    const task = l[3] !== undefined
    return {
      ...base,
      prefix: base.prefix + l[0].length,
      list: { indent: width(l[1]!), marker: l[2]!, ordered: /\d/.test(l[2]!), ...(task ? { task, done: l[3] !== ' ' } : {}) },
    }
  }
  return base
}

export const isRule = (text: string) => /^(?:-{3,}|\*{3,}|_{3,})\s*$/.test(text)
export const width = (space: string) => [...space].reduce((w, c) => w + (c === '\t' ? 4 - (w % 4) : 1), 0)

/**
 * `$x$`, or `$$x$$` inside a line. A price is not math: the opening sign needs something right after it,
 * the closing one needs something right before it and no digit after, so "$5 and $10" stays text.
 */
export const MATH = /^(?:\$\$([^$\n]+)\$\$|\$([^\s$](?:(?:\\\$|[^$\n])*[^\s$\\])?)\$(?!\d))/
