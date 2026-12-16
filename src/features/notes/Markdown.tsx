import { Fragment, useMemo } from 'react'
import { MathText } from '@/features/notebook/editor/MathText'
import { parseMarkdown, type Block, type Inline, type ListItem } from '@/lib/markdown'

function Inlines({ nodes }: { nodes: Inline[] }) {
  return (
    <>
      {nodes.map((n, i) => {
        switch (n.t) {
          case 'text':
            return <Fragment key={i}>{n.v}</Fragment>
          case 'bold':
            return (
              <strong key={i} className="font-semibold">
                <Inlines nodes={n.c} />
              </strong>
            )
          case 'italic':
            return (
              <em key={i}>
                <Inlines nodes={n.c} />
              </em>
            )
          case 'strike':
            return (
              <s key={i}>
                <Inlines nodes={n.c} />
              </s>
            )
          case 'mark':
            return (
              <mark key={i} className="rounded-sm bg-warn/25 px-0.5 text-inherit">
                <Inlines nodes={n.c} />
              </mark>
            )
          case 'math':
            return <MathText key={i} tex={n.v} />
          case 'code':
            return (
              <code key={i} className="rounded-md bg-fill-strong px-1.5 py-0.5 font-mono text-[0.9em]">
                {n.v}
              </code>
            )
          case 'link':
            return (
              <a key={i} href={n.href} target="_blank" rel="noopener noreferrer" className="text-accent underline underline-offset-2">
                <Inlines nodes={n.c} />
              </a>
            )
        }
      })}
    </>
  )
}

const HEADING = {
  1: 'mt-5 mb-2 text-2xl font-semibold tracking-tight first:mt-0',
  2: 'mt-5 mb-2 text-xl font-medium first:mt-0',
  3: 'mt-4 mb-1.5 text-base font-medium first:mt-0',
} as const

function List({ items }: { items: ListItem[] }) {
  const ordered = items[0]?.ordered
  const Tag = ordered ? 'ol' : 'ul'
  return (
    <Tag className="flex flex-col gap-1 pl-1">
      {items.map((item, j) => (
        <li key={j} className="flex gap-2.5">
          {item.checked !== undefined ? (
            <span role="img" aria-label={item.checked ? 'Done' : 'Not done'} className="shrink-0">
              {item.checked ? '☑' : '☐'}
            </span>
          ) : item.ordered ? (
            <span className="shrink-0 text-muted tabular-nums">{item.n}.</span>
          ) : (
            <span aria-hidden="true" className="mt-[0.7em] size-1.5 shrink-0 rounded-full bg-muted" />
          )}
          <div className="min-w-0 flex-1">
            <span className={item.checked ? 'text-faint line-through' : ''}>
              <Inlines nodes={item.c} />
            </span>
            {item.items.length ? (
              <div className="mt-1">
                <List items={item.items} />
              </div>
            ) : null}
          </div>
        </li>
      ))}
    </Tag>
  )
}

function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {blocks.map((b, i) => {
        switch (b.t) {
          case 'h': {
            const Tag = `h${b.level}` as 'h1' | 'h2' | 'h3'
            return (
              <Tag key={i} className={HEADING[b.level]}>
                <Inlines nodes={b.c} />
              </Tag>
            )
          }
          case 'p':
            return (
              <p key={i} className="whitespace-pre-line">
                <Inlines nodes={b.c} />
              </p>
            )
          case 'list':
            return <List key={i} items={b.items} />
          case 'quote':
            return (
              <blockquote key={i} className="border-l-2 border-accent pl-3.5 whitespace-pre-line text-muted">
                <Inlines nodes={b.c} />
              </blockquote>
            )
          case 'callout':
            return (
              <div key={i} className="flex flex-col gap-2 rounded-xl bg-fill px-4 py-3">
                <p className="font-medium">
                  <span className="text-accent">{b.name}</span> <Inlines nodes={b.title} />
                </p>
                <Blocks blocks={b.body} />
              </div>
            )
          case 'table':
            return (
              <div key={i} className="overflow-x-auto">
                <table className="w-full border-collapse text-[0.95em]">
                  <thead>
                    <tr>
                      {b.head.map((c, j) => (
                        <th key={j} scope="col" style={{ textAlign: b.align[j] ?? 'left' }} className="border-b border-line-strong px-3 py-2 font-medium">
                          <Inlines nodes={c} />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r, k) => (
                      <tr key={k}>
                        {r.map((c, j) => (
                          <td key={j} style={{ textAlign: b.align[j] }} className="border-b border-line px-3 py-2 align-top">
                            <Inlines nodes={c} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          case 'math':
            return <MathText key={i} tex={b.v} display />
          case 'code':
            return (
              <pre key={i} className="overflow-x-auto rounded-xl bg-fill p-3.5 font-mono text-[13px] leading-relaxed">
                <code>{b.v}</code>
              </pre>
            )
          case 'hr':
            return <hr key={i} className="border-line" />
        }
      })}
    </>
  )
}

/** Renders note text. Built from a parsed tree, so nothing typed into a note can inject markup. */
export function Markdown({ source }: { source: string }) {
  const blocks = useMemo(() => parseMarkdown(source), [source])
  if (blocks.length === 0) return <p className="text-muted">Nothing to preview yet.</p>
  return (
    <div className="flex flex-col gap-3 leading-relaxed">
      <Blocks blocks={blocks} />
    </div>
  )
}
