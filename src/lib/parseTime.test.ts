import { expect, it } from 'vitest'
import { parseTime } from './parseTime'

it.each([
  ['9', '09:00'],
  ['9:15', '09:15'],
  ['915', '09:15'],
  ['3', '15:00'],
  ['3p', '15:00'],
  ['3:30 PM', '15:30'],
  ['3:30 am', '03:30'],
  ['03:15', '03:15'],
  ['1530', '15:30'],
  ['12', '12:00'],
  ['12 am', '00:00'],
  ['12:05 p.m.', '12:05'],
  ['0:00', '00:00'],
])('reads %s as %s', (typed, time) => expect(parseTime(typed)).toBe(time))

it.each(['', 'noon', '25', '9:75', '13 pm', '0 am', '9:1'])('does not read %j as a time', (typed) => expect(parseTime(typed)).toBeNull())
