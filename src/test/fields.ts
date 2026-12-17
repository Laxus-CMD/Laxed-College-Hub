import { fireEvent, screen, within } from '@testing-library/react'

/** How tests drive the app's own date, time and choice controls: the way a student would. */
const opener = (scope: HTMLElement, label: string) => within(scope).getByRole('button', { name: new RegExp(`^${label}: `) })

/** Picks a "YYYY-MM-DD" day, turning months until it shows. */
export function pickDate(scope: HTMLElement, label: string, day: string) {
  fireEvent.click(opener(scope, label))
  const panel = screen.getByRole('dialog', { name: label })
  const cell = () => panel.querySelector<HTMLElement>(`[data-date="${day}"]`)
  for (let i = 0; i < 24 && !cell(); i++) {
    const first = panel.querySelector<HTMLElement>('[data-date]')!.dataset.date!
    fireEvent.click(within(panel).getByRole('button', { name: day < first ? 'Previous month' : 'Next month' }))
  }
  fireEvent.click(cell()!)
}

export function pickOption(scope: HTMLElement, label: string, option: string | RegExp) {
  fireEvent.click(opener(scope, label))
  fireEvent.click(within(screen.getByRole('menu', { name: label })).getByRole('menuitemradio', { name: option }))
}

/** Types a time and leaves the field, which is when it is kept. */
export function typeTime(scope: HTMLElement, label: string, time: string) {
  const input = within(scope).getByRole('combobox', { name: label })
  fireEvent.change(input, { target: { value: time } })
  fireEvent.blur(input)
}
