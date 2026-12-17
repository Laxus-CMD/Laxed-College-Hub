import { CalendarDays, GraduationCap, PencilLine } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ThemesButton, ThemeToggleButton } from '@/app/ThemeToggle'
import { AUTO_COLORS } from '@/lib/courseColors'
import { AccountForm } from '@/features/auth/AccountForm'
import { accountsApi, ApiError, type SignInOptions } from '@/features/auth/api'
import { GOOGLE_CLIENT_ID, loadGoogleIdentity } from '@/features/auth/google'
import { PRIVACY_URL, TERMS_URL } from '@/features/auth/legal'
import { cn } from '@/lib/cn'
import { useAuthStore } from '@/store/useAuthStore'
import { useResolvedMode } from '@/store/useThemeStore'
import { useUiStore } from '@/store/useUiStore'
import { Button } from '@/components/ui/Button'
import { Dot, Pill } from '@/components/ui/Chip'
import { sync } from '@/sync/engine'
import { listPending } from '@/sync/pending'
import { useSyncStore } from '@/sync/useSyncStore'

type Status = 'loading' | 'ready' | 'error' | 'unconfigured'

/** Google's own button, so it follows their branding rules and handles the popup. */
function GoogleButton({ onError }: { onError: (message: string | null) => void }) {
  const slot = useRef<HTMLDivElement>(null)
  const mode = useResolvedMode()
  const [status, setStatus] = useState<Status>(GOOGLE_CLIENT_ID ? 'loading' : 'unconfigured')

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) return
    let cancelled = false
    loadGoogleIdentity()
      .then((gis) => {
        if (cancelled || !slot.current) return
        gis.initialize({
          client_id: GOOGLE_CLIENT_ID,
          ux_mode: 'popup',
          callback: ({ credential }) => {
            onError(null)
            accountsApi.google(credential).then(
              ({ user, passwordRemoved }) => {
                useAuthStore.getState().signInAccount(user)
                if (passwordRemoved) {
                  useUiStore.getState().showToast({ message: 'Google is now linked. Your old password no longer works.' })
                }
              },
              (err: unknown) => onError(err instanceof ApiError ? err.message : 'Google sign-in did not work. Please try again.'),
            )
          },
        })
        slot.current.replaceChildren()
        gis.renderButton(slot.current, {
          type: 'standard',
          theme: mode === 'dark' ? 'filled_black' : 'outline',
          size: 'large',
          text: 'continue_with',
          shape: 'pill',
          logo_alignment: 'center',
          width: Math.min(400, Math.max(200, slot.current.clientWidth || 320)),
        })
        setStatus('ready')
      })
      .catch(() => {
        if (!cancelled) setStatus('error')
      })
    return () => {
      cancelled = true
    }
  }, [mode, onError])

  if (status === 'unconfigured') {
    return (
      <p role="note" className="rounded-xl bg-fill px-3.5 py-2.5 text-[13px] text-muted">
        Google sign-in is not set up yet. Add <code className="font-mono text-ink">VITE_GOOGLE_CLIENT_ID</code> to{' '}
        <code className="font-mono text-ink">.env.local</code> to turn it on.
      </p>
    )
  }

  return (
    <div className="flex min-h-11 flex-col items-center justify-center">
      {/* Google draws its button in a light frame. Telling the page that too keeps that frame see-through instead of a bright box. */}
      <div ref={slot} style={{ colorScheme: 'light' }} className="flex w-full justify-center" />
      {status === 'loading' ? <p className="text-[13px] text-faint">Loading Google sign-in…</p> : null}
      {status === 'error' ? (
        <p role="alert" className="text-[13px] text-bad">
          Could not reach Google. Check your connection and reload the page.
        </p>
      ) : null}
    </div>
  )
}

function Or({ children }: { children: string }) {
  return (
    <div className="flex items-center gap-3 text-xs text-faint">
      <span className="h-px flex-1 bg-line" />
      {children}
      <span className="h-px flex-1 bg-line" />
    </div>
  )
}

/**
 * A sample of the dashboard's Today card, to show what is inside. Read only: it is not a control, so it
 * keeps a normal cursor and stays out of the accessibility tree.
 */
function PreviewCard() {
  const rows = [
    { icon: CalendarDays, time: '9:15 AM', code: 'FNDSTAT', color: AUTO_COLORS[0], tone: 'now' },
    { icon: PencilLine, time: 'Due today', code: 'CS 101 assignment', color: AUTO_COLORS[1], tone: 'due' },
  ]
  return (
    <div aria-hidden="true" className="hidden w-full max-w-[30rem] cursor-default lg:block">
      <div className="auth-card rounded-3xl border border-line bg-surface p-6">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 className="text-[18px] font-semibold tracking-[-0.015em]">Today</h3>
          <Pill>Sample preview</Pill>
        </div>
        <ul className="flex flex-col gap-2.5">
          {rows.map(({ icon: Icon, time, code, color, tone }) => (
            <li
              key={code}
              className={`flex items-center gap-3 rounded-xl border-l-[3px] px-4 py-3.5 text-[15px] ${tone === 'now' ? 'bg-accent/10' : 'bg-fill'}`}
              style={{ borderLeftColor: color }}
            >
              <Icon className="size-[18px] shrink-0 text-accent" />
              <span className="font-medium tabular-nums">{time}</span>
              <span className="text-faint">·</span>
              <span className="flex min-w-0 items-center gap-1.5 truncate text-muted">
                <Dot color={color} />
                {code}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

/** Changes an account made on this device that are not in the account yet. */
function HeldChanges({ email }: { email: string }) {
  const [armed, setArmed] = useState(false)
  const forget = () => {
    if (!armed) return setArmed(true)
    for (const p of listPending()) if (p.email === email) sync.forget(p.accountId)
    setArmed(false)
  }
  return (
    <div role="alert" className="flex flex-col gap-2 rounded-xl bg-fill px-3.5 py-2.5 text-[13px] text-warn">
      <p>
        Changes for {email} are kept on this device but are not in that account yet. Sign in as {email} to save them.
      </p>
      <p className="text-muted">Not yours, or on a shared computer? You can delete them from this device instead.</p>
      <Button size="sm" variant={armed ? 'destructive' : 'ghost'} className="self-start" onClick={forget}>
        {armed ? 'Click again to delete them' : 'Delete from this device'}
      </Button>
    </div>
  )
}

export default function LoginPage() {
  const continueAsGuest = useAuthStore((s) => s.continueAsGuest)
  const heldFor = useSyncStore((s) => s.heldFor)
  const [error, setError] = useState<string | null>(null)
  // undefined while asking the server, null when it cannot be reached.
  const [options, setOptions] = useState<SignInOptions | null | undefined>(undefined)
  // Counts asks of the server, so "Retry sign-in" can ask again.
  const [attempt, setAttempt] = useState(0)
  const [checking, setChecking] = useState(false)

  useEffect(() => {
    let cancelled = false
    accountsApi.options().then((o) => {
      if (cancelled) return
      setOptions(o)
      setChecking(false)
    })
    return () => {
      cancelled = true
    }
  }, [attempt])

  const offline = options === null

  return (
    <div className="relative min-h-svh p-3 sm:p-4 lg:grid lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] lg:gap-4">
      <div className="absolute top-[max(20px,env(safe-area-inset-top))] right-5 z-10 flex gap-1">
        <ThemesButton />
        <ThemeToggleButton />
      </div>

      {/* The brand panel. A tall panel beside the form on a desktop, a short header above it on a phone. */}
      <aside
        aria-label="About College Hub"
        className="auth-panel relative isolate flex min-h-44 flex-col justify-between overflow-hidden rounded-[28px] border border-line p-6 sm:min-h-52 sm:p-8 lg:sticky lg:top-4 lg:h-[calc(100svh-2rem)] lg:rounded-[32px] lg:p-12"
      >
        <div className="auth-aurora" aria-hidden="true" />
        <div className="flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-[14px] bg-accent-fill text-on-accent shadow-[0_0_0_1px_rgb(255_255_255/0.18)_inset,0_6px_18px_rgb(0_0_0/0.18)]">
            <GraduationCap className="size-6" aria-hidden="true" />
          </span>
          <span className="text-[17px] font-semibold tracking-[-0.01em]">College Hub</span>
        </div>
        <div className="flex justify-start py-6 max-lg:hidden">
          <PreviewCard />
        </div>
        <div className="mt-10 max-w-[30rem] lg:mt-0">
          <p className="text-[clamp(28px,3.4vw,46px)] leading-[1.06] font-semibold tracking-[-0.035em] text-balance">Your college day, in one place.</p>
          <p className="mt-4 hidden text-[16px] leading-relaxed text-ink/70 text-pretty sm:block">
            Classes, Canvas deadlines, notes and GPA planning, together and always in step.
          </p>
        </div>
      </aside>

      <main className="view-in flex min-w-0 justify-center px-2 py-9 sm:px-6 lg:items-center lg:py-10">
        <section aria-labelledby="login-title" className="auth-form w-full max-w-[360px]">
          <h1 id="login-title" className="text-[28px] leading-tight font-semibold tracking-[-0.03em] text-balance">
            {offline ? 'Sign-in is temporarily unavailable' : 'Sign in to College Hub'}
          </h1>
          {offline ? <p className="mt-2 text-[15px] text-muted">You can still use College Hub without an account.</p> : null}

          <div className="mt-7 flex flex-col gap-4">
            {heldFor ? <HeldChanges email={heldFor} /> : null}
            {offline ? null : (
              <>
                <GoogleButton onError={setError} />
                {error ? (
                  <p role="alert" className="text-center text-[13px] text-bad">
                    {error}
                  </p>
                ) : null}
                <Or>or sign in with email</Or>
                <AccountForm ready={options !== undefined} allowSignup={options?.emailSignup ?? false} />
              </>
            )}
          </div>

          <div className={cn('flex flex-col items-center gap-1.5 text-center', offline ? 'mt-8' : 'mt-6 border-t border-line pt-5')}>
            <button
              type="button"
              onClick={continueAsGuest}
              className={cn(
                'motion-press h-11 w-full cursor-pointer rounded-full text-sm font-medium transition-[background-color,transform] duration-200 active:scale-[0.98] active:duration-75',
                offline ? 'bg-accent-fill text-on-accent hover:bg-accent-hover' : 'bg-fill text-ink hover:bg-fill-strong',
              )}
            >
              Continue as guest
            </button>
            <p className="text-xs text-faint">Your data stays in this browser.</p>
            {offline ? (
              <button
                type="button"
                disabled={checking}
                onClick={() => {
                  setChecking(true)
                  setAttempt((n) => n + 1)
                }}
                className="motion-press mt-3 h-10 cursor-pointer rounded-full px-4 text-sm font-medium text-accent transition-[background-color,transform] hover:bg-fill active:scale-[0.98] disabled:cursor-default disabled:opacity-60"
              >
                {checking ? 'Checking…' : 'Retry sign-in'}
              </button>
            ) : null}
          </div>

          <p className="mt-6 text-center text-xs text-faint">
            By continuing, you agree to the{' '}
            <a href={TERMS_URL} className="text-accent underline-offset-2 hover:underline">
              Terms of Service
            </a>{' '}
            and{' '}
            <a href={PRIVACY_URL} className="text-accent underline-offset-2 hover:underline">
              Privacy Policy
            </a>
            .
          </p>
        </section>
      </main>
    </div>
  )
}
