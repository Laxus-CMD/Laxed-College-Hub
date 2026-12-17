import { LoaderCircle } from 'lucide-react'
import type { ButtonHTMLAttributes, Ref } from 'react'
import { cn } from '@/lib/cn'

type Variant = 'tinted' | 'text' | 'primary' | 'ghost' | 'danger' | 'destructive' | 'subtle'
type Size = 'lg' | 'md' | 'sm'

const VARIANTS: Record<Variant, string> = {
  tinted: 'text-accent bg-accent/10 hover:bg-accent/15',
  text: 'text-accent hover:bg-accent/10',
  primary: 'bg-accent-fill text-on-accent hover:bg-accent-hover',
  ghost: 'bg-fill text-ink hover:bg-fill-strong',
  danger: 'bg-bad/10 text-bad hover:bg-bad/15',
  /** Solid red, for the second click of a confirm. */
  destructive: 'bg-bad text-white hover:bg-bad/90',
  subtle: 'text-muted hover:bg-fill hover:text-ink',
}

const SIZES: Record<Size, string> = {
  /** 44 px tall: the one main action on a screen, easy to reach on a phone. */
  lg: 'h-11 px-6 text-[15px]',
  md: 'h-9 px-4 text-sm pointer-coarse:h-10',
  sm: 'h-8 px-3 text-[13px] pointer-coarse:h-9',
}

/**
 * A little personality for the actions a student comes here to do: the icon lifts on hover
 * (devices with a hover only) and dips on press, and the press leaves a soft accent ring that
 * fades. Moving parts are only the icon; the ring is a shadow, so layout never shifts.
 */
const LIVELY =
  '[&>svg]:transition-transform [&>svg]:duration-200 [&>svg]:ease-(--ease-spring) hover:[&>svg]:-translate-y-px hover:[&>svg]:scale-110 active:[&>svg]:scale-90 shadow-[0_0_0_0_transparent] active:shadow-[0_0_0_4px_color-mix(in_srgb,var(--color-accent-fill)_24%,transparent)]'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  ref?: Ref<HTMLButtonElement>
  variant?: Variant
  size?: Size
  /** Give a main action that is not `primary` (such as Import) the same lively icon and press ring. */
  lively?: boolean
  pending?: boolean
}

export function Button({ variant = 'ghost', size = 'md', pending, children, lively, className, type = 'button', ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'motion-press inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full font-medium whitespace-nowrap transition-[background-color,color,transform,box-shadow] duration-[260ms] ease-out select-none active:scale-[0.98] active:duration-75 disabled:pointer-events-none disabled:opacity-40',
        pending && 'relative',
        VARIANTS[variant],
        SIZES[size],
        (variant === 'primary' || lively) && LIVELY,
        className,
      )}
      {...props}
      aria-busy={pending || props['aria-busy']}
      disabled={pending || props.disabled}
    >
      {pending ? (
        <>
          <span className="invisible inline-flex items-center gap-1.5" aria-hidden="true">
            {children}
          </span>
          <span className="absolute inset-0 grid place-items-center">
            <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" />
          </span>
          <span className="sr-only">{children}</span>
        </>
      ) : (
        children
      )}
    </button>
  )
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  ref?: Ref<HTMLButtonElement>
  label: string
}

export function IconButton({ label, className, type = 'button', children, ...props }: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        'motion-press grid size-8 shrink-0 cursor-pointer place-items-center rounded-full text-muted transition-[background-color,color,transform] duration-150 hover:bg-fill-strong hover:text-ink active:scale-95 disabled:pointer-events-none disabled:opacity-40 pointer-coarse:size-10',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  )
}
