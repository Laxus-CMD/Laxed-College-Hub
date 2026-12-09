import type { Pen } from './InkSurface'

export const COLORS = [
  { value: '#1f2937', name: 'Black' },
  { value: '#2563eb', name: 'Blue' },
  { value: '#dc2626', name: 'Red' },
  { value: '#16a34a', name: 'Green' },
  { value: '#f59e0b', name: 'Amber' },
] as const

export const SIZES = [
  { value: 2, name: 'Fine' },
  { value: 3, name: 'Medium' },
  { value: 6, name: 'Thick' },
] as const

export const DEFAULT_PEN: Pen = { tool: 'pen', color: COLORS[0].value, size: 3, stylusOnly: false }
