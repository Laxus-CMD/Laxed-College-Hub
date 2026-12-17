import { Check } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { cn } from '@/lib/cn'
import './grades.css'

export interface Goal {
  grade: number
  min: number
  /** Already earned whatever comes next, still possible, or no longer. */
  state: 'safe' | 'open' | 'gone'
}

const inside = (n: number) => Math.min(100, Math.max(0, n))

/** Room for one name under the track, in px: about 17 for the widest and a gap. */
const LABEL = 21

/** The cutoffs whose names fit. The one wanted is always named; any other gives way when it is too close to the last. */
function withRoom(marks: Goal[], target: number, room: number): Goal[] {
  const out: Goal[] = []
  for (const g of marks) {
    const before = out.at(-1)
    if (before && g.min - before.min < room) {
      if (g.grade !== target) continue
      out.pop()
    }
    out.push(g)
  }
  return out
}

/**
 * The whole course on one line, 0 to 100%. Solid is earned, striped is still open, and the plain end is gone.
 * So the final grade lands somewhere in the stripes, and the cutoffs show what that would be.
 */
export function GradeTrack({ floor, ceiling, now, tryout, goals, target, label }: { floor: number; ceiling: number; now: number | null; tryout: number | null; goals: Goal[]; target: number; label: string }) {
  const marks = [...goals].sort((a, b) => a.min - b.min)
  const track = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(640)
  useLayoutEffect(() => {
    const el = track.current
    if (!el) return
    const measure = () => setWidth(el.clientWidth || 640)
    measure()
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    watch?.observe(el)
    return () => watch?.disconnect()
  }, [])
  // A short track, as on a phone, names only whole grades and the one wanted.
  const named = withRoom(width < 480 ? marks.filter((g) => g.grade % 1 === 0 || g.grade === target) : marks, target, (LABEL / width) * 100)
  const wanted = goals.find((g) => g.grade === target)
  const marker = tryout ?? now
  return (
    <div ref={track} role="img" aria-label={label} className="relative pt-2 pb-6">
      <div className="relative h-3 overflow-hidden rounded-full bg-fill-strong">
        <i className="open-work glide absolute inset-y-0 left-0" style={{ width: `${inside(ceiling)}%` }} />
        <i className="glide absolute inset-y-0 left-0 bg-accent-fill" style={{ width: `${inside(floor)}%` }} />
        {marks.map((g) => (
          <i key={g.grade} className="glide absolute inset-y-0 w-0.5 -translate-x-1/2 bg-surface" style={{ left: `${inside(g.min)}%` }} />
        ))}
      </div>
      {wanted ? <i className="glide absolute top-0 h-7 w-[3px] -translate-x-1/2 rounded-full bg-ink ring-2 ring-surface" style={{ left: `${inside(wanted.min)}%` }} /> : null}
      {tryout !== null && now !== null ? <i className="glide absolute top-2 size-3 -translate-x-1/2 rounded-full border-2 border-accent-fill bg-surface" style={{ left: `${inside(now)}%` }} /> : null}
      {marker !== null ? (
        <i className="glide absolute top-[3px] size-[22px] -translate-x-1/2 rounded-full border-[5px] border-accent-fill bg-surface shadow-thumb ring-2 ring-surface" style={{ left: `${inside(marker)}%` }} />
      ) : null}
      {named.map((g) => (
        <span
          key={g.grade}
          className={cn(
            'glide absolute bottom-0 -translate-x-1/2 text-[11px] leading-none tabular-nums',
            g.grade === target ? 'font-semibold text-ink' : 'text-muted',
          )}
          style={{ left: `${inside(g.min)}%` }}
        >
          {g.grade.toFixed(1)}
        </span>
      ))}
    </div>
  )
}

const STATE = { safe: 'secured', open: '', gone: 'out of reach' }

/** The grade a student is after, all of them in view with what each takes. */
export function GoalPicker({ goals, value, onChange }: { goals: Goal[]; value: number; onChange: (grade: number) => void }) {
  const name = useId()
  const list = [...goals].sort((a, b) => a.grade - b.grade)
  const at = list.findIndex((g) => g.grade === value)
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className="mb-2 p-0 text-[13px] text-muted">Grade I want</legend>
      <div className="relative grid rounded-[14px] bg-fill p-1" style={{ gridTemplateColumns: `repeat(${list.length}, minmax(0, 1fr))` }}>
        {at >= 0 ? (
          <i
            aria-hidden="true"
            className="glide absolute inset-y-1 left-1 rounded-[10px] bg-thumb shadow-thumb"
            style={{ width: `calc((100% - 8px) / ${list.length})`, transform: `translateX(${at * 100}%)` }}
          />
        ) : null}
        {list.map((g) => (
          <label key={g.grade} className="relative min-w-0 cursor-pointer">
            <input
              type="radio"
              name={name}
              checked={g.grade === value}
              onChange={() => onChange(g.grade)}
              aria-label={[`${g.grade.toFixed(1)}, ${g.min}% and up`, STATE[g.state]].filter(Boolean).join(', ')}
              className="peer absolute inset-0 m-0 cursor-pointer opacity-0"
            />
            <span
              aria-hidden="true"
              className={cn(
                'flex h-12 flex-col items-center justify-center rounded-[10px] transition-colors duration-150 peer-focus-visible:outline-2 peer-focus-visible:outline-accent',
                g.grade === value ? 'text-ink' : 'text-muted hover:text-ink',
              )}
            >
              <span className={cn('text-[15px] leading-tight font-semibold tabular-nums', g.state === 'gone' && 'line-through decoration-1')}>{g.grade.toFixed(1)}</span>
              {g.state === 'safe' ? <Check className="size-3.5 text-accent" strokeWidth={3} /> : <span className="text-[11px] leading-tight tabular-nums">{g.min}%</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
