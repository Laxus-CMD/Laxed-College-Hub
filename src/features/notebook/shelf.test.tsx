import 'fake-indexeddb/auto'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDocsDb, type DocMeta } from '@/docs/db'
import { createDoc, listDocs, listFolders, saveFolder } from '@/docs/registry'
import { useDocsStore } from '@/docs/useDocsStore'
import { useAuthStore } from '@/store/useAuthStore'
import { useUiStore } from '@/store/useUiStore'
import { resetStores } from '@/test/seed'
import { useInk } from './ink'
import { ago, foldersOf } from './shelfModel'
import Shelf from './Shelf'

const doc = (id: string, more: Partial<DocMeta> = {}): DocMeta => ({ id, kind: 'notebook', title: id, cover: 'teal', pageOrder: ['p'], current: 0, subjectId: null, favourite: false, archivedAt: null, createdAt: 1, updatedAt: 1, lastOpenedAt: 1, schema: 1, ...more })

describe('the folders', () => {
  const courses = [{ id: 'cs', code: 'CS 101', color: '#111' }] as never
  const own = [{ id: 'th', name: 'Thesis', color: '#222', createdAt: 1 }]
  const termOf = (id?: string) => ({ cs: 'now', past: 'before' })[id ?? '']
  it('puts every notebook in exactly one, and loses none whose folder is gone', () => {
    const docs = [doc('a', { subjectId: 'cs' }), doc('b', { folderId: 'th', subjectId: 'cs' }), doc('c', { folderId: 'gone' }), doc('d', { subjectId: 'gone' }), doc('e', { subjectId: 'past' }), doc('f', { subjectId: 'cs', favourite: true }), doc('g', { folderId: 'gone', subjectId: 'cs' })]
    expect(foldersOf(docs, courses, own, termOf, 'now').map((f) => [f.key, f.docs.map((d) => d.id).join('')])).toEqual([['c/cs', 'fag'], ['f/th', 'b'], ['general', 'cd']])
  })
  it('says when in two letters', () => {
    const now = Date.UTC(2026, 9, 26, 12)
    expect([10, 5 * 60, 2 * 3600, 3 * 86400].map((s) => ago(now - s * 1000, now))).toEqual(['now', '5m', '2h', '3d'])
  })
})

const guest = { kind: 'guest' } as const
const all = async <T,>(read: (db: Awaited<ReturnType<typeof openDocsDb>>) => Promise<T>) => {
  const db = await openDocsDb(guest)
  try {
    return await read(db)
  } finally {
    db.close()
  }
}
const folder = (name: RegExp) => screen.findByRole('button', { name })

describe('Shelf', () => {
  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    resetStores(new Date(2026, 9, 26, 8, 45))
    useDocsStore.getState().close()
    useAuthStore.setState({ account: null, guest: true })
    window.history.replaceState(null, '', '#notebooks')
    await all(async (db) => {
      for (const s of ['docs', 'pages', 'folders'] as const) await db.clear(s)
      await createDoc(db, { title: 'Graphs', subjectId: 'c-cs101' })
      await createDoc(db, { title: 'Map', kind: 'whiteboard', subjectId: 'c-cs101' })
    })
  })
  afterEach(() => useDocsStore.getState().close())

  it('opens and closes a folder, with the address and the focus', async () => {
    render(<Shelf />)
    const cs = await folder(/^CS 101.*1 notebook · 1 whiteboard/)
    await userEvent.click(cs)
    expect(window.location.hash).toBe('#notebooks/c/c-cs101')
    expect(screen.getByRole('heading', { name: 'CS 101' })).toHaveFocus()
    expect(screen.getByRole('button', { name: /Graphs.*1 page/ })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Back to folders' }))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Folders' })).toBeInTheDocument())
    expect(window.location.hash).toBe('#notebooks')
  })

  it('makes a whiteboard in the open folder and opens it', async () => {
    window.history.replaceState(null, '', '#notebooks/c/c-cs101')
    render(<Shelf />)
    await screen.findByRole('button', { name: /^Graphs/ })
    fireEvent.keyDown(document.body, { key: 'n' })
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /^Whiteboard/ }))
    await waitFor(() => expect(window.location.hash).toMatch(/^#doc\//))
    const made = (await all((db) => listDocs(db))).find((d) => d.title === 'Untitled whiteboard')
    expect(made).toMatchObject({ kind: 'whiteboard', subjectId: 'c-cs101' })
  })

  it('makes a folder, files a notebook in it by dragging, and takes both back', async () => {
    render(<Shelf />)
    await folder(/^CS 101/)
    await waitFor(() => expect(screen.getByRole('button', { name: 'New folder' })).toBeEnabled())
    await userEvent.click(screen.getByRole('button', { name: 'New folder' }))
    await userEvent.type(screen.getByLabelText('Folder name'), 'Thesis')
    await userEvent.click(screen.getByRole('radio', { name: 'Rose' }))
    await userEvent.click(screen.getByRole('button', { name: 'Make folder' }))
    const made = (await folder(/^Thesis/)).closest('.fld')!
    const [row] = await all(listFolders)
    expect(row).toMatchObject({ name: 'Thesis', color: '#f43f5e' })

    const held = new Map<string, string>()
    const dataTransfer = { setData: (k: string, v: string) => held.set(k, v), getData: (k: string) => held.get(k) ?? '', get types() { return [...held.keys()] }, setDragImage() {}, effectAllowed: '', dropEffect: '' }
    const graphs = screen.getByRole('button', { name: /^Graphs/ }).closest('.tl')!
    fireEvent.dragStart(graphs, { dataTransfer })
    fireEvent.dragOver(made, { dataTransfer })
    expect(made).toHaveAttribute('data-over')
    fireEvent.drop(made, { dataTransfer })
    await folder(/^Thesis.*1 notebook/)
    await userEvent.click(screen.getByRole('button', { name: 'Options for Thesis' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete folder' }))
    await folder(/^General.*1 notebook/)
    useUiStore.getState().toast?.undo?.()
    await folder(/^Thesis.*1 notebook/)
  })

  it('renames in place and moves to Trash with a way back', async () => {
    render(<Shelf />)
    const more = await screen.findByRole('button', { name: 'Options for Graphs' })
    await userEvent.click(more)
    await userEvent.click(screen.getByRole('menuitem', { name: 'Rename' }))
    const name = await screen.findByRole('textbox', { name: 'Name' })
    expect(name).toHaveFocus()
    await userEvent.keyboard('Trees{Enter}')
    await userEvent.click(await screen.findByRole('button', { name: 'Options for Trees' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Move to Trash' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Trees/ })).not.toBeInTheDocument())
    useUiStore.getState().toast?.undo?.()
    expect(await screen.findByRole('button', { name: /^Trees/ })).toBeInTheDocument()
  })

  it('goes to the shelf when the folder in the address is not there', async () => {
    await all((db) => saveFolder(db, { name: 'Other', color: '#222' }))
    window.history.replaceState(null, '', '#notebooks/f/nope')
    render(<Shelf />)
    expect(await folder(/^Other/)).toBeInTheDocument()
  })
})

describe('whose notebooks they are', () => {
  it('never shows the last person\'s, not even at first', () => {
    useAuthStore.setState({ account: null, guest: true })
    useDocsStore.setState({ status: 'ready', owner: 'u-someone', db: { close() {} } as never, docs: [doc('theirs')], archived: [doc('a')], trash: [doc('t')], folders: [] })
    const first: unknown[] = []
    const Probe = () => {
      const { docs, archived, trash, db, owner } = useInk()
      first.push([docs.length, archived.length, trash.length, db, owner])
      return null
    }
    render(<Probe />)
    expect(first[0]).toEqual([0, 0, 0, null, 'guest'])
    useDocsStore.setState({ status: 'idle', owner: null, db: null, docs: [], archived: [], trash: [], folders: [] })
  })
})
