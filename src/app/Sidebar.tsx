import {
  CalendarDays,
  ChartColumn,
  Ellipsis,
  GraduationCap,
  House,
  Library,
  NotebookPen,
  Palette,
  Pencil,
  PencilLine,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  ShieldCheck,
} from 'lucide-react'
import { useEffect, useRef, useState, type ComponentType } from 'react'
import { Button, IconButton } from '@/components/ui/Button'
import { Dot } from '@/components/ui/Chip'
import { cn } from '@/lib/cn'
import { CLASSIC_NOTES } from '@/lib/flags'
import { navigate, type Route } from '@/lib/route'
import { useIsDesktop } from '@/lib/useMediaQuery'
import { SEARCH_INPUT_ID, SearchBox } from '@/app/SearchBox'
import { ThemesButton, ThemeSegmented, ThemeToggleButton } from '@/app/ThemeToggle'
import { Avatar } from '@/features/auth/Avatar'
import { NotificationBell } from '@/features/notifications/NotificationBell'
import { useAuthStore, useIsAdmin, useProfile } from '@/store/useAuthStore'
import { useLayoutStore } from '@/store/useLayoutStore'
import { useScheduleStore } from '@/store/scoped'
import { useUiStore } from '@/store/useUiStore'
import { SaveStatusLine } from '@/sync/SaveStatusLine'
import { useSyncStore } from '@/sync/useSyncStore'

interface Item {
  route: Route
  label: string
  short: string
  icon: ComponentType<{ className?: string }>
  /** On a phone this page lives under "More" instead of in the bottom bar. */
  more?: boolean
}

const MENU: Item[] = [
  { route: 'overview', label: 'Overview', short: 'Overview', icon: House },
  { route: 'schedule', label: 'Schedule', short: 'Schedule', icon: CalendarDays },
  { route: 'assignments', label: 'Tasks & Assignments', short: 'Tasks', icon: PencilLine },
  { route: 'grades', label: 'Grade & GPA Calculator', short: 'Grades', icon: ChartColumn, more: true },
  ...(CLASSIC_NOTES
    ? [
        { route: 'notes' as const, label: 'Notes', short: 'Notes', icon: NotebookPen, more: true },
        { route: 'library' as const, label: 'Library', short: 'Library', icon: Library, more: true },
      ]
    : [{ route: 'notebooks' as const, label: 'Notebook', short: 'Notebook', icon: NotebookPen, more: true }]),
]

/** Only shown to admins. The API enforces the role; this just hides a page others cannot use. */
const ADMIN_ITEM: Item = { route: 'admin', label: 'Admin', short: 'Admin', icon: ShieldCheck, more: true }


function SectionTitle({ children }: { children: string }) {
  return <h2 className="px-2 text-[11px] font-semibold tracking-[0.04em] text-faint uppercase">{children}</h2>
}

/** The name of a control in the compact rail, shown on hover and keyboard focus. The control keeps its own accessible name. */
function RailTip({ children }: { children: string }) {
  const me = useRef<HTMLSpanElement>(null)
  const [at, setAt] = useState<{ top: number; left: number } | null>(null)
  // Placed from the control's position and fixed to the window, so the scrolling middle of the panel cannot clip it.
  useEffect(() => {
    const host = me.current?.parentElement
    if (!host) return
    const show = () => {
      const r = host.getBoundingClientRect()
      setAt({ top: r.top + r.height / 2, left: r.right + 12 })
    }
    const hide = () => setAt(null)
    host.addEventListener('mouseenter', show)
    host.addEventListener('focusin', show)
    host.addEventListener('mouseleave', hide)
    host.addEventListener('focusout', hide)
    return () => {
      host.removeEventListener('mouseenter', show)
      host.removeEventListener('focusin', show)
      host.removeEventListener('mouseleave', hide)
      host.removeEventListener('focusout', hide)
    }
  }, [])
  return (
    <span
      ref={me}
      aria-hidden="true"
      style={at ?? undefined}
      className={cn('pointer-events-none fixed z-50 -translate-y-1/2 rounded-lg bg-ink px-2.5 py-1 text-xs font-medium whitespace-nowrap text-canvas shadow-pop', at ? 'animate-[fade-in_120ms_ease-out]' : 'hidden')}
    >
      {children}
    </span>
  )
}

/**
 * Desktop: a full-height translucent sidebar that is either full (with labels) or a compact rail
 * (icons only, names in tooltips). Tablet and phone: a header with search and courses, and the
 * menu becomes a bottom tab bar with the less-used pages under "More".
 * It is one tree on purpose, so search and links exist once in the page.
 */
export function Sidebar({ route, hidden = false }: { route: Route | null; hidden?: boolean }) {
  const courses = useScheduleStore((s) => s.courses)
  const openDialog = useUiStore((s) => s.openDialog)
  const taskCourse = useUiStore((s) => s.taskCourse)
  const setTaskCourse = useUiStore((s) => s.setTaskCourse)
  const user = useProfile()
  const menu = useIsAdmin() ? [...MENU, ADMIN_ITEM] : MENU
  const desktop = useIsDesktop()
  // Until an account's courses arrive, an empty list means "not here yet", not "none".
  const hasAccount = useAuthStore((s) => s.account !== null)
  const notReady = useSyncStore((s) => s.phase !== 'ready')
  const loading = hasAccount && notReady
  const collapsed = useLayoutStore((s) => s.sidebarCollapsed)
  const setCollapsed = useLayoutStore((s) => s.setSidebarCollapsed)
  // The saved choice only shapes the desktop sidebar. Phones always get the bottom bar.
  const rail = desktop && collapsed

  // No page is current on the "not found" screen: the marker hides instead of pointing at the wrong one.
  const found = menu.findIndex((m) => m.route === route)
  const activeIndex = Math.max(0, found)
  const bar = menu.filter((m) => !m.more)
  const moreItems = menu.filter((m) => m.more)
  const inMore = moreItems.some((m) => m.route === route)
  const barIndex = inMore ? bar.length : Math.max(0, bar.findIndex((m) => m.route === route))
  const marker = found >= 0

  // Open for one page only: moving to another page (a link, back or forward) closes it without an effect.
  const [moreAt, setMoreAt] = useState<Route | null>(null)
  const moreOpen = route !== null && moreAt === route
  const setMoreOpen = (open: boolean) => setMoreAt(open && route !== null ? route : null)
  const moreButton = useRef<HTMLButtonElement>(null)
  const moreSheet = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!moreOpen) return
    moreSheet.current?.querySelector<HTMLElement>('a, button')?.focus()
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (!moreSheet.current?.contains(t) && !moreButton.current?.contains(t)) setMoreAt(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setMoreAt(null)
      moreButton.current?.focus()
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [moreOpen])

  const expandAndSearch = () => {
    setCollapsed(false)
    // The search box only exists in the full sidebar: wait for it.
    window.setTimeout(() => document.getElementById(SEARCH_INPUT_ID)?.focus(), 60)
  }

  return (
    <aside
      aria-label="Sidebar"
      hidden={hidden}
      data-rail={rail}
      // The blur lives on ::before so the aside never becomes the containing block for the fixed tab bar.
      className="relative z-30 flex min-w-0 flex-col gap-4 px-4 pt-[max(16px,env(safe-area-inset-top))] pb-1 before:absolute before:inset-0 before:-z-10 before:content-[''] lg:sticky lg:top-4 lg:m-4 lg:mr-0 lg:h-[calc(100svh-2rem)] lg:gap-6 lg:rounded-3xl lg:border lg:border-line lg:px-3 lg:pt-5 lg:pb-3 lg:shadow-[0_10px_40px_rgb(0_0_0/0.08)] lg:before:rounded-[inherit] lg:before:bg-sidebar lg:before:backdrop-blur-2xl"
    >
      <div className="app-top flex items-center gap-2.5 lg:px-2">
        <span className="grid size-8 shrink-0 place-items-center rounded-[9px] bg-accent-fill text-on-accent shadow-thumb">
          <GraduationCap className="size-[18px]" aria-hidden="true" />
        </span>
        <span className={cn('rail-label flex-1 truncate text-[15px] font-semibold tracking-[-0.01em]')}>College Hub</span>
        {rail ? null : <NotificationBell />}
        {rail ? null : <ThemesButton />}
        <ThemeToggleButton className="lg:hidden" />
      </div>

      {/* Search, pages and courses scroll together when the window is short; the footer stays put. */}
      <div className="flex flex-col gap-4 max-lg:contents lg:min-h-0 lg:flex-1 lg:gap-6 lg:overflow-x-hidden lg:overflow-y-auto lg:overscroll-contain">
      {rail ? (
        <div className="relative max-lg:hidden">
          <IconButton label="Search" onClick={expandAndSearch} className="group/tip">
            <Search className="size-[17px]" aria-hidden="true" />
            <RailTip>Search</RailTip>
          </IconButton>
        </div>
      ) : (
        <div className="app-top">
          <SearchBox />
        </div>
      )}

      <nav
        aria-label="Main menu"
        className="mobile-nav max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-40 max-lg:border-t max-lg:border-line max-lg:bg-sidebar max-lg:pb-[env(safe-area-inset-bottom)] max-lg:backdrop-blur-2xl max-lg:backdrop-saturate-150 max-lg:transition-transform max-lg:duration-200"
      >
        <h2 className="sr-only">Menu</h2>
        <div
          className="relative flex lg:flex-col lg:gap-px"
          style={{ '--i': activeIndex, '--b': barIndex, '--n': bar.length + 1 } as React.CSSProperties}
        >
          {/* The active marker slides between pages: a bar over the tab on a phone, a soft highlight in the sidebar. */}
          {menu.some((m) => m.route === route) ? (
          <span
            aria-hidden="true"
            className={cn('pointer-events-none absolute transition-[transform,opacity] duration-[290ms] ease-(--ease-apple) max-lg:top-0 max-lg:left-0 max-lg:flex max-lg:h-0.5 max-lg:w-[calc(100%/var(--n))] max-lg:justify-center max-lg:translate-x-[calc(var(--b)*100%)] lg:inset-x-0 lg:top-0 lg:h-8 lg:translate-y-[calc(var(--i)*33px)]', !marker && 'opacity-0')}
          >
            <i className="block max-lg:h-full max-lg:w-9 max-lg:rounded-full max-lg:bg-accent-fill lg:size-full lg:rounded-xl lg:bg-fill-strong" />
          </span>
          ) : null}
          {menu.map(({ route: r, label, short, icon: Icon, more }) => {
            const active = route === r
            return (
              <a
                key={r}
                href={`#${r}`}
                aria-label={label}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'group/tip relative flex items-center transition-colors duration-150',
                  // Pages under "More" are not in the bottom bar.
                  more && 'max-lg:hidden',
                  // Tab bar
                  'max-lg:h-[58px] max-lg:flex-1 max-lg:flex-col max-lg:justify-center max-lg:gap-1 max-lg:text-[10px] max-lg:font-medium',
                  active ? 'max-lg:text-accent' : 'max-lg:text-faint',
                  // Sidebar list. The icon stays put when the labels fade, so the rail is the same list, narrower.
                  'lg:h-8 lg:gap-2.5 lg:rounded-xl lg:px-[15px] lg:text-[13.5px]',
                  active ? 'lg:font-medium lg:text-ink' : 'lg:text-ink/80 lg:hover:bg-fill',
                )}
              >
                <Icon className={cn('size-[22px] shrink-0 lg:size-[17px]', 'lg:text-accent')} />
                <span className="lg:hidden">{short}</span>
                <span className="rail-label truncate max-lg:hidden">{label}</span>
                {rail ? <RailTip>{label}</RailTip> : null}
              </a>
            )
          })}
          <button
            ref={moreButton}
            type="button"
            aria-label="More"
            aria-expanded={moreOpen}
            aria-controls="more-menu"
            aria-haspopup="true"
            onClick={() => setMoreOpen(!moreOpen)}
            className={cn(
              'motion-press flex h-[58px] flex-1 cursor-pointer flex-col items-center justify-center gap-1 text-[10px] font-medium transition-[color,transform] duration-150 active:scale-95 lg:hidden',
              inMore || moreOpen ? 'text-accent' : 'text-faint',
            )}
          >
            <Ellipsis className="size-[22px]" aria-hidden="true" />
            More
          </button>
          {moreOpen ? (
            <div
              ref={moreSheet}
              id="more-menu"
              aria-label="More pages"
              className="absolute right-3 bottom-[calc(100%+10px)] z-50 w-56 origin-bottom-right animate-[pop-in_210ms_ease-out] rounded-2xl border border-line bg-raised p-1.5 shadow-pop lg:hidden"
            >
              {moreItems.map(({ route: r, label, short, icon: Icon }) => (
                <a
                  key={r}
                  href={`#${r}`}
                  aria-current={route === r ? 'page' : undefined}
                  onClick={() => setMoreOpen(false)}
                  className={cn(
                    'flex h-12 items-center gap-3 rounded-xl px-3 text-[15px] font-medium transition-colors active:bg-fill-strong',
                    route === r ? 'bg-fill-strong text-ink' : 'text-ink/85 hover:bg-fill',
                  )}
                  title={label}
                >
                  <Icon className="size-5 text-accent" />
                  {short}
                </a>
              ))}
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false)
                  openDialog({ type: 'settings' })
                }}
                className="flex h-12 w-full cursor-pointer items-center gap-3 rounded-xl px-3 text-left text-[15px] font-medium text-ink/85 transition-colors hover:bg-fill active:bg-fill-strong"
              >
                <Settings className="size-5 text-accent" aria-hidden="true" />
                Settings
              </button>
            </div>
          ) : null}
        </div>
      </nav>

      <section aria-label="Courses" className="app-top flex flex-col gap-1.5">
        {rail ? (
          <div className="flex flex-col items-center gap-1 py-0.5 max-lg:hidden">
            {courses.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-label={`Show tasks for ${c.code}`}
                onClick={() => {
                  setTaskCourse(c.id)
                  navigate('assignments')
                }}
                className={cn('group/tip relative grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg transition-colors hover:bg-fill', route === 'assignments' && taskCourse === c.id && 'bg-fill')}
              >
                <Dot color={c.color} />
                <RailTip>{c.code}</RailTip>
              </button>
            ))}
            <IconButton label="Add course" onClick={() => openDialog({ type: 'course' })}>
              <Plus className="size-4" aria-hidden="true" />
            </IconButton>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between max-lg:hidden">
              <SectionTitle>Courses</SectionTitle>
              <IconButton label="Add course" onClick={() => openDialog({ type: 'course' })}>
                <Plus className="size-4" aria-hidden="true" />
              </IconButton>
            </div>
            <div className="flex min-h-0 gap-1.5 max-lg:-mx-4 max-lg:overflow-x-auto max-lg:px-4 max-lg:pb-1 max-lg:[scrollbar-width:none] lg:flex-col lg:gap-px">
              {courses.length === 0 ? (
                loading ? null : <p className="px-2 py-1.5 text-[13px] text-faint max-lg:hidden">No courses yet. Use the plus button to add one.</p>
              ) : (
                courses.map((c) => {
                  const active = route === 'assignments' && taskCourse === c.id
                  return (
                    <div
                      key={c.id}
                      className={cn(
                        'group flex shrink-0 items-center transition-colors',
                        'max-lg:rounded-full max-lg:border max-lg:border-line max-lg:bg-surface',
                        'lg:rounded-xl lg:hover:bg-fill',
                        active && 'lg:bg-fill',
                      )}
                    >
                      <button
                        type="button"
                        title={`Show tasks for ${c.code}`}
                        onClick={() => {
                          setTaskCourse(c.id)
                          navigate('assignments')
                        }}
                        className={cn(
                          'flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left text-[13.5px]',
                          'max-lg:px-3 max-lg:py-2 max-lg:text-[13px] max-lg:font-medium',
                          'lg:h-8 lg:pr-1 lg:pl-2.5',
                          active ? 'text-ink' : 'text-ink/80 hover:text-ink',
                        )}
                      >
                        <Dot color={c.color} />
                        <span className="truncate">
                          {c.code}
                          <span className="text-muted max-lg:hidden">{c.name ? ` ${c.name}` : ''}</span>
                        </span>
                      </button>
                      <IconButton
                        label={`Edit ${c.code}`}
                        onClick={() => openDialog({ type: 'course', id: c.id })}
                        className="mr-0.5 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 max-lg:hidden pointer-coarse:opacity-100"
                      >
                        <Pencil className="size-3.5" aria-hidden="true" />
                      </IconButton>
                    </div>
                  )
                })
              )}
              <button
                type="button"
                onClick={() => openDialog({ type: 'course' })}
                className="flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-dashed border-line-strong px-3 py-2 text-[13px] font-medium text-muted hover:text-ink lg:hidden"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                Course
              </button>
            </div>
          </>
        )}
      </section>
      </div>

      <div className={cn('flex flex-col gap-2.5 border-t border-line pt-3 max-lg:hidden', rail ? 'items-center' : 'px-1')}>
        {rail ? (
          <>
            <button
              type="button"
              aria-label="Themes"
              aria-haspopup="dialog"
              onClick={useUiStore.getState().openAppearance}
              className="group/tip motion-press relative grid size-10 cursor-pointer place-items-center rounded-lg text-muted transition-[background-color,color,transform] hover:bg-fill-strong hover:text-ink active:scale-95"
            >
              <Palette className="size-[18px]" aria-hidden="true" />
              <RailTip>Themes</RailTip>
            </button>
            <ThemeToggleButton />
            <button
              type="button"
              aria-label="Your data"
              onClick={() => openDialog({ type: 'settings' })}
              className="group/tip motion-press relative grid size-10 cursor-pointer place-items-center rounded-lg text-muted transition-[background-color,color,transform] hover:bg-fill-strong hover:text-ink active:scale-95"
            >
              <Settings className="size-[18px]" aria-hidden="true" />
              <RailTip>{user ? `${user.name}: Your data` : 'Your data'}</RailTip>
            </button>
          </>
        ) : (
          <>
            <ThemeSegmented />
            <div className="flex items-center justify-between gap-2 text-xs text-muted">
              <span className="flex min-w-0 items-center gap-2 pl-0.5" title={user ? user.email : 'Not signed in'}>
                <Avatar user={user} className="size-6" />
                <span className="min-w-0">
                  <span className="block truncate font-medium text-ink">{user ? user.name : 'Guest'}</span>
                  <SaveStatusLine />
                </span>
              </span>
              <Button size="sm" variant="subtle" onClick={() => openDialog({ type: 'settings' })}>
                Your data
              </Button>
            </div>
          </>
        )}
        {/* Always the last control, at the bottom left, so it is where you left it. */}
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={() => setCollapsed(!collapsed)}
          className={cn(
            'group/tip motion-press relative flex h-8 cursor-pointer items-center gap-2.5 self-stretch rounded-lg px-[15px] text-[13px] font-medium text-muted transition-[background-color,color,transform] hover:bg-fill-strong hover:text-ink active:scale-[0.98]',
            rail && 'h-10 self-center px-[15px]',
          )}
        >
          {collapsed ? <PanelLeftOpen className="size-[17px] shrink-0" aria-hidden="true" /> : <PanelLeftClose className="size-[17px] shrink-0" aria-hidden="true" />}
          <span className={cn('rail-label truncate', rail && 'hidden')}>Collapse</span>
          {rail ? <RailTip>Expand sidebar</RailTip> : null}
        </button>
      </div>
    </aside>
  )
}
