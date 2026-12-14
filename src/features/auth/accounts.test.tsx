import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '@/app/App'
import type { Account } from '@/features/auth/api'
import { resetStores } from '@/test/seed'
import { useStorageHealth } from '@/lib/storage'
import { useAuthStore } from '@/store/useAuthStore'
import { THEME_STORAGE_KEY, useThemeStore } from '@/store/useThemeStore'
import { useTaskStore } from '@/store/useTaskStore'
import { listPending, savePending } from '@/sync/pending'
import { useSyncStore } from '@/sync/useSyncStore'

/** What a tab had not saved when it was reloaded or closed. */
const keptTask = (title: string, clientId = 'tab-before-reload') =>
  savePending({
    accountId: STUDENT.id,
    email: STUDENT.email,
    clientId,
    revision: 1,
    changes: {
      upsert: { courses: [], sessions: [], tasks: [{ id: 't-kept', kind: 'todo', title, done: false, source: 'manual' }], notes: [], components: [] },
      remove: { courses: [], sessions: [], tasks: [], notes: [], components: [] },
    },
  })

const ADMIN: Account = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'admin@collegehub.test',
  name: 'Test Admin',
  role: 'admin',
  isActive: true,
  lastLoginAt: null,
  createdAt: '2026-11-01T00:00:00.000Z',
  picture: null,
  hasPassword: true,
  hasGoogle: false,
}
const STUDENT: Account = { ...ADMIN, id: '00000000-0000-4000-8000-000000000002', email: 'student@collegehub.test', name: 'Test Student', role: 'user' }

type Handler = (body: unknown) => [number, unknown]

/** A fake API: maps "METHOD /path" to a handler. */
function mockApi(routes: Record<string, Handler>) {
  const calls: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${url.split('?')[0]}`
      calls.push(key)
      const handler = routes[key]
      const [status, body] = handler ? handler(init?.body ? JSON.parse(String(init.body)) : undefined) : [404, { error: 'Not found.' }]
      return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
    }),
  )
  return calls
}

/** An account with nothing saved yet, which accepts every save. */
const emptyAccount = (account: Account): Record<string, Handler> => ({
  'GET /api/auth/me': () => [200, { user: account }],
  'GET /api/data': () => [
    200,
    {
      accountId: account.id,
      revision: 1,
      data: {
        revision: 1,
        profile: { name: 'Test', isDemo: false, bannerDismissed: false, scale: null, prior: { cgpa: null, units: null } },
        courses: [], sessions: [], tasks: [], notes: [], components: [],
      },
    },
  ],
  'POST /api/data/sync': () => [200, { revision: 2, data: null, noteCopies: {} }],
})

const options: Record<string, Handler> = { 'GET /api/auth/options': () => [200, { emailSignup: true, google: true }] }

beforeEach(() => {
  resetStores(new Date(2026, 9, 26, 8, 45))
  useAuthStore.setState({ account: null, guest: false })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('email accounts', () => {
  it('signs in an admin, who sees the Admin page', async () => {
    mockApi({
      ...options,
      'POST /api/auth/login': () => [200, { user: ADMIN }],
      ...emptyAccount(ADMIN),
      'GET /api/admin/users': () => [200, { users: [ADMIN, STUDENT], total: 2 }],
      'GET /api/admin/audit': () => [200, { events: [] }],
    })
    const u = userEvent.setup()
    render(<App />)
    const form = await screen.findByRole('form', { name: 'Sign in with email' })
    await u.type(within(form).getByLabelText('Email'), ADMIN.email)
    await u.type(within(form).getByLabelText('Password'), 'Admin-Test-2026!')
    await u.click(within(form).getByRole('button', { name: 'Sign in' }))

    await u.click(await screen.findByRole('link', { name: 'Admin' }))
    const accounts = await screen.findByRole('region', { name: 'Accounts' })
    expect(await within(accounts).findByRole('button', { name: `Disable ${STUDENT.email}` })).toBeInTheDocument()
    expect(within(accounts).getByLabelText(`Role for ${ADMIN.email}`)).toBeDisabled()
  })

  it('hides the Admin page from regular users, even by URL', async () => {
    mockApi({ ...options, ...emptyAccount(STUDENT) })
    useAuthStore.setState({ account: STUDENT })
    window.location.hash = 'admin'
    render(<App />)
    expect(await screen.findByRole('heading', { level: 1, name: /good (morning|afternoon|evening)/i })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument()
  })

  it('shows field errors from sign-up', async () => {
    mockApi({
      ...options,
      'POST /api/auth/signup': () => [400, { error: 'Check the highlighted fields.', fields: { password: 'Password must be at least 10 characters.' } }],
    })
    const u = userEvent.setup()
    render(<App />)
    await u.click(await screen.findByRole('tab', { name: 'Create account' }))
    const form = screen.getByRole('form', { name: 'Create an account' })
    await u.type(within(form).getByLabelText('Name'), 'Ana')
    await u.type(within(form).getByLabelText('Email'), 'ana@example.com')
    await u.type(within(form).getByLabelText('Password'), 'short')
    await u.click(within(form).getByRole('button', { name: 'Create account' }))
    expect(await within(form).findByText('Password must be at least 10 characters.')).toBeInTheDocument()
    expect(within(form).getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true')
  })

  it('signs out when the server says the session ended', async () => {
    mockApi({ ...options, 'GET /api/auth/me': () => [401, { error: 'Please sign in.' }], 'POST /api/auth/logout': () => [204, null] })
    useAuthStore.setState({ account: STUDENT })
    render(<App />)
    expect(await screen.findByRole('form', { name: 'Sign in with email' })).toBeInTheDocument()
  })

  it('says so when the accounts API is offline', async () => {
    mockApi({})
    render(<App />)
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign-in is temporarily unavailable' })).toBeInTheDocument()
    expect(screen.queryByText('or sign in with email')).not.toBeInTheDocument()
    expect(screen.getByText('Your data stays in this browser.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Continue as guest' })).toBeInTheDocument()
  })

  it('hides account creation when the server has email sign-up off', async () => {
    mockApi({ 'GET /api/auth/options': () => [200, { emailSignup: false, google: true }] })
    render(<App />)
    const form = await screen.findByRole('form', { name: 'Sign in with email' })
    expect(within(form).queryByRole('tab')).not.toBeInTheDocument()
  })

  it('drops a Google profile saved by an older version, so the server can check it', async () => {
    const saved = { state: { user: { id: '1', name: 'Old', email: 'old@gmail.com' }, account: null, guest: false }, version: 1 }
    localStorage.setItem('college-hub.auth', JSON.stringify(saved))
    await useAuthStore.persist.rehydrate()
    expect(useAuthStore.getState()).toMatchObject({ account: null, guest: false })
    expect(localStorage.getItem('college-hub.auth')).not.toContain('old@gmail.com')
  })

  it('deletes a Google account after the email is typed', async () => {
    const google = { ...STUDENT, hasPassword: false, hasGoogle: true }
    let sent: unknown
    const calls = mockApi({
      ...options,
      ...emptyAccount(google),
      'POST /api/auth/delete': (body) => {
        sent = body
        return [204, null]
      },
    })
    useAuthStore.setState({ account: google })
    const u = userEvent.setup()
    render(<App />)
    await u.click((await screen.findAllByRole('button', { name: 'Your data' }))[0]!)
    expect(screen.queryByRole('button', { name: 'Password' })).not.toBeInTheDocument()
    await u.click(await screen.findByRole('button', { name: 'Delete account' }))
    const dialog = await screen.findByRole('dialog', { name: 'Delete account' })
    await u.type(within(dialog).getByLabelText(/Type student@collegehub.test/), google.email)
    await u.click(within(dialog).getByRole('button', { name: 'Delete account' }))
    expect(await screen.findByRole('button', { name: 'Continue as guest' })).toBeInTheDocument()
    expect(sent).toEqual({ email: google.email })
    expect(calls).not.toContain('POST /api/auth/logout')
  })
})

describe('data in the account', () => {
  const signedIn = (routes: Record<string, Handler> = {}) => {
    const calls = mockApi({ ...options, ...emptyAccount(STUDENT), 'POST /api/auth/logout': () => [204, null], ...routes })
    useAuthStore.setState({ account: STUDENT, guest: false })
    render(<App />)
    return calls
  }
  const openSettings = async (u: ReturnType<typeof userEvent.setup>) => {
    await u.click((await screen.findAllByRole('button', { name: 'Your data' }))[0]!)
    return screen.findByRole('dialog', { name: 'Your data' })
  }

  it('waits for the account\'s data before showing anything', async () => {
    signedIn()
    expect(screen.getByRole('status')).toHaveTextContent('Loading your overview')
    expect(screen.queryByText(/Binary Search Tree/)).not.toBeInTheDocument()
    expect(await screen.findByRole('heading', { level: 1, name: /good .*, Test/i })).toBeInTheDocument()
    expect(screen.queryByText(/Binary Search Tree/)).not.toBeInTheDocument()
    expect(screen.getAllByText('Saved').length).toBeGreaterThan(0)
  })

  it('offers to try again when the data cannot load', async () => {
    let fail = true
    const ok = emptyAccount(STUDENT)['GET /api/data']!
    signedIn({ 'GET /api/data': (b) => (fail ? [503, { error: 'College Hub is temporarily unavailable.' }] : ok(b)) })
    expect(await screen.findByRole('heading', { name: "We couldn't load this section" })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('temporarily unavailable')
    fail = false
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('navigation', { name: 'Main menu' })).toBeInTheDocument()
  })

  it('warns when a save fails, and saves with Retry sync', async () => {
    let fail = true
    signedIn({ 'POST /api/data/sync': () => (fail ? [500, { error: 'x' }] : [200, { revision: 2, data: null, noteCopies: {} }]) })
    const u = userEvent.setup()
    await screen.findByRole('navigation', { name: 'Main menu' })
    useTaskStore.getState().addTask({ kind: 'todo', title: 'Read chapter 6' })
    expect(await screen.findByRole('alert', {}, { timeout: 4000 })).toHaveTextContent(/saved on this device. We couldn't sync them to your account/)
    fail = false
    await u.click(screen.getByRole('button', { name: 'Retry sync' }))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(screen.getAllByText('Saved').length).toBeGreaterThan(0)
  })

  it('saves before signing out, then takes the data out of the app', async () => {
    const calls = signedIn()
    const u = userEvent.setup()
    await screen.findByRole('navigation', { name: 'Main menu' })
    useTaskStore.getState().addTask({ kind: 'todo', title: 'Last task' })
    const dialog = await openSettings(u)
    expect(within(dialog).getByText(STUDENT.email)).toBeInTheDocument()
    await u.click(within(dialog).getByRole('button', { name: 'Sign out' }))
    expect(await screen.findByRole('button', { name: 'Continue as guest' })).toBeInTheDocument()
    expect(calls.indexOf('POST /api/data/sync')).toBeGreaterThan(-1)
    expect(calls.indexOf('POST /api/data/sync')).toBeLessThan(calls.indexOf('POST /api/auth/logout'))
    expect(useTaskStore.getState().tasks.some((t) => t.title === 'Last task')).toBe(false)
  })

  it('asks before signing out with changes that could not be saved', async () => {
    const calls = signedIn({ 'POST /api/data/sync': () => [500, { error: 'x' }] })
    const u = userEvent.setup()
    await screen.findByRole('navigation', { name: 'Main menu' })
    useTaskStore.getState().addTask({ kind: 'todo', title: 'Last task' })
    const dialog = await openSettings(u)
    await u.click(within(dialog).getByRole('button', { name: 'Sign out' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('deleted from this device')
    expect(calls).not.toContain('POST /api/auth/logout')
    await u.click(within(dialog).getByRole('button', { name: 'Sign out anyway' }))
    expect(await screen.findByRole('button', { name: 'Continue as guest' })).toBeInTheDocument()
    // Signing out anyway is a choice to drop them, so nothing is left on this computer.
    expect(screen.queryByText(/are kept on this device/)).not.toBeInTheDocument()
    expect(listPending()).toEqual([])
  })

  it('asks to sign in again when the session ends with unsaved changes', async () => {
    signedIn({ 'POST /api/data/sync': () => [401, { error: 'Please sign in.' }] })
    await screen.findByRole('navigation', { name: 'Main menu' })
    useTaskStore.getState().addTask({ kind: 'todo', title: 'Last task' })
    expect(await screen.findByRole('alert', {}, { timeout: 4000 })).toHaveTextContent(`Sign in as ${STUDENT.email} to save them`)
  })

  it('saves changes kept from the last visit, as the tab that made them', async () => {
    keptTask('Typed before the reload')
    const sent: any[] = []
    signedIn({
      'POST /api/data/sync': (b) => {
        sent.push(b)
        return [200, { revision: 2, data: null, noteCopies: {} }]
      },
    })
    expect(await screen.findByText('Changes from your last visit were saved to your account.')).toBeInTheDocument()
    expect(sent[0]).toMatchObject({ accountId: STUDENT.id, clientId: 'tab-before-reload', baseRevision: 1 })
    expect(useTaskStore.getState().tasks.map((t) => t.title)).toEqual(['Typed before the reload'])
    expect(listPending()).toEqual([])
    expect(screen.getAllByText('Saved').length).toBeGreaterThan(0)
  })

  it('keeps changes from before a reload while the server cannot be reached', async () => {
    keptTask('Typed offline')
    signedIn({ 'GET /api/data': () => [503, { error: 'College Hub is temporarily unavailable.' }] })
    expect(await screen.findByRole('heading', { name: "We couldn't load this section" })).toBeInTheDocument()
    expect(screen.getByRole('note')).toHaveTextContent('saved on this device')
    expect(listPending(STUDENT.id)).toHaveLength(1)
  })

  it('lets someone delete kept changes from a shared computer', async () => {
    keptTask('Private plans', 'tab-gone')
    mockApi(options)
    render(<App />)
    const u = userEvent.setup()
    const held = await screen.findByRole('alert')
    expect(held).toHaveTextContent(`Sign in as ${STUDENT.email} to save them`)
    await u.click(within(held).getByRole('button', { name: 'Delete from this device' }))
    expect(listPending()).toHaveLength(1)
    await u.click(within(held).getByRole('button', { name: 'Click again to delete them' }))
    await waitFor(() => expect(screen.queryByText(/are kept on this device/)).not.toBeInTheDocument())
    expect(listPending()).toEqual([])
    expect(JSON.stringify({ ...localStorage })).not.toMatch(/Private plans/)
  })

  it('says when this browser will not keep guest data', async () => {
    mockApi(options)
    useAuthStore.setState({ account: null, guest: true })
    const refuse = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    try {
      render(<App />)
      useTaskStore.getState().addTask({ kind: 'todo', title: 'Not kept' })
      expect(await screen.findByRole('alert')).toHaveTextContent(/not letting College Hub save/)
      expect(screen.getByRole('button', { name: 'Download my data' })).toBeInTheDocument()
      expect(screen.getAllByText('Not saved').length).toBeGreaterThan(0)
    } finally {
      refuse.mockRestore()
    }
  })

  it('tells guests where their data is', async () => {
    mockApi(options)
    useAuthStore.setState({ account: null, guest: true })
    render(<App />)
    expect(screen.getAllByText('Not backed up').length).toBeGreaterThan(0)
    const dialog = await openSettings(userEvent.setup())
    expect(dialog).toHaveTextContent(/Saved only in this browser/)
  })
})

describe('importing what is in this browser', () => {
  let nextId = 100
  /** A guest who added a task, then signs in to a new account. */
  const start = async (routes: Record<string, Handler> = {}) => {
    localStorage.removeItem('college-hub.import-later')
    useAuthStore.setState({ account: null, guest: true })
    useTaskStore.getState().addTask({ kind: 'todo', title: 'Guest task' })
    const account = { ...STUDENT, id: `00000000-0000-4000-8000-000000000${nextId++}` }
    const saved: { upsert: { tasks: { title: string }[] } }[] = []
    mockApi({
      ...options,
      ...emptyAccount(account),
      'POST /api/data/sync': (body) => {
        saved.push(body as (typeof saved)[0])
        return [200, { revision: 2, data: null, noteCopies: {} }]
      },
      ...routes,
    })
    const u = userEvent.setup()
    render(<App />)
    useAuthStore.getState().signInAccount(account)
    return { u, saved, account }
  }
  const inBrowser = () => localStorage.getItem('college-hub.tasks') ?? ''

  it('asks first, adds it, and then removes the browser copy', async () => {
    const { u, saved } = await start()
    const dialog = await screen.findByRole('dialog', { name: 'Import your data' })
    expect(dialog).toHaveTextContent('This browser has 1 task that student@collegehub.test does not')
    expect(dialog).toHaveTextContent('Only add it if it is yours')
    expect(saved).toEqual([])
    await u.click(within(dialog).getByRole('button', { name: 'Add to my account' }))
    expect(await within(dialog).findByRole('status')).toHaveTextContent('Added 1 task to your account. The copy in this browser was removed.')
    expect(saved.at(-1)!.upsert.tasks.map((t) => t.title)).toEqual(['Guest task'])
    expect(inBrowser()).toBe('')
  })

  it('keeps the browser copy when asked to', async () => {
    const { u } = await start()
    const dialog = await screen.findByRole('dialog', { name: 'Import your data' })
    await u.click(within(dialog).getByRole('checkbox', { name: /Remove it from this browser/ }))
    await u.click(within(dialog).getByRole('button', { name: 'Add to my account' }))
    expect(await within(dialog).findByRole('status')).toHaveTextContent(/^Added 1 task to your account\.$/)
    expect(inBrowser()).toContain('Guest task')
  })

  it('keeps the browser copy when saving fails', async () => {
    const { u } = await start({ 'POST /api/data/sync': () => [500, { error: 'x' }] })
    const dialog = await screen.findByRole('dialog', { name: 'Import your data' })
    await u.click(within(dialog).getByRole('button', { name: 'Add to my account' }))
    expect(await within(dialog).findByRole('status')).toHaveTextContent('not saved yet')
    expect(inBrowser()).toContain('Guest task')
  })

  it('shows why when the account cannot take it', async () => {
    const { u } = await start({ 'POST /api/data/sync': () => [422, { error: 'Your account is full.' }] })
    const dialog = await screen.findByRole('dialog', { name: 'Import your data' })
    await u.click(within(dialog).getByRole('button', { name: 'Add to my account' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Your account is full.')
    expect(inBrowser()).toContain('Guest task')
    expect(useTaskStore.getState().tasks).toEqual([])
  })

  it('leaves everything alone with Not now, and stays available in Your data', async () => {
    const { u, saved } = await start()
    const dialog = await screen.findByRole('dialog', { name: 'Import your data' })
    await u.click(within(dialog).getByRole('button', { name: 'Not now' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(saved).toEqual([])
    expect(inBrowser()).toContain('Guest task')
    await u.click(screen.getAllByRole('button', { name: 'Your data' })[0]!)
    await u.click(await screen.findByRole('button', { name: 'Import data' }))
    expect(await screen.findByRole('dialog', { name: 'Import your data' })).toHaveTextContent('1 task')
  })

  it('asks an account with data only until someone says Not now', async () => {
    const withData = (id: string): Handler => () => [
      200,
      {
        accountId: id,
        revision: 1,
        data: {
          revision: 1,
          profile: { name: 'Test', isDemo: false, bannerDismissed: false, scale: null, prior: { cgpa: null, units: null } },
          courses: [], sessions: [], notes: [], components: [],
          tasks: [{ id: 't1', kind: 'todo', title: 'Account task', done: false, source: 'manual' }],
        },
      },
    ]
    const { u } = await start({ 'GET /api/data': withData(`00000000-0000-4000-8000-000000000${nextId}`) })
    const dialog = await screen.findByRole('dialog', { name: 'Import your data' })
    await u.click(within(dialog).getByRole('button', { name: 'Not now' }))

    const other = { ...STUDENT, id: `00000000-0000-4000-8000-000000000${nextId++}` }
    mockApi({ ...options, ...emptyAccount(other), 'GET /api/data': withData(other.id) })
    useAuthStore.getState().signInAccount(other)
    await waitFor(() => expect(useSyncStore.getState()).toMatchObject({ phase: 'ready', accountId: other.id }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('does not offer untouched sample data', async () => {
    const account = { ...STUDENT, id: `00000000-0000-4000-8000-000000000${nextId++}` }
    mockApi({ ...options, ...emptyAccount(account) })
    render(<App />)
    useAuthStore.getState().signInAccount(account)
    await screen.findByRole('navigation', { name: 'Main menu' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('imports a backup file, and refuses other files', async () => {
    const { u, saved } = await start()
    const dialog = await screen.findByRole('dialog', { name: 'Import your data' })
    const input = within(dialog).getByLabelText('Backup file')
    const upload = (text: string, name: string) => u.upload(input, new File([text], name, { type: 'application/json' }))
    await upload('{"hello":1}', 'other.json')
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('not a College Hub backup')
    await upload(JSON.stringify({ app: 'college-hub', version: 1, tasks: [{ id: 't9', kind: 'todo', title: 'From file', done: false, source: 'manual' }] }), 'mine.json')
    await within(dialog).findByText(/mine.json has/)
    await u.click(within(dialog).getByRole('button', { name: 'Add to my account' }))
    await within(dialog).findByRole('status')
    expect(saved.at(-1)!.upsert.tasks.map((t) => t.title)).toEqual(['From file'])
    // The browser's own data was not part of this.
    expect(inBrowser()).toContain('Guest task')
  })
})
describe('Sign out on all devices', () => {
  const open = async (routes: Record<string, Handler>) => {
    const calls = mockApi({ ...options, ...emptyAccount(STUDENT), ...routes })
    useAuthStore.setState({ account: STUDENT })
    const u = userEvent.setup()
    render(<App />)
    await u.click((await screen.findAllByRole('button', { name: 'Your data' }))[0]!)
    return { u, calls }
  }

  it('ends every session and shows the sign-in page', async () => {
    const { u, calls } = await open({ 'POST /api/auth/logout-all': () => [204, null] })
    await u.click(screen.getByRole('button', { name: 'Sign out on all devices' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in to College Hub' })).toBeInTheDocument()
    expect(calls).toContain('POST /api/auth/logout-all')
    expect(calls).not.toContain('POST /api/auth/logout')
    expect(useAuthStore.getState().account).toBeNull()
  })

  it('saves first, and stays signed in when that fails', async () => {
    const { u, calls } = await open({ 'POST /api/data/sync': () => [500, { error: 'no' }], 'POST /api/auth/logout-all': () => [204, null] })
    useTaskStore.getState().addTask({ kind: 'todo', title: 'Unsaved' })
    await u.click(screen.getByRole('button', { name: 'Sign out on all devices' }))
    expect(await screen.findByText(/not saved yet, so you are still signed in/)).toBeInTheDocument()
    expect(calls).not.toContain('POST /api/auth/logout-all')
    expect(useAuthStore.getState().account).not.toBeNull()
  })

  it('says so when the server cannot be reached', async () => {
    const { u } = await open({ 'POST /api/auth/logout-all': () => [500, { error: 'no' }] })
    await u.click(screen.getByRole('button', { name: 'Sign out on all devices' }))
    expect(await screen.findByText(/nothing was signed out/)).toBeInTheDocument()
    expect(useAuthStore.getState().account).not.toBeNull()
  })

  it('is not there for guests', async () => {
    mockApi(options)
    useAuthStore.setState({ account: null, guest: true })
    const u = userEvent.setup()
    render(<App />)
    await u.click(screen.getAllByRole('button', { name: 'Your data' })[0]!)
    expect(screen.queryByRole('button', { name: 'Sign out on all devices' })).toBeNull()
  })
})

describe('recovery states', () => {
  const goodData = (name: string) => ({
    accountId: STUDENT.id,
    revision: 1,
    data: {
      revision: 1,
      profile: { name, isDemo: false, bannerDismissed: false, scale: null, prior: { cgpa: null, units: null } },
      courses: [], sessions: [], tasks: [], notes: [], components: [],
    },
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('says it took longer than expected, and a late answer cannot replace the retry', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    mockApi({ ...options, ...emptyAccount(STUDENT) })
    const base = fetch as unknown as (url: string, init?: RequestInit) => Promise<Response>
    const answers: ((r: Response) => void)[] = []
    let loads = 0
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (url.split('?')[0] !== '/api/data' || (init?.method ?? 'GET') !== 'GET') return base(url, init)
      loads++
      // The first load never answers in time; the second is quick.
      if (loads === 1) return new Promise<Response>((resolve) => answers.push(resolve))
      return Promise.resolve(new Response(JSON.stringify(goodData('Fresh')), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    })
    useAuthStore.setState({ account: STUDENT, guest: false })
    render(<App />)

    // Waiting is quiet, and the menu is already usable.
    expect(await screen.findByRole('navigation', { name: 'Main menu' })).toBeInTheDocument()
    expect(screen.queryByText('That took longer than expected')).not.toBeInTheDocument()
    await act(async () => {
      vi.advanceTimersByTime(8100)
    })
    expect(await screen.findByRole('heading', { name: 'That took longer than expected' })).toBeInTheDocument()

    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { level: 1, name: /good .*, Fresh/i })).toBeInTheDocument()

    // The first try finally answers, with older data. It is ignored.
    await act(async () => {
      answers[0]!(new Response(JSON.stringify(goodData('Stale')), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    })
    expect(screen.getByRole('heading', { level: 1, name: /good .*, Fresh/i })).toBeInTheDocument()
    expect(screen.queryByText(/Stale/)).not.toBeInTheDocument()
  })

  it('tells someone offline with nothing saved what is missing, and what to do', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    mockApi({ ...options, ...emptyAccount(STUDENT), 'GET /api/data': () => [503, { error: 'x' }] })
    useAuthStore.setState({ account: STUDENT, guest: false })
    render(<App />)
    expect(await screen.findByRole('heading', { name: "You're offline" })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled()
    // The rest of the app is still reachable.
    expect(screen.getByRole('navigation', { name: 'Main menu' })).toBeInTheDocument()
  })

  it('keeps the page usable and says what still works when the connection drops', async () => {
    mockApi({ ...options, ...emptyAccount(STUDENT) })
    useAuthStore.setState({ account: STUDENT, guest: false })
    render(<App />)
    expect(await screen.findByRole('heading', { level: 1, name: /good .*, Test/i })).toBeInTheDocument()
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    act(() => void window.dispatchEvent(new Event('offline')))
    expect(await screen.findByRole('alert')).toHaveTextContent("You're offline. You can still use what's saved on this device.")
    expect(screen.getByRole('heading', { level: 1, name: /good .*, Test/i })).toBeInTheDocument()
  })

  it('does not claim a save that did not happen, and retrying the save clears the warning', async () => {
    useAuthStore.setState({ account: null, guest: true })
    useStorageHealth.setState({ ok: false })
    render(<App />)
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("Your latest changes haven't been saved on this device")
    expect(alert).not.toHaveTextContent(/are saved on this device/)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry save' }))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(useStorageHealth.getState().ok).toBe(true)
  })

  it('retrying the save also rewrites a theme write the browser refused, and keeps the warning while it is still refused', async () => {
    useAuthStore.setState({ account: null, guest: true })
    const real = Storage.prototype.setItem
    let full = true
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (full && key === THEME_STORAGE_KEY) throw new DOMException('full', 'QuotaExceededError')
      return real.call(this, key, value)
    })
    useThemeStore.getState().setTheme('dark')
    render(<App />)
    const user = userEvent.setup()
    expect(await screen.findByRole('alert')).toHaveTextContent("Your latest changes haven't been saved on this device")
    // Storage still refuses the theme: the warning must stay.
    await user.click(screen.getByRole('button', { name: 'Retry save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("Your latest changes haven't been saved on this device")
    full = false
    await user.click(screen.getByRole('button', { name: 'Retry save' }))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(useStorageHealth.getState().ok).toBe(true)
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toContain('dark')
  })
})
