import { X } from 'lucide-react'
import { useId, useRef } from 'react'
import { ThemeSegmented } from '@/app/ThemeToggle'
import { closeOnPress, useModalFocus } from '@/components/ui/useModalFocus'
import { THEMES, themeId, type ThemeId } from '@/lib/themes'
import { useResolvedMode, useThemeStore } from '@/store/useThemeStore'
import { useUiStore } from '@/store/useUiStore'

/**
 * A tiny app window drawn in one theme. `data-theme` scopes that theme's palette to this element,
 * so it always shows the real colors. It must only use the palette variables, not the app's tokens.
 */
function ThemeThumbnail({ theme }: { theme: ThemeId }) {
  return (
    <span
      data-theme={theme}
      aria-hidden="true"
      className="relative block aspect-[8/5] w-full text-left overflow-hidden rounded-[10px] border border-(--border-default) bg-(--bg-page)"
    >
      <span className="absolute inset-y-0 left-0 flex w-[28%] flex-col gap-[5px] border-r border-(--border-default) bg-(--bg-sidebar) px-[4%] pt-2">
        <span className="mb-1 flex gap-[3px]">
          <i className="size-[5px] rounded-full bg-[#ff5f57]" />
          <i className="size-[5px] rounded-full bg-[#febc2e]" />
          <i className="size-[5px] rounded-full bg-[#28c840]" />
        </span>
        <i className="flex h-[9px] items-center rounded-[3px] bg-(--bg-selected) px-[3px]">
          <i className="h-[3px] w-3/5 rounded-full bg-(--text-primary)" />
        </i>
        <i className="h-[4px] w-4/5 rounded-full bg-(--text-muted) opacity-50" />
        <i className="h-[4px] w-3/5 rounded-full bg-(--text-muted) opacity-50" />
      </span>
      <span className="absolute inset-y-0 right-0 left-[28%] flex flex-col gap-[7px] p-2">
        <span className="flex items-center justify-between">
          <span className="text-[11px] leading-none font-semibold tracking-[-0.01em] text-(--text-primary)">Aa</span>
          <span className="flex h-[9px] w-[34px] rounded-full bg-(--bg-subtle) p-px">
            <i className="w-1/2 rounded-full bg-(--bg-thumb)" />
          </span>
        </span>
        <span className="flex flex-1 flex-col justify-between rounded-[7px] border border-(--border-default) bg-(--bg-surface) p-[7px]">
          <span className="flex flex-col gap-1">
            <i className="h-[4px] w-4/5 rounded-full bg-(--text-primary)" />
            <i className="h-[4px] w-3/5 rounded-full bg-(--text-muted)" />
          </span>
          <span className="flex items-center justify-between">
            <span className="grid h-[13px] w-[38px] place-items-center rounded-full bg-(--accent-primary)">
              <i className="h-[3px] w-[18px] rounded-full bg-(--accent-contrast)" />
            </span>
            <i className="h-[13px] w-[26px] rounded-[4px] border border-(--border-default) bg-(--bg-raised)" />
          </span>
        </span>
      </span>
    </span>
  )
}

/** Red closes. The other two are there for the look, gray like in any macOS window that cannot do them. */
function TrafficLights({ onClose }: { onClose: () => void }) {
  return (
    <div className="group/lights flex items-center">
      {/* The button is bigger than the dot, so it is easy to hit. */}
      <button type="button" aria-label="Close" title="Close" onClick={onClose} className="grid size-7 cursor-pointer place-items-center rounded-full">
        <span className="grid size-3 place-items-center rounded-full bg-[#ff5f57] shadow-[inset_0_0_0_0.5px_rgb(0_0_0/0.2)] active:brightness-90">
          <X
            className="size-2 text-black/60 opacity-0 transition-opacity group-hover/lights:opacity-100 pointer-coarse:opacity-100"
            strokeWidth={4}
            aria-hidden="true"
          />
        </span>
      </button>
      <span aria-hidden="true" className="flex gap-2">
        <i className="size-3 rounded-full bg-ink/15" />
        <i className="size-3 rounded-full bg-ink/15" />
      </span>
    </div>
  )
}

function AppearanceWindow({ onClose }: { onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const group = useId()
  const family = useThemeStore((s) => s.family)
  const setFamily = useThemeStore((s) => s.setFamily)
  const mode = useResolvedMode()
  const onKeyDown = useModalFocus(panel, onClose)
  const chosen = THEMES.find((t) => t.id === family) ?? THEMES[0]

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" onKeyDown={onKeyDown}>
      <div
        data-testid="appearance-backdrop"
        className="absolute inset-0 animate-[fade-in_180ms_ease-out] bg-black/20 dark:bg-black/45"
        onMouseDown={closeOnPress(onClose)}
        aria-hidden="true"
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative flex max-h-full w-full max-w-[460px] animate-[window-in_360ms_var(--ease-spring)] flex-col overflow-hidden rounded-[18px] border border-line-strong/60 bg-surface/75 shadow-window backdrop-blur-[24px] backdrop-saturate-150 outline-none"
      >
        <header className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-b border-line-strong/50 py-2 pr-2.5 pl-2">
          <TrafficLights onClose={onClose} />
          <h2 id={titleId} className="text-[13px] font-semibold tracking-[-0.005em]">
            Appearance
          </h2>
          <ThemeSegmented showLabels="wide" className="justify-self-end" />
        </header>
        <div className="min-h-0 overflow-y-auto p-5 sm:p-6">
          {/* One theme to look at. The rest are a row of dots, and the app behind follows each choice. */}
          <div className="mx-auto max-w-[320px]">
            <ThemeThumbnail theme={themeId(family, mode)} />
          </div>
          <p className="mt-4 text-center" aria-hidden="true">
            <span className="block text-[15px] leading-tight font-semibold tracking-[-0.01em]">{chosen.name}</span>
            <span className="mt-0.5 block text-[13px] text-muted">{chosen[mode]}</span>
          </p>
          <fieldset className="m-0 mt-4 border-0 p-0">
            <legend className="sr-only">Theme</legend>
            <div className="mx-auto flex max-w-[396px] flex-wrap justify-center max-sm:max-w-[220px]">
              {THEMES.map((t) => (
                <label key={t.id} title={t.name} className="relative grid size-11 cursor-pointer place-items-center">
                  <input
                    type="radio"
                    name={group}
                    value={t.id}
                    checked={t.id === family}
                    data-autofocus={t.id === family ? '' : undefined}
                    onChange={() => setFamily(t.id)}
                    className="peer absolute inset-0 m-0 cursor-pointer opacity-0"
                    aria-label={`${t.name}, ${t[mode]}`}
                  />
                  {/* The theme's own sidebar and accent, from the same palette the app uses. */}
                  <span
                    data-theme={themeId(t.id, mode)}
                    aria-hidden="true"
                    className="size-7 rounded-full border border-(--border-default) bg-[linear-gradient(135deg,var(--bg-selected)_50%,var(--accent-primary)_50%)] outline-2 outline-offset-2 outline-transparent transition-[outline-color,scale] duration-200 ease-(--ease-spring) peer-checked:scale-110 peer-checked:outline-(--accent-primary) peer-hover:scale-110 peer-active:scale-95 peer-focus-visible:outline-4"
                  />
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      </div>
    </div>
  )
}

/** Shows the Appearance window when it is open, over whatever else is on screen. */
export function AppearanceHost() {
  const open = useUiStore((s) => s.appearanceOpen)
  const close = useUiStore((s) => s.closeAppearance)
  return open ? <AppearanceWindow onClose={close} /> : null
}
