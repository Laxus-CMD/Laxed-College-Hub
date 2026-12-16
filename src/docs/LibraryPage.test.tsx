import 'fake-indexeddb/auto'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useAuthStore } from '@/store/useAuthStore'
import { openDocsDb } from './db'
import { exportChdoc } from './chdoc'
import { createDoc, listDocs } from './registry'
import LibraryPage from './LibraryPage'
import { useDocsStore } from './useDocsStore'

const guestDb = () => openDocsDb({ kind: 'guest' })

beforeEach(async () => {
  window.location.hash = ''
  const db = await guestDb()
  for (const d of await listDocs(db)) await db.delete('docs', d.id)
  for (const d of await listDocs(db, { archived: true })) await db.delete('docs', d.id)
  db.close()
  useDocsStore.getState().close()
  useAuthStore.setState({ account: null, guest: true })
})
afterEach(() => useDocsStore.getState().close())

describe('LibraryPage', () => {
  it('says there is nothing yet, then creates a notebook and opens it', async () => {
    const user = userEvent.setup()
    render(<LibraryPage />)
    expect(await screen.findByText(/No notebooks yet/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /New notebook/ }))
    await waitFor(() => expect(window.location.hash).toMatch(/^#doc\/.+/))
    const db = useDocsStore.getState().db!
    expect(await listDocs(db)).toHaveLength(1)
  })

  it('lists existing notebooks, searches them, and renames one', async () => {
    const db = await guestDb()
    await createDoc(db, { title: 'Physics lab' })
    await createDoc(db, { title: 'History' })
    db.close()
    const user = userEvent.setup()
    render(<LibraryPage />)
    expect(await screen.findByText('Physics lab')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Search notebooks'), 'hist')
    expect(screen.queryByText('Physics lab')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button',{name:'Options for History'}))
    await user.click(screen.getByRole('button', { name: 'Rename History' }))
    const box = screen.getByLabelText('Notebook title')
    await user.clear(box)
    await user.type(box, 'Modern history')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Modern history')).toBeInTheDocument()
  })

  it('archives, restores, and asks twice before deleting', async () => {
    const db = await guestDb()
    await createDoc(db, { title: 'Chem' })
    db.close()
    const user = userEvent.setup()
    render(<LibraryPage />)
    await screen.findByText('Chem')
    await user.click(screen.getByRole('button',{name:'Options for Chem'}))
    await user.click(screen.getByRole('button', { name: 'Archive Chem' }))
    await waitFor(() => expect(screen.queryByText('Chem')).not.toBeInTheDocument())
    await user.click(screen.getByRole('tab', { name: /Archived/ }))
    await user.click(await screen.findByRole('button',{name:'Options for Chem'}))
    await user.click(await screen.findByRole('button', { name: 'Restore Chem' }))
    await user.click(screen.getByRole('tab', { name: /Notebooks/ }))
    await screen.findByText('Chem')
    await user.click(screen.getByRole('button',{name:'Options for Chem'}))
    await user.click(screen.getByRole('button', { name: 'Delete Chem' }))
    // The first click only asks.
    expect(await listDocs(useDocsStore.getState().db!)).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Keep' }))
    expect(screen.getByRole('button', { name: 'Delete Chem' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Delete Chem' }))
    await user.click(screen.getByRole('button', { name: 'Delete for good' }))
    await waitFor(async () => expect(await listDocs(useDocsStore.getState().db!)).toHaveLength(0))
  })

  it("shows a signed-in account only its own notebooks, never the guest's", async () => {
    const g = await guestDb()
    await createDoc(g, { title: 'Guest secret' })
    g.close()
    useAuthStore.setState({ account: { id: 'acct-1' } as never, guest: false })
    render(<LibraryPage />)
    expect(await screen.findByText(/No notebooks yet/)).toBeInTheDocument()
    expect(screen.queryByText('Guest secret')).not.toBeInTheDocument()
  })

  it('imports a backup as a new notebook, and says plainly when a file is not one', async () => {
    const db = await guestDb()
    const doc = await createDoc(db, { title: 'Backed up' })
    const file = new File([await exportChdoc(db, doc.id, '2.0.0')], 'Backed up.chdoc')
    db.close()
    const user = userEvent.setup()
    render(<LibraryPage />)
    await screen.findByText('Backed up')
    await user.upload(screen.getByLabelText('Import backup'), file)
    expect(await screen.findByText(/Nothing that was already here changed/)).toBeInTheDocument()
    expect(screen.getAllByText('Backed up')).toHaveLength(2)
    await user.upload(screen.getByLabelText('Import backup'), new File(['nope'], 'x.chdoc'))
    expect(await screen.findByRole('alert')).toHaveTextContent('not a College Hub notebook')
    expect(screen.getAllByText('Backed up')).toHaveLength(2)
  })
})
