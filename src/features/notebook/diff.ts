export interface DiffLine {
  text: string
  side: 'both' | 'mine' | 'theirs'
}

const LIMIT = 1500

/** Two versions of a note, line by line. Very long ones only compare what lies between their common start and end. */
export function diffLines(mine: string, theirs: string): DiffLine[] {
  const a = mine.split('\n')
  const b = theirs.split('\n')
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let end = 0
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  const both = (text: string): DiffLine => ({ text, side: 'both' })
  const x = a.slice(start, a.length - end)
  const y = b.slice(start, b.length - end)
  const middle: DiffLine[] = []
  if (x.length > LIMIT || y.length > LIMIT) {
    middle.push(...x.map((text): DiffLine => ({ text, side: 'mine' })), ...y.map((text): DiffLine => ({ text, side: 'theirs' })))
  } else {
    // Longest common run of lines, then walked from the top.
    const w = y.length + 1
    const t = new Uint16Array((x.length + 1) * w)
    for (let i = x.length - 1; i >= 0; i--)
      for (let j = y.length - 1; j >= 0; j--) t[i * w + j] = x[i] === y[j] ? t[(i + 1) * w + j + 1]! + 1 : Math.max(t[(i + 1) * w + j]!, t[i * w + j + 1]!)
    let i = 0
    let j = 0
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) {
        middle.push(both(x[i++]!))
        j++
      } else if (j >= y.length || (i < x.length && t[(i + 1) * w + j]! >= t[i * w + j + 1]!)) middle.push({ text: x[i++]!, side: 'mine' })
      else middle.push({ text: y[j++]!, side: 'theirs' })
    }
  }
  return [...a.slice(0, start).map(both), ...middle, ...a.slice(a.length - end).map(both)]
}
