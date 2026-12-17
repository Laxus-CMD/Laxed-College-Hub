import { describe, expect, it, vi } from 'vitest'
import { downloadBlob, fileNameFor } from './download'

describe('fileNameFor', () => {
  it.each([
    ['Organic chemistry', 'pdf', 'Organic chemistry.pdf'],
    ['  Lecture 4: Cells / Tissue?  ', 'chdoc', 'Lecture 4 Cells Tissue.chdoc'],
    ['../../etc/passwd', 'pdf', 'etc passwd.pdf'],
    ['...', 'pdf', 'Notebook.pdf'],
    ['', 'pdf', 'Notebook.pdf'],
    ['a\u0000b\nc', 'pdf', 'a b c.pdf'],
    ['x'.repeat(200), 'pdf', 'x'.repeat(80) + '.pdf'],
  ])('%j -> %j', (title, ext, expected) => expect(fileNameFor(title, ext)).toBe(expected))
})

describe('downloadBlob', () => {
  it('clicks a temporary link with the name, then releases the address', () => {
    vi.useFakeTimers()
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('n.pdf')
      expect(this.href).toBe('blob:x')
    })
    downloadBlob(new Blob(['x']), 'n.pdf')
    expect(click).toHaveBeenCalledOnce()
    expect(document.querySelector('a[download]')).toBeNull()
    expect(URL.revokeObjectURL).not.toHaveBeenCalled()
    vi.advanceTimersByTime(10_000)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:x')
    vi.useRealTimers()
  })
})
