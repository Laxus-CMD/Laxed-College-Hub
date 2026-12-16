import { defineLanguageFacet, Language, languageDataProp } from '@codemirror/language'
import { Autolink, parser, Strikethrough, Table, type MarkdownConfig } from '@lezer/markdown'
import { MATH } from '@/lib/noteLines'

/**
 * The Markdown a note is stored in: CommonMark's everyday parts plus tables, ~~strike~~, ==highlight==,
 * $math$, [[note links]] and #tags. Left out on purpose: HTML (a note is never markup), underlined
 * headings (a list started under a line would flash as a heading) and code by indentation alone.
 */
const HIGHLIGHT = { resolve: 'Highlight', mark: 'HighlightMark' }
const DOLLAR = 36
const isSpace = (s: string) => s === '' || /\s/.test(s)

const extras: MarkdownConfig = {
  remove: ['SetextHeading', 'IndentedCode', 'HTMLBlock', 'HTMLTag', 'LinkReference', 'Entity', 'Image'],
  defineNodes: ['Highlight', 'HighlightMark', 'InlineMath', 'MathMark', { name: 'BlockMath', block: true }, 'WikiLink', 'WikiMark', 'Tag'],
  parseInline: [
    {
      // A long run of spaces is stepped over once, not looked at again from every space in it.
      name: 'Spaces',
      before: 'HardBreak',
      parse(cx, next, pos) {
        if (next !== 32 || cx.char(pos + 1) !== 32) return -1
        let end = pos + 2
        while (cx.char(end) === 32) end++
        return cx.char(end) === 10 ? -1 : end
      },
    },
    {
      name: 'Highlight',
      after: 'Emphasis',
      parse(cx, next, pos) {
        if (next !== 61 || cx.char(pos + 1) !== 61 || cx.char(pos + 2) === 61 || cx.char(pos - 1) === 61) return -1
        return cx.addDelimiter(HIGHLIGHT, pos, pos + 2, !isSpace(cx.slice(pos + 2, pos + 3)), !isSpace(cx.slice(pos - 1, pos)))
      },
    },
    {
      name: 'InlineMath',
      before: 'Emphasis',
      parse(cx, next, pos) {
        if (next !== DOLLAR) return -1
        const m = MATH.exec(cx.slice(pos, cx.end))
        if (!m) return -1
        const end = pos + m[0].length
        const w = m[1] !== undefined ? 2 : 1
        return cx.addElement(cx.elt('InlineMath', pos, end, [cx.elt('MathMark', pos, pos + w), cx.elt('MathMark', end - w, end)]))
      },
    },
    {
      name: 'WikiLink',
      before: 'Link',
      parse(cx, next, pos) {
        if (next !== 91 || cx.char(pos + 1) !== 91) return -1
        const m = /^\[\[[^[\]\n]{1,200}\]\]/.exec(cx.slice(pos, Math.min(cx.end, pos + 206)))
        if (!m) return -1
        const end = pos + m[0].length
        return cx.addElement(cx.elt('WikiLink', pos, end, [cx.elt('WikiMark', pos, pos + 2), cx.elt('WikiMark', end - 2, end)]))
      },
    },
    {
      name: 'Tag',
      parse(cx, next, pos) {
        if (next !== 35 || !isSpace(cx.slice(pos - 1, pos))) return -1
        const m = /^#[\p{L}\p{N}_-]*\p{L}[\p{L}\p{N}_/-]*/u.exec(cx.slice(pos, Math.min(cx.end, pos + 60)))
        return m ? cx.addElement(cx.elt('Tag', pos, pos + m[0].length)) : -1
      },
    },
  ],
  parseBlock: [
    {
      name: 'BlockMath',
      before: 'FencedCode',
      parse(cx, line) {
        if (line.next !== DOLLAR || cx.depth > 1) return false
        const text = line.text.slice(line.pos).trimEnd()
        if (!text.startsWith('$$')) return false
        const start = cx.lineStart + line.pos
        const marks = [cx.elt('MathMark', start, start + 2)]
        const closed = (end: number) => {
          marks.push(cx.elt('MathMark', end - 2, end))
          cx.nextLine()
          cx.addElement(cx.elt('BlockMath', start, end, marks))
          return true
        }
        if (text.length > 4 && text.endsWith('$$')) return closed(start + text.length)
        if (text.slice(2).includes('$$')) return false
        while (cx.nextLine()) {
          const t = line.text.trimEnd()
          if (t.endsWith('$$')) return closed(cx.lineStart + t.length)
        }
        cx.addElement(cx.elt('BlockMath', start, cx.prevLineEnd(), marks))
        return true
      },
      endLeaf: (_cx, line) => /^\$\$(?!.*\$\$\s*\S)/.test(line.text.slice(line.pos)),
    },
  ],
}

const data = defineLanguageFacet()
export const noteParser = parser.configure([Strikethrough, Table, Autolink, extras, { props: [languageDataProp.add({ Document: data })] }])
export const noteLanguage = new Language(data, noteParser, [], 'note')
