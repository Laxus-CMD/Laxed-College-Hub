import { Check } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/cn'

/**
 * A round checkbox. Hovering shows a faint check; completing fills it, draws the check and
 * sends out one soft ring. Both only play when the box actually becomes checked (not for a task
 * that is already done when it appears), so the feedback follows the confirmed change.
 * Motion turns off with the system's reduced-motion setting (src/index.css).
 */
export function CheckButton({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  const was = useRef(checked)
  const [ring, setRing] = useState(0)
  useEffect(() => {
    if (checked && !was.current) setRing((n) => n + 1)
    was.current = checked
  }, [checked])

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={cn(
        'motion-press group/check relative grid size-[22px] shrink-0 cursor-pointer place-items-center rounded-full border-[1.5px] transition-[background-color,border-color,transform] duration-200 ease-(--ease-apple) active:scale-90 before:absolute before:-inset-2.5 before:rounded-full pointer-coarse:size-6',
        checked ? 'border-accent-fill bg-accent-fill text-on-accent' : 'border-line-strong text-accent hover:border-accent',
      )}
    >
      {ring > 0 ? (
        <span key={ring} aria-hidden="true" className="pointer-events-none absolute -inset-px rounded-full border-2 border-accent-fill animate-[check-burst_580ms_ease-out_both]" />
      ) : null}
      <Check
        className={cn(
          'size-3.5 transition-[opacity,transform] duration-[390ms] ease-(--ease-spring) [&_path]:[stroke-dasharray:24] [&_path]:transition-[stroke-dashoffset] [&_path]:duration-[390ms] [&_path]:ease-out',
          checked
            ? 'scale-100 opacity-100 [&_path]:[stroke-dashoffset:0]'
            : 'scale-50 opacity-0 group-hover/check:scale-90 group-hover/check:opacity-40 [&_path]:[stroke-dashoffset:24] group-hover/check:[&_path]:[stroke-dashoffset:0]',
        )}
        strokeWidth={3}
        aria-hidden="true"
      />
    </button>
  )
}
