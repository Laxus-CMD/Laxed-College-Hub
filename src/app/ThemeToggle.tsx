import { Monitor, Moon, Palette, Sun } from 'lucide-react'
import type { ComponentType } from 'react'
import { IconButton } from '@/components/ui/Button'
import { cn } from '@/lib/cn'
import { changeThemeMode } from '@/lib/themeTransition'
import type { ModePreference } from '@/lib/themes'
import { useResolvedMode, useThemeStore } from '@/store/useThemeStore'
import { useUiStore } from '@/store/useUiStore'

const OPTIONS: { value: ModePreference; label: string; icon: ComponentType<{ className?: string }> }[] = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
]

/** Light, Dark or System, as a segmented control. "wide" shows the labels where there is room. */
export function ThemeSegmented({ showLabels = false, className }: { showLabels?: boolean | 'wide'; className?: string }) {
  const theme = useThemeStore((s) => s.theme)
  return (
    <div role="radiogroup" aria-label="Light or dark" className={cn('flex gap-0.5 rounded-xl bg-fill-strong p-0.5', className)}>
      {OPTIONS.map(({ value, label, icon: Icon }) => {
        const active = theme === value
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={showLabels === true ? undefined : label}
            title={label}
            onClick={(e) => changeThemeMode(value, e.currentTarget)}
            className={cn(
              'flex h-7 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[10px] px-2.5 text-[13px] font-medium transition-[background-color,color,box-shadow] duration-200',
              active ? 'bg-thumb text-ink shadow-thumb' : 'text-muted hover:text-ink',
            )}
          >
            <Icon className="size-[15px]" aria-hidden="true" />
            {showLabels ? <span className={cn(showLabels === 'wide' && 'max-sm:hidden')}>{label}</span> : null}
          </button>
        )
      })}
    </div>
  )
}

/**
 * One tap flips between light and dark. The new theme flows out from this button, and the sun
 * and moon turn into each other. Both icons stay mounted so the swap is a transform and a fade.
 */
export function ThemeToggleButton({ className }: { className?: string }) {
  const resolved = useResolvedMode()
  const next = resolved === 'dark' ? 'light' : 'dark'
  const dark = resolved === 'dark'
  const icon = 'col-start-1 row-start-1 size-[18px] transition-[opacity,transform] duration-[390ms] ease-(--ease-spring)'
  return (
    <IconButton label={`Switch to ${next} mode`} onClick={(e) => changeThemeMode(next, e.currentTarget)} className={className}>
      <Sun className={cn(icon, dark ? 'scale-100 rotate-0 opacity-100' : 'scale-50 rotate-90 opacity-0')} aria-hidden="true" />
      <Moon className={cn(icon, dark ? 'scale-50 -rotate-90 opacity-0' : 'scale-100 rotate-0 opacity-100')} aria-hidden="true" />
    </IconButton>
  )
}

/** Opens the Appearance window. */
export function ThemesButton({ className }: { className?: string }) {
  const openAppearance = useUiStore((s) => s.openAppearance)
  return (
    <IconButton label="Themes" aria-haspopup="dialog" onClick={openAppearance} className={className}>
      <Palette className="size-[18px]" aria-hidden="true" />
    </IconButton>
  )
}
