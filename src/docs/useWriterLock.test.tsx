import { act, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useWriterLock } from './useWriterLock'

/** A small in-memory Web Locks, shared by every "tab" in the test. */
function fakeLocks() {
  const held = new Map<string, true>()
  const queue = new Map<string, { run: () => void }[]>()
  const grant = (name: string, cb: (l: unknown) => Promise<void>, done?: () => void) => {
    held.set(name, true)
    void Promise.resolve(cb({ name })).finally(() => {
      held.delete(name)
      done?.()
      const next = queue.get(name)?.shift()
      next?.run()
    })
  }
  return {
    request(name: string, opts: { ifAvailable?: boolean; signal?: AbortSignal } | ((l: unknown) => Promise<void>), cb?: (l: unknown) => Promise<void>) {
      const o = typeof opts === 'function' ? {} : opts
      const fn = (typeof opts === 'function' ? opts : cb)!
      if (!held.has(name)) return new Promise<void>((res) => grant(name, fn, res))
      if (o.ifAvailable) return Promise.resolve(fn(null))
      return new Promise<void>((resolve, reject) => {
        const entry = { run: () => grant(name, fn, resolve) }
        queue.set(name, [...(queue.get(name) ?? []), entry])
        o.signal?.addEventListener('abort', () => {
          queue.set(name, (queue.get(name) ?? []).filter((e) => e !== entry))
          reject(new DOMException('aborted', 'AbortError'))
        })
      })
    },
  }
}

function Probe({ owner = 'u1', doc = 'd1', label }: { owner?: string; doc?: string; label: string }) {
  return <p data-testid={label}>{useWriterLock(owner, doc)}</p>
}

const original = Object.getOwnPropertyDescriptor(Navigator.prototype, 'locks')
beforeEach(() => {
  Object.defineProperty(navigator, 'locks', { value: fakeLocks(), configurable: true })
})
afterEach(() => {
  delete (navigator as unknown as Record<string, unknown>).locks
  if (original) Object.defineProperty(Navigator.prototype, 'locks', original)
})

describe('useWriterLock', () => {
  it('the first tab writes, the second only reads, and the second takes over when the first closes', async () => {
    const first = render(<Probe label="a" />)
    await waitFor(() => expect(screen.getByTestId('a')).toHaveTextContent('writer'))
    render(<Probe label="b" />)
    await waitFor(() => expect(screen.getByTestId('b')).toHaveTextContent('reader'))
    act(() => first.unmount())
    await waitFor(() => expect(screen.getByTestId('b')).toHaveTextContent('writer'))
  })

  it('a different notebook, or a different owner, is not blocked', async () => {
    render(<Probe label="a" />)
    render(<Probe label="b" doc="d2" />)
    render(<Probe label="c" owner="u2" />)
    await waitFor(() => {
      expect(screen.getByTestId('a')).toHaveTextContent('writer')
      expect(screen.getByTestId('b')).toHaveTextContent('writer')
      expect(screen.getByTestId('c')).toHaveTextContent('writer')
    })
  })

  it('says it cannot tell when the browser has no Web Locks', () => {
    Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true })
    render(<Probe label="a" />)
    expect(screen.getByTestId('a')).toHaveTextContent('unsupported')
  })
})
