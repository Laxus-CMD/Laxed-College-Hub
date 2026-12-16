import { useMemo } from 'react'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { cn } from '@/lib/cn'
import { openNote } from '@/lib/route'
import { trashNote } from '@/store/actions'
import { useNoteStore } from '@/store/useNoteStore'
import { useUiStore } from '@/store/useUiStore'
import { diffLines } from './diff'

/** The two versions of a note that was edited in two places. Nothing is thrown away: the one not kept goes to Trash. */
export function Compare({ mineId, theirsId, onClose }: { mineId: string; theirsId: string; onClose: () => void }) {
  const mine = useNoteStore((s) => s.notes.find((n) => n.id === mineId))
  const theirs = useNoteStore((s) => s.notes.find((n) => n.id === theirsId))
  const settle = useUiStore((s) => s.settleConflict)
  const lines = useMemo(() => (mine && theirs ? diffLines(mine.body, theirs.body) : []), [mine, theirs])
  if (!mine || !theirs) return null
  const keep = (id: string, drop: string | null) => {
    settle(mineId)
    onClose()
    if (drop) {
      openNote(id)
      trashNote(drop)
    }
  }
  return (
    <Dialog title="Two versions" wide onClose={onClose}>
      <p className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-muted">
        <span className="flex items-center gap-1.5">
          <i className="h-3 w-1 rounded-full bg-good" /> Only on this device
        </span>
        <span className="flex items-center gap-1.5">
          <i className="h-3 w-1 rounded-full bg-warn" /> Only on the other device
        </span>
      </p>
      <div className="max-h-[50dvh] overflow-y-auto rounded-xl bg-fill py-2 text-sm leading-relaxed">
        {lines.map((l, i) => (
          <p key={i} className={cn('min-h-[1.6em] border-l-4 border-transparent px-3 break-words whitespace-pre-wrap', l.side === 'mine' && 'border-good bg-good/10', l.side === 'theirs' && 'border-warn bg-warn/10')}>
            {l.side === 'both' ? null : <span className="sr-only">{l.side === 'mine' ? 'This device: ' : 'Other device: '}</span>}
            {l.text}
          </p>
        ))}
      </div>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <Button onClick={() => keep(theirsId, mineId)}>Keep the other</Button>
        <Button onClick={() => keep(mineId, theirsId)}>Keep this one</Button>
        <Button variant="primary" onClick={() => keep(mineId, null)}>
          Keep both
        </Button>
      </div>
    </Dialog>
  )
}
