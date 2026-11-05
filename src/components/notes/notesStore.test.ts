import { beforeEach, expect, test } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { allDemoSections } from '../../app/registry'
import { NOTES_KEY, getNotesOn, setNotesOn, useNotesOn } from './notesStore'

beforeEach(() => localStorage.clear())

test('notes are on by default', () => {
  expect(getNotesOn()).toBe(true)
  expect(localStorage.getItem(NOTES_KEY)).toBeNull()
})

test('the switch is saved', () => {
  setNotesOn(false)
  expect(JSON.parse(localStorage.getItem(NOTES_KEY) ?? 'null')).toEqual({ on: false })
  expect(getNotesOn()).toBe(false)
})

test('a saved Off loads as off', () => {
  // setNotesOn keeps the state it saved, so a read after it never loads anything. Reading first
  // with nothing saved drops whatever an earlier test left, so the read below loads the save, as a
  // reload would.
  getNotesOn()
  localStorage.setItem(NOTES_KEY, JSON.stringify({ on: false }))
  expect(getNotesOn()).toBe(false)
})

test('a damaged save loads as on', () => {
  // A switch that is neither true nor false, then a save that is not an object at all.
  for (const raw of [JSON.stringify({ on: 'no' }), JSON.stringify('x')]) {
    localStorage.setItem(NOTES_KEY, raw)
    expect(getNotesOn(), `saved ${raw}`).toBe(true)
  }
})

test("the demo's resets leave the switch alone", () => {
  expect(allDemoSections.length).toBeGreaterThan(0) // else the loop below proves nothing
  setNotesOn(false)
  allDemoSections.forEach((section) => section.reset())
  expect(getNotesOn()).toBe(false)
})

test('useNotesOn follows the switch', () => {
  const { result } = renderHook(() => useNotesOn())
  expect(result.current).toBe(true)

  act(() => setNotesOn(false))
  expect(result.current).toBe(false)
})
