import { navigate } from '@/lib/route'
import { cn } from '@/lib/cn'

const PLACES = [
  { at: 'notes', label: 'Notes' },
  { at: 'notebooks', label: 'Notebooks' },
] as const

/** The two halves of the Notebook: typed notes in a list, and notebooks and whiteboards in folders. */
export function PlaceTabs({ at }: { at: 'notes' | 'notebooks' }) {
  return (
    <nav aria-label="Notebook" className="flex w-fit rounded-[12px] bg-fill p-[3px]">
      {PLACES.map((p) => (
        <a
          key={p.at}
          href={`#${p.at}`}
          aria-current={at === p.at ? 'page' : undefined}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey) return
            e.preventDefault()
            navigate(p.at)
          }}
          className={cn('rounded-[9px] px-3.5 py-1 text-[13px] font-medium transition-colors duration-200 pointer-coarse:py-2', at === p.at ? 'bg-thumb text-ink shadow-thumb' : 'text-muted hover:text-ink')}
        >
          {p.label}
        </a>
      ))}
    </nav>
  )
}
