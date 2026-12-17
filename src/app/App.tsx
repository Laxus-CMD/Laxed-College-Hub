import { lazy, Suspense, useEffect, useLayoutEffect } from 'react'
import {TermBar} from '@/terms/TermBar'
import {useTerm} from '@/store/terms'
import { AppearanceHost } from '@/app/AppearanceWindow'
import { DialogHost } from '@/app/DialogHost'
import { ErrorBoundary, NotFoundPage, SectionFallback } from '@/app/ErrorScreens'
import OverviewPage from '@/app/OverviewPage'
import { NotebookSkeleton, PageSkeleton } from '@/app/PageSkeletons'
import { SEARCH_INPUT_ID } from '@/app/SearchBox'
import { Sidebar } from '@/app/Sidebar'
import { ToastHost } from '@/app/ToastHost'
import { cn } from '@/lib/cn'
import { CLASSIC_NOTES } from '@/lib/flags'
import { useCourseId, useDocId, useNotFound, useRoute, type Route } from '@/lib/route'
import { useKeyboardOpen } from '@/lib/useKeyboardOpen'
import { useIsDesktop } from '@/lib/useMediaQuery'
import AssignmentsPage from '@/features/assignments/AssignmentsPage'
import AdminPage from '@/features/admin/AdminPage'
import { accountsApi, ApiError } from '@/features/auth/api'
import LoginPage from '@/features/auth/LoginPage'
import GradesPage from '@/features/grades/GradesPage'
import NotificationsPage from '@/features/notifications/NotificationsPage'
import SchedulePage from '@/features/schedule/SchedulePage'
import { useAuthStore, useIsAdmin, useIsSignedIn } from '@/store/useAuthStore'
import { useLayoutStore } from '@/store/useLayoutStore'
import { useApplyTheme } from '@/store/useThemeStore'
import { useUiStore } from '@/store/useUiStore'
import { sync } from '@/sync/engine'
import { ImportOffer } from '@/sync/ImportDialog'
import { AccountLoading, SyncAlert } from '@/sync/SyncGate'
import { useSyncStore } from '@/sync/useSyncStore'

// The notebook code loads only when a student opens it, so the dashboard's first load is unchanged.
const CoursePage = lazy(() => import('@/features/course/CoursePage'))
const DocPage = lazy(() => import('@/docs/DocPage'))
const Shelf = lazy(() => import('@/features/notebook/Shelf'))
const NotebookPage = lazy(() => import('@/features/notebook/NotebookPage'))
const NotesPage = lazy(() => import('@/features/notes/NotesPage'))
const LibraryPage = lazy(() => import('@/docs/LibraryPage'))

const PAGES: Record<Route, React.ComponentType> = {
  overview: OverviewPage,
  schedule: SchedulePage,
  assignments: AssignmentsPage,
  grades: GradesPage,
  course: CoursePage,
  notes: CLASSIC_NOTES ? NotesPage : NotebookPage,
  notebooks: Shelf,
  library: CLASSIC_NOTES ? LibraryPage : NotebookPage,
  notifications: NotificationsPage,
  admin: AdminPage,
}

export default function App() {
  const route = useRoute()
  const docId = useDocId()
  const courseId = useCourseId()
  const notFound = useNotFound()
  useApplyTheme()
  useKeyboardOpen()
  const desktop = useIsDesktop()
  const rail = useLayoutStore((s) => s.sidebarCollapsed) && desktop
  const quiet = useUiStore((s) => s.quiet)
  const noteOpen = useUiStore((s) => s.selectedNoteId !== null)
  const signedIn = useIsSignedIn()
  const isAdmin = useIsAdmin()
  const accountId = useAuthStore((s) => s.account?.id ?? null)
  const hasAccount = accountId !== null
  const dataReady = useSyncStore((s) => s.phase === 'ready' && s.accountId === accountId)
  // Loads and saves the account's data. Before the first paint with an account, so nothing shows too early.
  useLayoutEffect(() => sync.start(), [])

  // Admin is hidden for everyone else. The API refuses them anyway.
  // Notifications belong to an account: a guest, or the demo with no server, has nothing to show there.
  const Page = (route === 'admin' && !isAdmin) || (route === 'notifications' && !hasAccount) ? OverviewPage : PAGES[route]

  // The saved account is only a hint. Ask the server whether the session is still good,
  // and pick up role changes. After a 401, unsaved changes wait for the next sign-in.
  useEffect(() => {
    if (!hasAccount) return
    let cancelled = false
    accountsApi.me().then(
      (account) => {
        if (!cancelled) useAuthStore.getState().signInAccount(account)
      },
      (err: unknown) => {
        if (!cancelled && err instanceof ApiError && err.status === 401) useAuthStore.getState().sessionEnded()
      },
    )
    return () => {
      cancelled = true
    }
  }, [accountId, hasAccount])

  // Press "/" anywhere outside a text field to jump to search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const el = e.target as HTMLElement | null
      if (el?.matches('input, textarea, select, [contenteditable]') || document.querySelector('[role="dialog"]')) return
      e.preventDefault()
      const box = document.getElementById(SEARCH_INPUT_ID)
      if (box) return box.focus()
      // The compact rail has no search box: open the full sidebar, then focus it.
      useLayoutStore.getState().setSidebarCollapsed(false)
      window.setTimeout(() => document.getElementById(SEARCH_INPUT_ID)?.focus(), 60)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Start each page at the top.
  useEffect(() => {
    if (window.scrollY > 0) window.scrollTo({ top: 0 })
  }, [route, courseId])

  const term=useTerm()
  if (!signedIn) {
    return (
      <>
        <LoginPage />
        <AppearanceHost />
      </>
    )
  }
  // A document opens full screen, outside the menu. It reads the device's own database, so it never waits for the
  // account's academic data to sync.
  if (docId) {
    return (
      <>
        <ErrorBoundary key={docId} fallback={(reset) => <SectionFallback onRetry={reset} />}>
          <Suspense fallback={<p role="status" className="p-6 text-muted">Opening…</p>}>
            <DocPage id={docId} />
          </Suspense>
        </ErrorBoundary>
        <ToastHost />
        <AppearanceHost />
      </>
    )
  }
  const loading = hasAccount && !dataReady
  // The Notebook is a workspace of its own height, not a page that scrolls.
  const notebook = route === 'notes' && !CLASSIC_NOTES && !loading && !notFound

  return (
    <div
      data-notebook={notebook ? (noteOpen ? 'note' : 'list') : undefined}
      className={cn(
        'grid min-h-svh grid-cols-[minmax(0,1fr)] lg:grid-cols-[var(--sidebar-w)_minmax(0,1fr)] lg:transition-[grid-template-columns] lg:duration-[400ms] lg:ease-[cubic-bezier(0.65,0,0.35,1)]',
        // Spare height goes below a short page, not into the bar above it.
        !notebook && 'max-lg:grid-rows-[auto_1fr]',
      )}
      style={{ '--sidebar-w': notebook && quiet && desktop ? '0px' : rail ? '88px' : '280px' } as React.CSSProperties}
    >
      <Sidebar route={notFound ? null : route === 'notes' && !CLASSIC_NOTES ? 'notebooks' : route} hidden={notebook && quiet && desktop} />
      {notebook ? (
        <main className="min-w-0 lg:col-start-2">
          <div className="px-4 empty:hidden lg:px-5 [&>*]:mt-4">
            <SyncAlert />
          </div>
          <ErrorBoundary key="notebook" fallback={(reset) => <SectionFallback onRetry={reset} />}>
            <Suspense fallback={<NotebookSkeleton />}>
              <Page key={term.id} />
            </Suspense>
          </ErrorBoundary>
        </main>
      ) : (
      <main className="min-w-0 px-4 pt-4 pb-[calc(96px+env(safe-area-inset-bottom))] sm:px-6 lg:px-10 lg:pt-9 lg:pb-14 xl:px-12">
        {/* Keyed by page only: moving between pages fades the new one in, and data arriving or syncing never replays it. */}
        <div key={route === 'course' ? `course/${courseId}` : route} className="view-in mx-auto max-w-[1180px]">
          <SyncAlert />
          {/* A course belongs to one term, so there is none to choose on its page. */}
          {!loading && route !== 'course' && <TermBar />}
          {loading ? (
            // Waiting, failing and running long all happen here, in the page, so the menu stays usable.
            <AccountLoading route={route} />
          ) : notFound ? (
            <NotFoundPage />
          ) : (
            // One page failing never takes the menu with it; leaving the page or retrying starts it fresh.
            <ErrorBoundary key={route} fallback={(reset) => <SectionFallback onRetry={reset} />}>
              <Suspense fallback={<PageSkeleton route={route} />}>
                <Page key={term.id} />
              </Suspense>
            </ErrorBoundary>
          )}
        </div>
      </main>
      )}
      {loading ? null : (
        <>
          <ImportOffer />
          <DialogHost />
          <ToastHost />
        </>
      )}
      <AppearanceHost />
    </div>
  )
}
