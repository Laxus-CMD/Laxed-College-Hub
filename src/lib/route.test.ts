import { describe, expect, it } from 'vitest'
import { docIdOf } from './route'

describe('docIdOf', () => {
  it('reads a document address', () => {
    expect(docIdOf('doc/abc-123_X')).toBe('abc-123_X')
  })
  it.each(['doc/', 'doc', 'doc/a/b', 'doc/a b', 'doc/../x', 'docs/abc', 'notes', '', `doc/${'x'.repeat(65)}`, 'doc/<script>'])(
    'refuses %j',
    (h) => expect(docIdOf(h)).toBeNull(),
  )
})
