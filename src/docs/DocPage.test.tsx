import 'fake-indexeddb/auto'
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '@/store/useAuthStore'
import { openDocsDb } from './db'
import DocPage from './DocPage'
import { createDoc } from './registry'
import { useDocsStore } from './useDocsStore'

let failReads = false
vi.mock('./pages', async (orig) => {
  const real = await orig<typeof import('./pages')>()
  return { ...real, loadDocument: (...a: Parameters<typeof real.loadDocument>) => (failReads ? Promise.reject(new Error('boom')) : real.loadDocument(...a)) }
})

beforeEach(() => {
  failReads = false
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  useDocsStore.getState().close()
  useAuthStore.setState({ account: null, guest: true })
})
afterEach(() => useDocsStore.getState().close())

describe('DocPage', () => {
  it('opens the notebook from the owner\'s database', async () => {
    const db = await openDocsDb({ kind: 'guest' })
    const doc = await createDoc(db, { title: 'Opens fine' })
    db.close()
    render(<DocPage id={doc.id} />)
    expect(await screen.findByDisplayValue('Opens fine')).toBeInTheDocument()
  })

  it('says so when the notebook is not on this device, and never shows another owner\'s', async () => {
    const other = await openDocsDb({ kind: 'account', id: 'someone' })
    const doc = await createDoc(other, { title: 'Not yours' })
    other.close()
    render(<DocPage id={doc.id} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('not on this device')
    expect(screen.queryByDisplayValue('Not yours')).not.toBeInTheDocument()
  })

  it('stops showing a notebook when the account changes under it, and says why', async () => {
    const db = await openDocsDb({ kind: 'guest' })
    const doc = await createDoc(db, { title: 'Guest notebook' })
    db.close()
    render(<DocPage id={doc.id} />)
    await screen.findByDisplayValue('Guest notebook')
    // Another tab signs in as someone else; this tab's stores follow.
    act(() => useAuthStore.setState({ account: { id: 'acct-9' } as never, guest: false }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The account changed')
    expect(screen.queryByDisplayValue('Guest notebook')).not.toBeInTheDocument()
  })

  it('says it could not be read, without implying anything was deleted, when reading fails', async () => {
    const db = await openDocsDb({ kind: 'guest' })
    const doc = await createDoc(db, { title: 'Hard to read' })
    db.close()
    failReads = true
    render(<DocPage id={doc.id} />)
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('could not be read')
    expect(alert).toHaveTextContent('Nothing was deleted')
    expect(screen.queryByText(/not on this device/)).not.toBeInTheDocument()
  })
})
