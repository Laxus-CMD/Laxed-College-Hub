import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { AUTO_COLORS, COURSE_COLORS } from '@/lib/courseColors'
import { ColorField } from './ColorField'

const FEW = AUTO_COLORS.slice(0, 6)
const saved = vi.fn()
const now = () => screen.getByTestId('now').textContent
function Form({ first }: { first: string }) {
  const [color, setColor] = useState(first)
  return (
    <form onSubmit={(e) => { e.preventDefault(); saved() }}>
      <ColorField legend="Color" colors={COURSE_COLORS} few={FEW} value={color} onChange={setColor} sample="CS 101" />
      <i data-testid="now">{color}</i>
      <button>Save</button>
    </form>
  )
}
const start = async (first = '#a66f7d') => {
  const u = userEvent.setup()
  render(<Form first={first} />)
  await u.click(screen.getByRole('button', { name: /More colors/ }))
  await u.click(screen.getByRole('tab', { name: 'Custom' }))
  return u
}

describe('ColorField', () => {
  it('offers a few colors first, and the rest one step at a time', async () => {
    const u = userEvent.setup()
    render(<Form first={FEW[0]!} />)
    expect(screen.getAllByRole('radio')).toHaveLength(6)
    expect(screen.queryByLabelText('Hex code')).toBeNull()
    await u.click(screen.getByRole('button', { name: 'More colors' }))
    expect(screen.getAllByRole('radio')).toHaveLength(24)
    expect(screen.queryByLabelText('Hex code')).toBeNull()
    expect(screen.getByRole('tab', { name: 'Palette' })).toHaveFocus()
    await u.click(screen.getByRole('radio', { name: 'Mint' }))
    expect(now()).toBe('#8bd19a')
    await u.click(screen.getByRole('button', { name: 'Show less' }))
    // A color that is not one of the few is worn by the button that leads to it.
    expect(screen.getByRole('button', { name: 'More colors. Now Mint' })).toHaveFocus()
    expect(screen.queryAllByRole('radio', { checked: true })).toHaveLength(0)
  })

  it('opens on the spectrum for a color of its own', async () => {
    const u = userEvent.setup()
    render(<Form first="#123456" />)
    await u.click(screen.getByRole('button', { name: 'More colors. Now #123456' }))
    expect(screen.getByLabelText('Hex code')).toHaveValue('#123456')
    expect(screen.queryAllByRole('radio')).toHaveLength(0)
  })

  it('takes a typed hex, and Enter does not send the form', async () => {
    const u = await start()
    const hex = screen.getByLabelText('Hex code')
    await u.clear(hex)
    await u.type(hex, 'C18D9A')
    expect(now()).toBe('#c18d9a')
    await u.clear(hex)
    await u.type(hex, '#1af')
    expect(now()).toBe('#c18d9a')
    await u.keyboard('{Enter}')
    expect(now()).toBe('#11aaff')
    expect(saved).not.toHaveBeenCalled()
  })

  it('lets the spectrum win over what was typed before it', async () => {
    const u = await start()
    const pad = screen.getByRole('slider', { name: 'Shade' })
    pad.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect
    for (const [typed, y, hex] of [['ff0000', 50, '#808080'], ['f00', 0, '#ffffff']] as const) {
      await u.clear(screen.getByLabelText('Hex code'))
      await u.type(screen.getByLabelText('Hex code'), typed)
      fireEvent.pointerDown(pad, { clientX: 0, clientY: y, button: 0 })
      fireEvent.pointerUp(pad)
      fireEvent.blur(screen.getByLabelText('Hex code'))
      expect(now()).toBe(hex)
      expect(screen.getByLabelText('Hex code')).toHaveValue(hex.toUpperCase())
    }
  })

  it('drops a hex that is not one', async () => {
    const u = await start()
    await u.clear(screen.getByLabelText('Hex code'))
    await u.type(screen.getByLabelText('Hex code'), 'pinkish')
    await u.tab()
    expect(now()).toBe('#a66f7d')
    expect(screen.getByLabelText('Hex code')).toHaveValue('#A66F7D')
  })

  it('follows a finger on the spectrum, also past its edge, and only while held', async () => {
    await start('#ff0000')
    const pad = screen.getByRole('slider', { name: 'Shade' })
    pad.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect
    fireEvent.pointerMove(pad, { clientX: 0, clientY: 0 })
    expect(now()).toBe('#ff0000')
    fireEvent.pointerDown(pad, { clientX: 50, clientY: 0, button: 0 })
    expect(now()).toBe('#ff8080')
    fireEvent.pointerMove(pad, { clientX: 400, clientY: 50 })
    expect(now()).toBe('#800000')
    fireEvent.pointerUp(pad)
    fireEvent.pointerMove(pad, { clientX: 0, clientY: 0 })
    expect(now()).toBe('#800000')
  })

  it('works from the keyboard, and remembers the hue through gray', async () => {
    const u = await start('#0000ff')
    const pad = screen.getByRole('slider', { name: 'Shade' })
    pad.focus()
    await u.keyboard('{Shift>}{ArrowLeft>10/}{/Shift}')
    expect(now()).toBe('#ffffff')
    expect(screen.getByRole('slider', { name: 'Hue' })).toHaveValue('240')
    await u.keyboard('{Shift>}{ArrowRight>10/}{/Shift}')
    expect(now()).toBe('#0000ff')
    fireEvent.change(screen.getByRole('slider', { name: 'Hue' }), { target: { value: '120' } })
    expect(now()).toBe('#00ff00')
  })

  it('leaves a color from before alone until another is chosen, and says when one is hard to see', async () => {
    const u = await start('#A3E063')
    expect(now()).toBe('#A3E063')
    await u.clear(screen.getByLabelText('Hex code'))
    await u.type(screen.getByLabelText('Hex code'), '#fffff0')
    expect(screen.getByRole('status')).toHaveTextContent('Hard to see in light mode.')
  })
})
