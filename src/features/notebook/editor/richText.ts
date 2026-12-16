import { parseMarkdown, type Block, type Inline, type ListItem } from '@/lib/markdown'

/**
 * Between notes and other apps. Pasting keeps the structure of what was copied (headings, lists, tables, links)
 * and nothing else: no colors, fonts, pictures, scripts or tracking. Copying out keeps it too.
 */

const BLOCK = /^(P|DIV|H[1-6]|UL|OL|LI|TABLE|BLOCKQUOTE|PRE|HR|SECTION|ARTICLE|HEADER|FOOTER|MAIN|ASIDE|FIGURE|DL|DT|DD)$/
const SKIP = /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|IFRAME|OBJECT|SVG|HEAD|META|LINK|TITLE|BUTTON|INPUT|SELECT|TEXTAREA|IMG|VIDEO|AUDIO|CANVAS)$/i

const escape = (s: string) => s.replace(/[\\*`]/g, '\\$&').replace(/\[\[|==|~~/g, '\\$&')

function wrap(text: string, sign: string): string {
  const inner = text.trim()
  if (!inner || inner.includes('\n')) return text
  const at = text.indexOf(inner)
  return text.slice(0, at) + sign + inner + sign + text.slice(at + inner.length)
}

function inline(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return escape((node.textContent ?? '').replace(/[\s ]+/g, ' '))
  if (!(node instanceof Element) || SKIP.test(node.tagName)) return ''
  const tag = node.tagName
  if (tag === 'BR') return '\n'
  if (tag === 'CODE' || tag === 'KBD' || tag === 'SAMP') {
    const t = (node.textContent ?? '').replace(/\s+/g, ' ')
    return t.trim() && !t.includes('`') ? `\`${t}\`` : t
  }
  let text = [...node.childNodes].map(inline).join('')
  // Where a block is read as part of one line, its words still do not run into the next block's.
  if (BLOCK.test(tag) || /^T[RDH]$/.test(tag)) text = `\n${text}\n`
  const style = node.getAttribute('style') ?? ''
  const weight = /font-weight:\s*(\w+)/i.exec(style)?.[1]
  // Google Docs wraps everything in a <b> that is not bold, and marks real bold by weight alone.
  const bold = weight ? weight === 'bold' || Number(weight) >= 600 : tag === 'B' || tag === 'STRONG'
  const italic = /font-style:\s*italic/i.test(style) || ((tag === 'I' || tag === 'EM') && !/font-style:\s*normal/i.test(style))
  if (tag === 'A') {
    const href = node.getAttribute('href') ?? ''
    const label = text.trim()
    if (/^(https?:\/\/|mailto:)[^\s()]+$/i.test(href) && label) return label === escape(href) ? href : `[${label.replace(/[[\]]/g, '')}](${href})`
    return text
  }
  if (tag === 'S' || tag === 'DEL' || tag === 'STRIKE') text = wrap(text, '~~')
  if (tag === 'MARK') text = wrap(text, '==')
  if (italic) text = wrap(text, '*')
  if (bold && !/\*\*/.test(text)) text = wrap(text, '**')
  return text
}

const tidy = (s: string) => s.replace(/[ \t]*\n[ \t]*/g, '\n').trim()
/** Plain words that would be read as a list, heading or quote at the start of a line. */
const guard = (s: string) => s.replace(/^(#{1,6}(?=\s)|[-+>](?=\s))/gm, '\\$1').replace(/^(\d+)([.)])(?=\s)/gm, '$1\\$2')

function list(el: Element, indent: string): string[] {
  const out: string[] = []
  let n = Number(el.getAttribute('start') ?? 1) || 1
  for (const li of el.children) {
    if (/^(UL|OL)$/.test(li.tagName)) {
      out.push(...list(li, `${indent}  `))
      continue
    }
    if (li.tagName !== 'LI') continue
    const marker = el.tagName === 'OL' ? `${n++}. ` : '- '
    const box = li.querySelector(':scope > input[type=checkbox], :scope > label > input[type=checkbox], :scope > p > input[type=checkbox]')
    const role = li.getAttribute('role') === 'checkbox' ? li.getAttribute('aria-checked') : null
    const task = box ? (box.hasAttribute('checked') ? '[x] ' : '[ ] ') : role ? (role === 'true' ? '[x] ' : '[ ] ') : ''
    const own = [...li.childNodes].filter((c) => !(c instanceof Element && /^(UL|OL)$/.test(c.tagName)))
    out.push(`${indent}${marker}${task}${tidy(own.map(inline).join('')).replace(/\n+/g, ' ')}`)
    for (const sub of li.children) if (/^(UL|OL)$/.test(sub.tagName)) out.push(...list(sub, indent + ' '.repeat(marker.length)))
  }
  return out
}

function table(el: Element): string {
  const cells = [...el.querySelectorAll('tr')].filter((tr) => tr.closest('table') === el).map((tr) => [...tr.children].filter((c) => /^T[HD]$/.test(c.tagName)))
  const rows = cells.map((r) => r.map((c) => tidy(inline(c)).replace(/\n+/g, ' ').replace(/\|/g, '\\|')))
  const columns = Math.max(0, ...rows.map((r) => r.length))
  if (!columns) return ''
  // A one-column table is page layout, not data.
  if (columns === 1) return cells.flatMap((r) => (r[0] ? blocks(r[0]) : [])).join('\n\n')
  const line = (r: string[]) => `| ${Array.from({ length: columns }, (_, i) => r[i] ?? '').join(' | ')} |`
  return [line(rows[0]!), `|${' --- |'.repeat(columns)}`, ...rows.slice(1).map(line)].join('\n')
}

function blocks(el: Element): string[] {
  const out: string[] = []
  let run: Node[] = []
  const flush = () => {
    const text = guard(tidy(run.map(inline).join('')))
    if (text) out.push(text)
    run = []
  }
  for (const node of el.childNodes) {
    const tag = node instanceof Element ? node.tagName : ''
    const holds = node instanceof Element && !SKIP.test(tag) && (BLOCK.test(tag) || node.querySelector('p,div,h1,h2,h3,h4,h5,h6,ul,ol,table,blockquote,pre,hr') !== null)
    if (!holds) {
      run.push(node)
      continue
    }
    flush()
    const child = node as Element
    if (/^H[1-6]$/.test(tag)) {
      const text = tidy(inline(child)).replace(/\n+/g, ' ').replace(/^\*\*(.*)\*\*$/, '$1')
      if (text) out.push(`${'#'.repeat(Math.min(3, Number(tag[1])))} ${text}`)
    } else if (tag === 'UL' || tag === 'OL') {
      const items = list(child, '')
      if (items.length) out.push(items.join('\n'))
    } else if (tag === 'TABLE') out.push(table(child))
    else if (tag === 'PRE') out.push(`\`\`\`\n${(child.textContent ?? '').replace(/\n$/, '')}\n\`\`\``)
    else if (tag === 'HR') out.push('---')
    else if (tag === 'BLOCKQUOTE') {
      const inner = blocks(child).join('\n\n')
      if (inner) out.push(inner.replace(/^/gm, '> ').replace(/^> $/gm, '>'))
    } else out.push(...blocks(child))
  }
  flush()
  return out.filter(Boolean)
}

/** The Markdown of copied rich text, or null when it has no structure and the plain text says it all. */
export function htmlToMarkdown(html: string, plain: string): string | null {
  // Parsed as its own inert document: nothing in it runs or loads.
  const doc = new DOMParser().parseFromString(html, 'text/html')
  if (!doc.body.querySelector('h1,h2,h3,h4,h5,h6,ul,ol,table,blockquote,pre,hr,a[href],b,strong,i,em,s,del,mark,code,[style*="font-weight"],[style*="italic"]')) return null
  // Code editors color their code with spans in one <div>/<pre>; the plain text is the better copy.
  if (/font-family:[^;"']*(mono|consolas|menlo|courier)/i.test(html) && !doc.body.querySelector('h1,h2,h3,ul,ol,table,p')) return null
  const md = blocks(doc.body).join('\n\n').trim()
  if (!md) return null
  return md.replace(/\s+/g, '') === plain.replace(/\s+/g, '') ? null : md
}

const html = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

function inlineHtml(nodes: Inline[]): string {
  return nodes
    .map((n) => {
      if (n.t === 'text') return html(n.v).replace(/\n/g, '<br>')
      if (n.t === 'code' || n.t === 'math') return `<code>${html(n.v)}</code>`
      if (n.t === 'link') return `<a href="${html(n.href)}">${inlineHtml(n.c)}</a>`
      const tag = { bold: 'b', italic: 'i', strike: 's', mark: 'mark' }[n.t]
      return `<${tag}>${inlineHtml(n.c)}</${tag}>`
    })
    .join('')
}

function listHtml(items: ListItem[]): string {
  const tag = items[0]?.ordered ? 'ol' : 'ul'
  return `<${tag}>${items.map((i) => `<li>${i.checked === undefined ? '' : i.checked ? '☑ ' : '☐ '}${inlineHtml(i.c)}${i.items.length ? listHtml(i.items) : ''}</li>`).join('')}</${tag}>`
}

function blockHtml(b: Block): string {
  switch (b.t) {
    case 'h':
      return `<h${b.level}>${inlineHtml(b.c)}</h${b.level}>`
    case 'p':
      return `<p>${inlineHtml(b.c)}</p>`
    case 'list':
      return listHtml(b.items)
    case 'quote':
      return `<blockquote>${inlineHtml(b.c)}</blockquote>`
    case 'callout':
      return `<blockquote><b>${html(b.name)}</b> ${inlineHtml(b.title)}${b.body.map(blockHtml).join('')}</blockquote>`
    case 'table':
      return `<table><tr>${b.head.map((c) => `<th>${inlineHtml(c)}</th>`).join('')}</tr>${b.rows.map((r) => `<tr>${r.map((c) => `<td>${inlineHtml(c)}</td>`).join('')}</tr>`).join('')}</table>`
    case 'code':
    case 'math':
      return `<pre>${html(b.v)}</pre>`
    case 'hr':
      return '<hr>'
  }
}

/** Formatted text for other apps. Everything a student typed is escaped. */
export const markdownToHtml = (source: string): string => parseMarkdown(source).map(blockHtml).join('')
