import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ERASER, MARKER, PEN, sizeAt, sizeOr, spotOf } from './penDefaults'
import { SizeBar } from './SizeBar'

describe('sizes', () => {
  it('reaches both ends, and the thumb is where the size is', () => {
    for (const r of [PEN, MARKER, ERASER]) {
      expect([sizeAt(0, r), sizeAt(1, r), sizeAt(-3, r), sizeAt(9, r)]).toEqual([r.min, r.max, r.min, r.max])
      for (let v = r.min; v <= r.max; v += r.step) expect(sizeAt(spotOf(v, r), r)).toBeCloseTo(v)
    }
  })
  it('reads only sizes back', () => {
    expect([sizeOr(6, PEN, 3), sizeOr(999, PEN, 3), sizeOr('6', PEN, 3), sizeOr(NaN, PEN, 3), sizeOr(undefined, PEN, 3)]).toEqual([6, 24, 3, 3, 3])
  })
})

describe('SizeBar', () => {
  it('shows the size while it is dragged and gives it once, when let go', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, width: 100 } as DOMRect)
    const onChange = vi.fn()
    render(<SizeBar label="Pen size" range={PEN} value={3} onChange={onChange} />)
    const bar = screen.getByRole('slider', { name: 'Pen size' })
    expect(bar).toHaveAttribute('aria-valuetext', '3 pixels')
    fireEvent.pointerDown(bar, { clientX: 50, button: 0 })
    fireEvent.pointerMove(bar, { clientX: 100 })
    expect(bar).toHaveAttribute('aria-valuenow', '24')
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.pointerUp(bar, { clientX: 100 })
    expect(onChange.mock.calls).toEqual([[24]])
  })
  it('moves a step with the arrows', () => {
    const onChange = vi.fn()
    render(<SizeBar label="Eraser size" range={ERASER} value={20} onChange={onChange} />)
    const bar = screen.getByRole('slider')
    for (const key of ['ArrowRight', 'ArrowLeft', 'PageUp', 'Home', 'End']) fireEvent.keyDown(bar, { key })
    expect(onChange.mock.calls.flat()).toEqual([21, 19, 28, 4, 120])
  })
})
